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

function laneIndex(entries) {
  return entries.map((e) => `- ${e.date} — ${line(e.header, INDEX_LINE_CHARS)}`).join('\n');
}

function composeStanding({ vm, root, question }) {
  const parts = [summarizeViewModel(vm)];
  const log = readLog(root);
  if (!log) return parts.join('\n\n');
  const entries = parseEntries(log);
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
  return parts.join('\n\n');
}

module.exports = { composeStanding, summarizeViewModel, priorityThreadHead, parseEntries, relevantEntries, laneIndex };
