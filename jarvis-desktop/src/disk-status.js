// JARVIS Desktop — disk status card (operator-only; nothing member-facing).
//
// WHAT THIS IS: presentation over the storage owner that already exists —
// scripts/storage-health-monitor.sh (daily check, weekly cleanup) and the
// custody-gated scripts/checkout-lifecycle.sh. This module owns NO deletion
// logic. The only thing it can ever run that changes the disk is exactly
// `storage-health-monitor.sh cleanup`, the command the weekly launch agent runs.
//
// REPORT-ONLY BY CONSTRUCTION: held trees (uncommitted/unpushed work), orphans,
// active trees and anything whose name marks custody/evidence are classified
// `report_only`. No code path in this file can produce a delete for them; the
// single action is the whole-job cleanup, whose custody gate lives in
// checkout-lifecycle.sh, not here.
//
// Pure of Electron: spawn / fs / clock are injected so every path is testable.
'use strict';

const path = require('node:path');
const os = require('node:os');

const DATA_VOLUME = '/System/Volumes/Data';
const NOTICE_PCT = 85;   // proposed ruling, handoff 2026-12-15
const URGENT_PCT = 92;
const RECHECK_MS = 3 * 60 * 1000; // APFS reclaims late; an immediate df read looks like nothing freed.
const TREND_STALE_DAYS = 3;
const OUTPUT_TAIL_LINES = 80;

// ---------- free space ----------

/** Parse `df -k <path>` output. Capacity is used/(used+avail), as df itself prints it. */
function parseDf(text) {
  const lines = String(text || '').trim().split('\n');
  if (lines.length < 2) return null;
  const f = lines[lines.length - 1].trim().split(/\s+/);
  // Filesystem 1024-blocks Used Available Capacity ...
  const total = Number(f[1]), used = Number(f[2]), avail = Number(f[3]);
  if (![total, used, avail].every(Number.isFinite) || total <= 0) return null;
  const usedPct = Math.ceil((used / (used + avail)) * 100);
  return {
    used_pct: usedPct,
    free_gb: round1((avail * 1024) / 1e9),
    total_gb: round1((total * 1024) / 1e9),
    free_kb: avail,
  };
}

function round1(n) { return Math.round(n * 10) / 10; }

/** 'ok' | 'notice' (>=85) | 'urgent' (>=92). `unknown` when we could not read. */
function diskState(usedPct) {
  if (!Number.isFinite(usedPct)) return 'unknown';
  if (usedPct >= URGENT_PCT) return 'urgent';
  if (usedPct >= NOTICE_PCT) return 'notice';
  return 'ok';
}

// ---------- trend ----------

/**
 * storage-trends.csv: timestamp,usage_percent,used_gb. The third column is
 * labelled GB but holds `df -k` KILOBYTES (685488264 ≈ 685 GB); we convert and
 * say so rather than show a 685-million-GB disk.
 */
function parseTrends(csv, nowMs = Date.now(), limit = 14) {
  const rows = String(csv || '').split('\n').slice(1).map((l) => l.trim()).filter(Boolean)
    .map((l) => {
      const [ts, pct, used] = l.split(',');
      const t = Date.parse(String(ts).replace(' ', 'T'));
      return { ts, t, used_pct: Number(pct), used_gb: round1(Number(used) * 1024 / 1e9) };
    })
    .filter((r) => Number.isFinite(r.t) && Number.isFinite(r.used_pct));
  const points = rows.slice(-limit);
  const last = points[points.length - 1] || null;
  const ageDays = last ? Math.floor((nowMs - last.t) / 86400000) : null;
  const first = points[0] || null;
  return {
    points,
    last,
    age_days: ageDays,
    stale: last === null || ageDays > TREND_STALE_DAYS,
    delta_pct: first && last ? last.used_pct - first.used_pct : null,
    note: last === null
      ? 'No trend rows found.'
      : (ageDays > TREND_STALE_DAYS
        ? `Trend file last written ${last.ts} (${ageDays} days ago) — the daily check is not appending, so this trend is old.`
        : null),
  };
}

// ---------- checkout-lifecycle report ----------

const CUSTODY_NAME = /(custody|evidence|review-custody)/i;

/**
 * Parse `checkout-lifecycle.sh` (report mode, no --apply) stdout.
 * Every non-RECLAIM row is REPORT-ONLY. RECLAIM is the only class the weekly
 * job would remove, and only if it still passes the script's own gate at run time.
 * A name that marks custody/evidence is forced report-only even if the script
 * were ever to call it RECLAIM — belt and braces, never a delete offer.
 */
