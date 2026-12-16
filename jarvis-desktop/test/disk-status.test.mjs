import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const D = require('../src/disk-status.js');
const R = require('../src/disk-renderer.js');
const here = path.dirname(fileURLToPath(import.meta.url));
const fx = (f) => fs.readFileSync(path.join(here, 'fixtures', 'disk', f), 'utf8');

let pending = Promise.resolve();
function test(name, fn) {
  pending = pending.then(async () => { try { await fn(); console.log('PASS', name); } catch (e) { console.error('FAIL', name, e); process.exitCode = 1; } });
}

test('df parse: percent and GB, as df prints them', () => {
  const d = D.parseDf(fx('df.txt'));
  assert.equal(d.used_pct, 96);
  assert.equal(d.free_gb, 19.5);
  assert.equal(D.parseDf('garbage'), null);
});

test('state thresholds: 85 notice, 92 urgent', () => {
  assert.equal(D.diskState(84), 'ok');
  assert.equal(D.diskState(85), 'notice');
  assert.equal(D.diskState(91), 'notice');
  assert.equal(D.diskState(92), 'urgent');
  assert.equal(D.diskState(NaN), 'unknown');
});

test('trend: KB column converted to GB; stale file is said to be stale', () => {
  const t = D.parseTrends(fx('trends.csv'), Date.parse('2026-12-15T12:00:00'));
  assert.equal(t.points.length, 3);
  assert.equal(t.last.used_pct, 94);
  assert.ok(t.last.used_gb > 700 && t.last.used_gb < 800, 'KB column must not be shown as GB');
  assert.equal(t.delta_pct, 4);
  assert.equal(t.stale, false);
  const old = D.parseTrends(fx('trends.csv'), Date.parse('2026-12-30T12:00:00'));
  assert.equal(old.stale, true);
  assert.match(old.note, /not appending/);
  assert.equal(D.parseTrends('').stale, true);
});

test('lifecycle report: classes, reasons, summary; matches the script text', () => {
  const r = D.parseLifecycleReport(fx('lifecycle-report.txt'));
  assert.equal(r.complete, true);
  assert.equal(r.changed_nothing, true);
  assert.deepEqual(r.summary, { reclaimable: 1, held: 128, active: 39, orphan: 77 });
  const by = (n) => r.items.find((i) => i.name === n);
  assert.equal(by('release-2646').report_only, false);
  assert.equal(by('release-2646').cls, 'RECLAIM');
  assert.equal(by('cabin-lf13-consent-lan-20261022').cls, 'HELD');
  assert.match(by('cabin-lf13-consent-lan-20261022').reason, /6 uncommitted change\(s\);21 commit\(s\) on no remote/);
  assert.equal(by('cabin-lf01-phase5-lab').cls, 'ORPHAN');
  assert.equal(by('home-arrange').report_only, true);
  assert.equal(by('home-arrange').root, '/Users/soullab/.claude/worktrees');
});

test('custody/evidence names are report-only even if the script called them RECLAIM', () => {
  const r = D.parseLifecycleReport('/x\n  RECLAIM   1.0G  review-custody-20261201\n  RECLAIM   2M  my-evidence-pack\n  RECLAIM   3M  plain\n');
  assert.equal(r.items.find((i) => i.name === 'review-custody-20261201').report_only, true);
  assert.equal(r.items.find((i) => i.name === 'my-evidence-pack').report_only, true);
  assert.equal(r.items.find((i) => i.name === 'plain').report_only, false);
  assert.match(r.items[0].reason, /custody\/evidence folder — report-only/);
});

test('truncated report is flagged incomplete', () => {
  assert.equal(D.parseLifecycleReport('/x\n  HELD 1M  a — 1 commit(s) on no remote\n').complete, false);
});

