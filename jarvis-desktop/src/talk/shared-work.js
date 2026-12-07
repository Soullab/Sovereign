'use strict';
// The bridge between JARVIS Desktop and the JARVIS skill in Claude Code
// (founder direction 2026-12-06, #1913: "build bridge").
//
// Both read the same two small files in one owner-only folder on this Mac:
//   now.md        the work-in-progress list, kept by the Claude Code skill
//   decisions.md  decisions Kelly made in conversation, NOT YET RECORDED in
//                 the owner record until posted with Kelly's yes
//
// Desktop only READS now.md, and only APPENDS one line at a time to
// decisions.md. It never starts, changes or deletes work. The folder is 0700,
// the files 0600, and a symlink in either place is refused. Nothing here
// leaves the Mac except as context Claude thinks with.

const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const os = require('node:os');

const NOW = 'now.md';
const DECISIONS = 'decisions.md';
const MAX_READ = 64 * 1024;
const MAX_DECISION = 400;

function defaultDir() {
  return path.join(os.homedir(), '.jarvis', 'work');
}

function createSharedWork(dir = defaultDir()) {
  function dirOk() {
    try {
      const st = fs.lstatSync(dir);
      return st.isDirectory() && !st.isSymbolicLink();
    } catch { return false; }
  }

  function ensureDir() {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (!dirOk()) throw new Error('work folder refused');
    const st = fs.lstatSync(dir);
    if ((st.mode & 0o077) !== 0) fs.chmodSync(dir, 0o700);
  }

  // Returns { status, text }. "missing" means there is no list yet;
  // "unreadable" means one exists (or should) but could not be read. Neither
  // may ever be shown as an empty, calm list (founder review, 2026-12-06).
  function readText(name) {
    try {
      const st = fs.lstatSync(dir);
      if (st.isSymbolicLink() || !st.isDirectory()) return { status: 'unreadable', text: '' };
    } catch (e) {
      return { status: e && e.code === 'ENOENT' ? 'missing' : 'unreadable', text: '' };
    }
    const file = path.join(dir, name);
    let fd;
    try {
      fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
      const st = fs.fstatSync(fd);
      if (!st.isFile()) return { status: 'unreadable', text: '' };
      const len = Math.min(st.size, MAX_READ);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, Math.max(0, st.size - len)); // the newest part if it is long
      return { status: 'ok', text: buf.toString('utf8') };
    } catch (e) {
      return { status: e && e.code === 'ENOENT' ? 'missing' : 'unreadable', text: '' };
    } finally {
      if (fd !== undefined) try { fs.closeSync(fd); } catch { /* ignore */ }
    }
  }

  // Lines that start with "- " are items; everything else (headings, blanks) is
  // left out of the screen. Each item is plain text, never markup.
  function items(text) {
    return String(text || '').split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.startsWith('- '))
      .map((l) => l.slice(2).replace(/\*\*/g, '').slice(0, 400));
  }

  // A stable id for an item, from its own text. MAIN finds the item again by
  // this id, so the renderer never sends item text back (founder, 2026-12-06:
  // "a Resolve option with each issue").
  const idFor = (text) => `w${crypto.createHash('sha256').update(text).digest('hex').slice(0, 16)}`;

  function read() {
    const n = readText(NOW);
    const d = readText(DECISIONS);
    const now = items(n.text).slice(-40);
    return {
      now,
      decisions: items(d.text).slice(-40),
      items: now.map((text) => ({ id: idFor(text), text })),
      status: { now: n.status, decisions: d.status },
    };
  }

  // The item as it stands in the list now, or null if it changed or is gone.
  function findItem(id) {
    if (typeof id !== 'string' || !/^w[0-9a-f]{16}$/.test(id)) return null;
    return read().items.find((it) => it.id === id) || null;
  }

  // One decision, one line, appended. Returns the line written, or null.
  function appendDecision(text, date = new Date()) {
    const t = String(text || '').replace(/\s+/g, ' ').replace(/\*\*/g, '').trim().slice(0, MAX_DECISION);
    if (!t) return null;
    ensureDir();
    const day = date.toISOString().slice(0, 10);
    const line = `- ${day} · ${t} (Kelly, said to JARVIS Desktop.) **NOT YET RECORDED.**\n`;
    const file = path.join(dir, DECISIONS);
    const flags = fs.constants.O_WRONLY | fs.constants.O_APPEND | fs.constants.O_CREAT | fs.constants.O_NOFOLLOW;
    const fd = fs.openSync(file, flags, 0o600);
    try {
      if (!fs.fstatSync(fd).isFile()) throw new Error('decisions file refused');
      fs.fchmodSync(fd, 0o600);
      fs.writeSync(fd, line);
    } finally {
      fs.closeSync(fd);
    }
    return line.trim();
  }

  return { read, findItem, appendDecision, dir };
}

module.exports = { createSharedWork, defaultDir, NOW, DECISIONS };
