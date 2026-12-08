'use strict';
// A bounded, plain summary of current project standing for JARVIS to think with.
//
// Sources, all already readable by Desktop:
//   · the Founder Workspace view model (programmes, Work Units, open asks, monitor)
//   · docs/PRIORITY_THREAD_LOG.md in the bound workspace (the dated record of
//     rulings, lane openings and closures): a one-line index of every entry, the
//     full entries whose headers match the question, and the newest entries.
//     Before 2026-12-01 only the first 9000 characters were sent, so any lane not
//     in the newest two or three entries (Writer's Studio, founder witness) was
//     invisible and JARVIS told the founder it had no notes on it.
//   · docs/canon/*.md: titles only (first heading), so JARVIS knows what canon exists
//   · the checkout's own commit SHA, read from .git files, so the picture is
//     labelled "as of <sha>, log dated through <date>"
//
// Each log entry gets a plain status read only from that entry's own header words
// (live / built, not live / merged, not shown deployed / planned only), or "not
// clear from the log". Nothing is called live unless its entry says deployed or
// production-witnessed. The founder's ruling: "Yes, teach it our projects" and
// "Yes, go ahead", 2026-12-01.
//
// Only names, states and plain summaries are taken. No member data is in these
// sources, and nothing here reads beyond them.

const fs = require('node:fs');
const path = require('node:path');

const HEAD_CHARS = 5000;        // newest entries, verbatim
const RELEVANT_CHARS = 9000;    // entries matching the question, verbatim
const ENTRY_CHARS = 4000;       // per matching entry
const INDEX_LINE_CHARS = 240;   // per lane-index line
const LOG_MAX_BYTES = 2_000_000;
const MAX_ITEMS = 25;
const CANON_MAX = 150;
const CANON_TITLE_CHARS = 110;
const FINISHED = new Set(['CLOSED', 'ADJUDICATED', 'STOPPED', 'RETURNED', 'SUPERSEDED']);

const arr = (v) => (Array.isArray(v) ? v : []);
const line = (s, n = 220) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

function summarizeViewModel(vm) {
  if (!vm || vm.ok === false) return 'Founder Workspace view: not readable right now.';
  const out = [];
  const units = arr(vm.work?.units).filter((u) => !FINISHED.has(String(u?.state || '').toUpperCase()));
  out.push(`Open Work Units (${units.length}):`);
  for (const u of units.slice(0, MAX_ITEMS)) {
    const ask = arr(u.needs_founder)[0];
    out.push(`- ${line(u.title, 160)} — state ${line(u.state, 30)}${ask ? `; waiting on Kelly: ${line(ask.what || ask.action, 160)}` : ''}`);
  }
  const progs = arr(vm.programme_state?.programmes);
  if (progs.length) {
    out.push(`Programmes (${progs.length}, first ${Math.min(progs.length, MAX_ITEMS)}):`);
    for (const p of progs.slice(0, MAX_ITEMS)) out.push(`- ${line(p.name || p.id, 80)}: ${line(p.standing || 'standing not projected', 120)} (${line(p.evidence_state, 40)})`);
  }
  const watch = arr(vm.monitor).filter((m) => m && ['warn', 'failed'].includes(m.level));
  if (watch.length) {
    out.push('Being watched:');
    for (const m of watch.slice(0, 12)) out.push(`- ${line(m.subject, 100)}: ${line(m.plain, 200)}`);
  }
  return out.join('\n');
}

// The log's newest entries come first, so the head of the file is the freshest standing.
function priorityThreadHead(root, chars = HEAD_CHARS) {
  return readLog(root).slice(0, chars);
}

function readLog(root) {
  if (!root) return '';
  try { return fs.readFileSync(path.join(root, 'docs', 'PRIORITY_THREAD_LOG.md'), 'utf8').slice(0, LOG_MAX_BYTES); } catch { return ''; }
}