// ---- cleanup runner with fake scripts ----
function fakeOps({ lifecycle = true, monitor = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'disk-ops-'));
  const log = path.join(dir, 'calls.log');
  const script = (name, body) => { const p = path.join(dir, name); fs.writeFileSync(p, `#!/bin/bash\n${body}\n`, { mode: 0o755 }); };
  if (monitor) script('storage-health-monitor.sh', `echo "monitor $*" >> "${log}"; echo "  RECLAIM   804M  release-2646"; echo "            removed"; echo done`);
  if (lifecycle) script('checkout-lifecycle.sh', `echo "lifecycle $*" >> "${log}"; cat "${path.join(here, 'fixtures', 'disk', 'lifecycle-report.txt')}"`);
  return { dir, log, paths: { scripts_dir: dir, monitor: path.join(dir, 'storage-health-monitor.sh'), lifecycle: path.join(dir, 'checkout-lifecycle.sh') } };
}
const { execFile } = require('node:child_process');
const spawnFile = (cmd, args) => new Promise((res) => execFile(cmd, args, (err, stdout, stderr) => res({ code: err ? 1 : 0, stdout, stderr })));
const readDisk = async () => D.parseDf(fx('df.txt'));
const calls = (o) => (fs.existsSync(o.log) ? fs.readFileSync(o.log, 'utf8').trim().split('\n') : []);

test('dry run: reads the lifecycle report, never starts the monitor, changes nothing', async () => {
  const o = fakeOps();
  const r = await D.runCleanup({ dryRun: true, paths: o.paths, fs, spawnFile, readDisk });
  assert.equal(r.ok, true);
  assert.equal(r.dry_run, true);
  assert.deepEqual(calls(o), ['lifecycle']);           // no --apply, no monitor
  assert.equal(r.reclaimable.length, 1);
  assert.equal(r.reclaimable[0].name, 'release-2646');
  assert.match(r.would_run_for_real, /storage-health-monitor\.sh cleanup$/);
});

test('real run needs confirmation; with it, runs exactly `monitor cleanup` and sets the 3-minute recheck', async () => {
  const o = fakeOps();
  const refused = await D.runCleanup({ dryRun: false, confirmed: false, paths: o.paths, fs, spawnFile, readDisk });
  assert.match(refused.refused, /confirmation/);
  assert.deepEqual(calls(o), []);
  let t = 1000;
  const r = await D.runCleanup({ dryRun: false, confirmed: true, paths: o.paths, fs, spawnFile, readDisk, now: () => (t += 1) });
  assert.equal(r.ok, true);
  assert.deepEqual(calls(o), ['monitor cleanup']);
  assert.equal(r.recheck_after_ms, 180000);
  assert.equal(r.removed[0].name, 'release-2646');
  assert.equal(r.free_before.used_pct, 96);
});

test('refuses (does not silently skip the custody gate) when checkout-lifecycle.sh is missing', async () => {
  const o = fakeOps({ lifecycle: false });
  const r = await D.runCleanup({ dryRun: false, confirmed: true, paths: o.paths, fs, spawnFile, readDisk });
  assert.match(r.refused, /custody gate would be skipped/);
  assert.deepEqual(calls(o), []);
});

test('one cleanup at a time', async () => {
  const o = fakeOps();
  const r = await D.runCleanup({ dryRun: false, confirmed: true, paths: o.paths, fs, spawnFile, readDisk, inFlight: { value: true } });
  assert.match(r.refused, /already running/);
  assert.deepEqual(calls(o), []);
});

// ---- rendering ----
test('render: report-only rows carry reasons and no action buttons; only dry-run and cleanup act', () => {
  const report = D.parseLifecycleReport(fx('lifecycle-report.txt'));
  const status = { ok: true, status: { volume: D.DATA_VOLUME, disk: D.parseDf(fx('df.txt')), state: 'urgent', thresholds: { notice: 85, urgent: 92 }, trend: D.parseTrends(fx('trends.csv'), Date.parse('2026-12-15')) } };
  const out = R.html({ status, report, reportAt: 1, caches: null, dry: null, run: null, busy: null, recheck: null });
  assert.match(out, /data-disk-state="urgent"/);
  assert.match(out, /96% used · 19\.5 GB free/);
  assert.match(out, /on no remote/);
  assert.match(out, /custody\/evidence folder — report-only/);
  const actions = [...out.matchAll(/data-disk="([a-z-]+)"/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(actions)].sort(), ['caches', 'cleanup', 'dry-run', 'report', 'status']);
  // no per-row buttons: table rows contain no <button>
  for (const row of out.match(/<tr data-disk-row[\s\S]*?<\/tr>/g)) assert.ok(!/<button/.test(row));
});

