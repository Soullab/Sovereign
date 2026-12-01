'use strict';
// A bounded, plain summary of current project standing for JARVIS to think with.
//
// Sources, all already readable by Desktop:
//   · the Founder Workspace view model (programmes, Work Units, open asks, monitor)
//   · the newest entries of docs/PRIORITY_THREAD_LOG.md in the bound workspace
//     (the dated record of rulings, lane openings and closures)
//
// Only names, states and plain summaries are taken. No member data is in these
// sources, and nothing here reads beyond them.

const fs = require('node:fs');
const path = require('node:path');

const LOG_CHARS = 9000;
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
function priorityThreadHead(root, chars = LOG_CHARS) {
  if (!root) return '';
  const file = path.join(root, 'docs', 'PRIORITY_THREAD_LOG.md');
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const buf = Buffer.alloc(chars);
      const n = fs.readSync(fd, buf, 0, chars, 0);
      return buf.toString('utf8', 0, n);
    } finally { fs.closeSync(fd); }
  } catch { return ''; }
}

function composeStanding({ vm, root }) {
  const parts = [summarizeViewModel(vm)];
  const head = priorityThreadHead(root);
  if (head) parts.push(`Newest entries of the priority thread log (dated rulings and lane changes, newest first; may be cut off):\n${head}`);
  return parts.join('\n\n');
}

module.exports = { composeStanding, summarizeViewModel, priorityThreadHead };