// Each dated entry is a top-level bullet: "- **YYYY-MM-DD — Lane · ...**", newest first.
function parseEntries(text) {
  const out = [];
  const re = /^- \*\*(\d{4}-\d{2}-\d{2}) — /gm;
  const starts = [];
  let m;
  while ((m = re.exec(text))) starts.push({ at: m.index, date: m[1], headAt: m.index + m[0].length });
  for (let i = 0; i < starts.length; i++) {
    const body = text.slice(starts[i].at, i + 1 < starts.length ? starts[i + 1].at : text.length).trimEnd();
    const rest = text.slice(starts[i].headAt, starts[i].headAt + 600);
    const close = rest.indexOf('**');
    const header = line(close >= 0 ? rest.slice(0, close) : rest.split('\n')[0], 600);
    out.push({ date: starts[i].date, header, lane: line(header.split(' · ')[0], 120), body });
  }
  return out;
}

const STOP = new Set(['that', 'this', 'with', 'have', 'make', 'sure', 'check', 'want', 'like', 'what', 'where', 'about',
  'would', 'there', 'their', 'from', 'been', 'ready', 'need', 'into', 'just', 'some', 'than', 'then', 'them', 'they',
  'were', 'will', 'your', 'when', 'which', 'could', 'should', 'happened', 'review', 'look', 'state', 'things', 'thing']);