test('render: notice colour at 85, healthy under it; recheck explains APFS lag', () => {
  const mk = (pct) => ({ status: { ok: true, status: { volume: '/v', disk: { used_pct: pct, free_gb: 50, total_gb: 460 }, state: D.diskState(pct), thresholds: { notice: 85, urgent: 92 }, trend: D.parseTrends('') } } });
  assert.match(R.html(mk(85)), /data-disk-state="notice"/);
  assert.match(R.html(mk(70)), /data-disk-state="ok"/);
  const out = R.html({ ...mk(96), run: { ok: true, command: 'x cleanup', removed: [], output_tail: 'z' }, recheck: { left: '2:41', before_gb: 19.5, done: null } });
  assert.match(out, /APFS reclaims late/);
});

test('allowlist: jarvis:disk is ratified and preload exposes one fixed-verb function', async () => {
  const { INVOKE_CHANNEL_NAMES } = await import('../../scripts/builder/__tests__/desktop-preload-allowlist.mjs');
  assert.ok(INVOKE_CHANNEL_NAMES.includes('jarvis:disk'));
  const pre = fs.readFileSync(path.join(here, '..', 'src', 'preload.js'), 'utf8');
  assert.match(pre, /disk: \(verb\) => ipcRenderer\.invoke\('jarvis:disk', \{ verb: String\(verb \|\| ''\) \}\)/);
  const src = fs.readFileSync(path.join(here, '..', 'src', 'disk-status.js'), 'utf8').replace(/^\s*(\/\/|\*|\/\*).*$/gm, '');
  // The only mutating spawn in the module is `monitor cleanup`; --apply never appears as code.
  assert.equal((src.match(/spawnFile\(paths\.monitor, \['cleanup'\]/g) || []).length, 1);
  assert.equal((src.match(/spawnFile\(/g) || []).length, 2); // report-mode lifecycle + the monitor
  assert.ok(!/['"`]--apply['"`]/.test(src));
});

// ---- the real monitor sends lifecycle output to its log, not stdout; exit 2 = still critical ----
test('removed items are read from the cleanup log the monitor appends to; exit 2 is not "failed"', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'disk-ops-log-'));
  const logFile = path.join(dir, 'storage-cleanup.log');
  fs.writeFileSync(logFile, '  RECLAIM   100M  old-earlier-run\n            removed\n'); // pre-existing: must NOT count
  const mk = (n, b) => { const p = path.join(dir, n); fs.writeFileSync(p, `#!/bin/bash\n${b}\n`, { mode: 0o755 }); return p; };
  const monitor = mk('storage-health-monitor.sh', `printf '  RECLAIM   804M  release-2646\\n            removed\\n  RECLAIM   50M  kept-one\\n            COULD NOT REMOVE: busy\\n' >> "${logFile}"; echo "CRITICAL still"; exit 2`);
  const lifecycle = mk('checkout-lifecycle.sh', 'exit 0');
  const paths = { scripts_dir: dir, monitor, lifecycle, cleanup_log: logFile };
  const r = await D.runCleanup({ dryRun: false, confirmed: true, paths, fs, spawnFile: (c, a) => new Promise((res) => execFile(c, a, (e, so, se) => res({ code: e ? e.code : 0, stdout: so, stderr: se }))), readDisk });
  assert.equal(r.exit_code, 2);
  assert.equal(r.ok, true);                         // it ran; 2 is the disk level
  assert.match(r.exit_meaning, /still above 90%/);
  assert.equal(r.removed_known, true);
  assert.deepEqual(r.removed.map((i) => i.name), ['release-2646', 'kept-one']);
  assert.match(r.removed[1].result, /COULD NOT REMOVE/);
});

test('unreadable cleanup log is reported as unknown, never as "none removed"', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'disk-ops-nolog-'));
  const mk = (n, b) => { const p = path.join(dir, n); fs.writeFileSync(p, `#!/bin/bash\n${b}\n`, { mode: 0o755 }); return p; };
  const paths = { scripts_dir: dir, monitor: mk('storage-health-monitor.sh', 'echo hi'), lifecycle: mk('checkout-lifecycle.sh', 'exit 0'), cleanup_log: path.join(dir, 'missing.log') };
  const r = await D.runCleanup({ dryRun: false, confirmed: true, paths, fs, spawnFile, readDisk });
  assert.equal(r.removed_known, false);
  assert.equal(r.removed, null);
});