function parseLifecycleReport(text) {
  const items = [];
  let root = null;
  for (const raw of String(text || '').split('\n')) {
    const rootM = /^(\/\S.*)$/.exec(raw);
    if (rootM && !/^\s/.test(raw)) { root = rootM[1].trim(); continue; }
    const m = /^\s{2}(RECLAIM|HELD|ORPHAN|ACTIVE)\s+(\S+)\s+(.+?)(?:\s+—\s+(.+))?$/.exec(raw);
    if (!m) continue;
    const [, cls, size, name, why] = m;
    const custody = CUSTODY_NAME.test(name);
    let report_only = cls !== 'RECLAIM' || custody;
    let reason;
    if (cls === 'HELD') reason = why || 'holds uncommitted or unpushed work';
    else if (cls === 'ORPHAN') reason = 'git cannot vouch for it (not a registered worktree) — never removed';
    else if (cls === 'ACTIVE') reason = 'touched inside the active window — in use';
    else reason = 'clean, pushed and idle — the weekly job would remove it';
    if (custody) reason = `custody/evidence folder — report-only. ${reason}`;
    items.push({ cls, size, size_kb: sizeToKb(size), name: name.trim(), root, report_only, custody_evidence: custody, reason });
  }
  const sum = /^trees: (\d+) reclaimable, (\d+) held[^,]*, (\d+) active, (\d+) orphaned$/m.exec(String(text || ''));
  const space = /^space: (\S+) total, (\S+) reclaimable, (\S+) in caches of held trees, (\S+) held$/m.exec(String(text || ''));
  return {
    items,
    summary: sum ? { reclaimable: +sum[1], held: +sum[2], active: +sum[3], orphan: +sum[4] } : null,
    space: space ? { total: space[1], reclaimable: space[2], held_caches: space[3], held: space[4] } : null,
    complete: Boolean(sum && space),
    changed_nothing: /nothing was changed/.test(String(text || '')),
  };
}

function sizeToKb(s) {
  const m = /^([\d.]+)([KMGT]?)$/.exec(String(s));
  if (!m) return 0;
  const mult = { '': 1, K: 1, M: 1024, G: 1024 * 1024, T: 1024 * 1024 * 1024 }[m[2]];
  return Math.round(parseFloat(m[1]) * mult);
}

// ---------- caches (sizes only) ----------

/** Fixed list; sizes only. `cleanup_clears` says whether the weekly job touches it. */
function cacheTargets(home = os.homedir()) {
  return [
    { id: 'xcode-derived', label: 'Xcode DerivedData', path: path.join(home, 'Library/Developer/Xcode/DerivedData'),
      cleanup_clears: 'only when larger than 5 GB (weekly job rule)' },
    { id: 'npm-cache', label: 'npm cache', path: path.join(home, '.npm/_cacache'), cleanup_clears: 'yes (npm cache clean)' },
    { id: 'user-caches', label: '~/Library/Caches', path: path.join(home, 'Library/Caches'), cleanup_clears: 'no — shown for information' },
  ];
}

// ---------- cleanup runner ----------

function opsPaths(env = process.env, home = os.homedir()) {
  const dir = env.JARVIS_DISK_SCRIPTS_DIR || path.join(home, 'MAIA-SOVEREIGN', 'scripts');
  return {
    scripts_dir: dir,
    monitor: path.join(dir, 'storage-health-monitor.sh'),
    lifecycle: path.join(dir, 'checkout-lifecycle.sh'),
    trends: path.join(path.dirname(dir), 'logs', 'storage-trends.csv'),
    cleanup_log: path.join(path.dirname(dir), 'logs', 'storage-cleanup.log'),
  };
}

function tail(text, n = OUTPUT_TAIL_LINES) {
  const lines = String(text || '').split('\n');
  return lines.slice(-n).join('\n');
}

// storage-health-monitor.sh sends the lifecycle --apply output to its own log,
// not stdout, so what was removed is read from the bytes appended to that log
// during this run. Never guessed: if the log cannot be read, `removed` is null.
function logSize(fs, p) { try { return fs.statSync(p).size; } catch { return null; } }
function readAppended(fs, p, offset) {
  if (offset === null) return null;
  try {
    const size = fs.statSync(p).size;
    if (size < offset) return null; // rotated or truncated: cannot attribute
    const fd = fs.openSync(p, 'r');
    try {
      const buf = Buffer.alloc(size - offset);
      fs.readSync(fd, buf, 0, buf.length, offset);
      return buf.toString('utf8');
    } finally { fs.closeSync(fd); }
  } catch { return null; }
}
const REMOVED_RE = /^\s{2}RECLAIM\s+(\S+)\s+(.+)$\n\s+(removed.*|COULD NOT REMOVE.*)$/gm;
function parseRemoved(text) {
  return [...String(text).matchAll(REMOVED_RE)].map((m) => ({ size: m[1], name: m[2].trim(), result: m[3].trim() }));
}
// The monitor returns its post-cleanup disk level: 0 ok, 1 warning, 2 still critical.
// Exit 2 means the cleanup RAN and the disk is still above 90% — not that it failed.
function exitMeaning(code) {
  if (code === 0) return 'Cleanup ran. Disk is now below the warning level.';
  if (code === 1) return 'Cleanup ran. Disk is still at warning level.';
  if (code === 2) return 'Cleanup ran. Disk is still above 90% used (critical). This is the monitor\'s disk-level code, not a failure.';
  return `Cleanup stopped with code ${code}.`;
}