function words(s) {
  return new Set(String(s || '').toLowerCase().replace(/[\u2019']/g, '').replace(/[^a-z0-9]+/g, ' ').split(' ')
    .map((w) => (w.length > 4 && w.endsWith('s') ? w.slice(0, -1) : w))
    .filter((w) => w.length >= 4 && !STOP.has(w)));
}

// Entries whose header shares the most words with the question, newest first.
function relevantEntries(entries, question, max = 3) {
  const q = words(question);
  if (!q.size) return [];
  const scored = entries.map((e) => { const h = words(e.header); let n = 0; for (const w of q) if (h.has(w)) n++; return { e, n }; });
  const best = Math.max(0, ...scored.map((x) => x.n));
  if (!best) return [];
  return scored.filter((x) => x.n === best).slice(0, max).map((x) => x.e);
}

// Plain status from the entry's own header words only. Order matters: an explicit
// "not merged" / "not deployed" outranks a bare MERGED elsewhere in the header.
function statusOf(header) {
  const h = String(header || '');
  const negLive = /\bnot (merged|deployed|live)\b|production unchanged|nothing built/i.test(h);
  if (!negLive && /DEPLOYED|PRODUCTION-WITNESSED|production-witnessed/.test(h)) return 'LIVE';
  if (/built dark|not merged|PR for founder review/i.test(h)) return 'BUILT, NOT LIVE';
  if (!negLive && /\bMERGED\b/.test(h)) return 'MERGED, NOT SHOWN DEPLOYED';
  if (/docs only|nothing built|\bPROPOSED\b|design only/i.test(h)) return 'PLANNED ONLY';
  return 'STATUS NOT CLEAR FROM THE LOG';
}

function laneIndex(entries) {
  return entries.map((e) => {
    const ruling = /RULINGS? TAKEN/.test(e.header) ? '; founder ruling recorded' : '';
    return `- ${e.date} [${statusOf(e.header)}${ruling}] ${line(e.header, INDEX_LINE_CHARS)}`;
  }).join('\n');
}

function canonTitles(root) {
  if (!root) return [];
  const dir = path.join(root, 'docs', 'canon');
  let files;
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort(); } catch { return []; }
  return files.slice(0, CANON_MAX).map((f) => {
    let title = '';
    try {
      const fd = fs.openSync(path.join(dir, f), 'r');
      try { const b = Buffer.alloc(600); const n = fs.readSync(fd, b, 0, 600, 0); title = (b.toString('utf8', 0, n).match(/^#\s+(.+)$/m) || [])[1] || ''; } finally { fs.closeSync(fd); }
    } catch {}
    return line(title || f.replace(/\.md$/, '').replace(/[_-]+/g, ' '), CANON_TITLE_CHARS);
  });
}

// The checkout's commit, read from .git files (no child process). Handles a normal
// clone and a worktree (.git file -> gitdir), detached or on a branch.
function checkoutSha(root) {
  if (!root) return '';
  try {
    let gitDir = path.join(root, '.git');
    if (fs.statSync(gitDir).isFile()) {
      const m = fs.readFileSync(gitDir, 'utf8').match(/^gitdir:\s*(.+)$/m);
      if (!m) return '';
      gitDir = path.resolve(root, m[1].trim());
    }
    const head = fs.readFileSync(path.join(gitDir, 'HEAD'), 'utf8').trim();
    if (/^[0-9a-f]{40}$/.test(head)) return head;
    const ref = (head.match(/^ref:\s*(.+)$/) || [])[1];
    if (!ref) return '';
    let common = gitDir;
    try { common = path.resolve(gitDir, fs.readFileSync(path.join(gitDir, 'commondir'), 'utf8').trim()); } catch {}
    for (const d of [gitDir, common]) {
      try { const v = fs.readFileSync(path.join(d, ref), 'utf8').trim(); if (/^[0-9a-f]{40}$/.test(v)) return v; } catch {}
    }
    const packed = fs.readFileSync(path.join(common, 'packed-refs'), 'utf8');
    const pm = packed.split('\n').find((l) => l.endsWith(` ${ref}`));
    return pm ? pm.slice(0, 40) : '';
  } catch { return ''; }
}

function composeStanding({ vm, root, question }) {
  const log = readLog(root);
  const entries = log ? parseEntries(log) : [];
  const sha = checkoutSha(root);
  const parts = [[
    `This picture is read-only, taken from the repository checkout${sha ? ` at commit ${sha.slice(0, 9)}` : ' (commit not readable)'}`,
    entries.length ? `; the priority thread log is dated ${entries[entries.length - 1].date} to ${entries[0].date}, so it is HISTORY: nothing after ${entries[0].date} is in it, and it must never be presented as today's state.` : '; the priority thread log was not readable.',
    ' Statuses in square brackets come only from each entry\'s own words and are as of that entry\'s date; a later entry may have changed them. Only LIVE means members can use it now; everything else is not live, whatever it plans. A lane with no entry since the log\'s first date is not covered here, and GitHub owner issues are not included.',
  ].join('')];
  // Stage 1 (2026-12-08): the Work Unit store is no longer kept current, so it
  // is history, dated, and never "now". Today's work is the shared work list.
  const unitDates = arr(vm?.work?.units).map((u) => (String(u?.last_event || '').match(/\d{4}-\d{2}-\d{2}/) || [])[0]).filter(Boolean).sort();
  const lastUnit = unitDates.length ? unitDates[unitDates.length - 1] : 'an unknown date';
  parts.push(`HISTORY, not today: the older Work Unit records (last changed ${lastUnit}). Never present these as current or as waiting on Kelly now; today's work and what needs Kelly are in the shared work list below:\n${summarizeViewModel(vm)}`);
  if (!log) return parts.join('\n\n');
  if (entries.length) {
    parts.push(`Every lane in the priority thread log, one line per dated entry (newest first). A lane listed here exists even if it is not in the newest entries:\n${laneIndex(entries)}`);
    const rel = relevantEntries(entries, question);
    if (rel.length) {
      let budget = RELEVANT_CHARS;
      const texts = [];
      for (const e of rel) { const t = e.body.slice(0, Math.min(ENTRY_CHARS, budget)); if (!t) break; texts.push(t); budget -= t.length; }
      parts.push(`Full log entries that match this question (may be cut off):\n${texts.join('\n\n')}`);
    }
  }
  parts.push(`Newest entries of the priority thread log (newest first; may be cut off):\n${log.slice(0, HEAD_CHARS)}`);
  const canon = canonTitles(root);
  if (canon.length) parts.push(`Canon documents that exist (titles only; their content is not included):\n${canon.map((t) => `- ${t}`).join('\n')}`);
  return parts.join('\n\n');
}

module.exports = { composeStanding, summarizeViewModel, priorityThreadHead, parseEntries, relevantEntries, laneIndex, statusOf, canonTitles, checkoutSha };