/**
 * Preflight: can we honestly offer the button? The weekly job SKIPS the custody
 * gate silently when checkout-lifecycle.sh is missing (it logs and carries on
 * with npm/tmp cleanup). A card that said "safe cleanup" over that would be a
 * lie, so the button is refused instead.
 */
function cleanupPreflight(paths, fs) {
  const missing = [];
  for (const [k, p] of [['monitor', paths.monitor], ['lifecycle', paths.lifecycle]]) {
    try { fs.accessSync(p, fs.constants.X_OK); } catch { missing.push(`${k}: ${p}`); }
  }
  return missing.length
    ? { ok: false, reason: `Cannot offer cleanup — not executable here: ${missing.join('; ')}. The custody gate would be skipped.` }
    : { ok: true };
}

/**
 * Run (or dry-run) the cleanup.
 *  dryRun=true  → runs `checkout-lifecycle.sh` in REPORT mode (no --apply) and
 *                 never starts the monitor. Changes nothing.
 *  dryRun=false → runs exactly `storage-health-monitor.sh cleanup`.
 * `spawnFile(cmd, args, opts)` must return Promise<{code, stdout, stderr}>.
 * Callers (main) own confirmation; this refuses a real run without
 * `confirmed === true`.
 */
async function runCleanup({ dryRun, confirmed, paths, fs, spawnFile, readDisk, now = Date.now, inFlight }) {
  if (inFlight && inFlight.value) return { ok: false, refused: 'A cleanup is already running.' };
  const pre = cleanupPreflight(paths, fs);
  if (!pre.ok) return { ok: false, refused: pre.reason };

  const before = await readDisk();
  const startedAt = now();

  if (dryRun) {
    const r = await spawnFile(paths.lifecycle, [], { timeoutMs: 5 * 60 * 1000 });
    const report = parseLifecycleReport(r.stdout);
    return {
      ok: r.code === 0 && report.complete, dry_run: true, command: `${paths.lifecycle} (report mode, no --apply)`,
      would_run_for_real: `${paths.monitor} cleanup`,
      changed_nothing: report.changed_nothing, reclaimable: report.items.filter((i) => !i.report_only),
      summary: report.summary, space: report.space, free_before: before, started_at: startedAt,
      output_tail: tail(r.stdout),
    };
  }

  if (confirmed !== true) return { ok: false, refused: 'Cleanup needs explicit confirmation.' };
  if (inFlight) inFlight.value = true;
  try {
    const logBefore = paths.cleanup_log ? logSize(fs, paths.cleanup_log) : null;
    const r = await spawnFile(paths.monitor, ['cleanup'], { timeoutMs: 30 * 60 * 1000 });
    const logText = paths.cleanup_log ? readAppended(fs, paths.cleanup_log, logBefore) : null;
    const fromStdout = parseRemoved(r.stdout);
    const removed = logText !== null ? parseRemoved(logText) : (fromStdout.length ? fromStdout : null);
    return {
      ok: r.code === 0 || r.code === 1 || r.code === 2, dry_run: false, command: `${paths.monitor} cleanup`, exit_code: r.code,
      exit_meaning: exitMeaning(r.code),
      started_at: startedAt, finished_at: now(), free_before: before,
      removed, removed_known: removed !== null, cleanup_log: paths.cleanup_log || null,
      output_tail: tail((logText !== null ? `${logText}\n` : '') + r.stdout + (r.stderr ? `\n[stderr]\n${r.stderr}` : '')),
      recheck_after_ms: RECHECK_MS,
      recheck_at: now() + RECHECK_MS,
      note: 'Free space is re-read after about 3 minutes — APFS reclaims late, so an immediate read would look like nothing was freed.',
    };
  } finally {
    if (inFlight) inFlight.value = false;
  }
}

/** Compose the status payload: df + trend + state. All reads are injected. */
async function composeStatus({ readDisk, readTrends, nowMs = Date.now() }) {
  const disk = await readDisk();
  const trendCsv = await readTrends();
  return {
    volume: DATA_VOLUME,
    disk,
    state: disk ? diskState(disk.used_pct) : 'unknown',
    thresholds: { notice: NOTICE_PCT, urgent: URGENT_PCT },
    trend: parseTrends(trendCsv, nowMs),
    read_at: nowMs,
  };
}

module.exports = {
  DATA_VOLUME, NOTICE_PCT, URGENT_PCT, RECHECK_MS,
  parseDf, diskState, parseTrends, parseLifecycleReport, sizeToKb,
  cacheTargets, opsPaths, cleanupPreflight, runCleanup, composeStatus, tail, parseRemoved, exitMeaning,
};
