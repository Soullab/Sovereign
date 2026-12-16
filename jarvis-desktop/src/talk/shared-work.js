'use strict';
// The bridge between JARVIS Desktop and the JARVIS skill in Claude Code
// (founder direction 2026-12-06, #1913: "build bridge").
//
// Both read the same two small files in one owner-only folder on this Mac:
//   now.md        the work-in-progress list, kept by the Claude Code skill
//   decisions.md  decisions Kelly made in conversation, NOT YET RECORDED in
//                 the owner record until posted with Kelly's yes
//
// The folder is created owner-only (0700, files 0600). When reading, anything
// writable by others or owned by someone else is refused.
//
// Desktop only READS now.md. It APPENDS to decisions.md only when Kelly clicks
// "Record this" (founder decision 2026-12-06: "Yes, click to record"). It never
// starts, changes or deletes work.
//
// The files stay on this Mac, but their text is sent to Anthropic as context
// each time JARVIS thinks, and an item's text goes into Claude Code when Kelly
// clicks Resolve.
//
// Safety (review of #2595): the folder and files must belong to this user and
// not be writable by others; symlinks, FIFOs and anything but a regular file
// are refused before opening; control characters are removed; text bound for
// the model has its angle brackets neutralised so it cannot close or forge the
// standing block.

const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const os = require('node:os');
const { INVISIBLE, CONTROL } = require('./reply-shape.js');

const NOW = 'now.md';
const DECISIONS = 'decisions.md';
const MAX_READ = 64 * 1024;
// What is shown is what Resolve hands over: the same length, the same text
// apart from ** emphasis (security review of #2595).
const MAX_ITEM = 1000;
const MAX_SHOWN = 1000;
const MAX_DECISION = 400;
const MAX_WORDS = 300;

function defaultDir() {
  return path.join(os.homedir(), '.jarvis', 'work');
}

const myUid = typeof process.getuid === 'function' ? process.getuid() : null;
function ownedAndPrivate(st) {
  if (myUid !== null && st.uid !== myUid) return false;
  return (st.mode & 0o022) === 0;   // nobody else may write to it
}

// Control characters (a lone \r, Unicode line separators) become spaces, so
// one item is always one line; every character that draws nothing is removed,
// so nothing can reach the model or Claude Code that Kelly cannot see
// (security review of #2595; the lists live in reply-shape.js).
function clean(s) {
  return String(s ?? '')
    .replace(CONTROL, ' ')
    // A zero-width joiner is kept only inside an emoji sequence, so emoji
    // such as 👩‍💻 stay whole; everywhere else it is removed with the rest.
    .replace(INVISIBLE, (c) => (c === '\u200d' ? c : ''))
    .replace(/(?<!\p{Extended_Pictographic})\u200d|\u200d(?!\p{Extended_Pictographic})/gu, '')
    .replace(/[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/g, ' ')   // unusual spaces are plain spaces
    .replace(/ {2,}/g, ' ')
    .trim();
}

// For text that goes into the model's <project_standing> block.
function forPrompt(s) {
  return clean(s).replace(/</g, '‹').replace(/>/g, '›');
}

// An item waiting on Kelly: its state marker says "needs you", and it is
// not marked done ("[done] (was [needs you])" is history, not a wait).
function needsKelly(item) {
  const t = String(item || '').toLowerCase();
  return /^\[needs you\]/.test(t);
}
// A security or safety item, by its own words.
function isSecurity(item) {
  return !/^\[done\]/i.test(String(item || '')) && /\b(security|safety)\b/i.test(String(item || ''));
}

function createSharedWork(dir = defaultDir()) {
  function dirState() {
    try {
      const st = fs.lstatSync(dir);
      if (st.isSymbolicLink() || !st.isDirectory() || !ownedAndPrivate(st)) return 'unreadable';
      return 'ok';
    } catch (e) {
      return e && e.code === 'ENOENT' ? 'missing' : 'unreadable';
    }
  }

  function ensureDir() {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const st = fs.lstatSync(dir);
    if (st.isSymbolicLink() || !st.isDirectory() || (myUid !== null && st.uid !== myUid)) throw new Error('work folder refused');
    if ((st.mode & 0o077) !== 0) {
      const again = fs.lstatSync(dir);   // never chmod through a link swapped in
      if (again.isSymbolicLink() || again.ino !== st.ino) throw new Error('work folder refused');
      fs.chmodSync(dir, 0o700);
    }
  }

  // Open a regular file that belongs to this user, without following links or
  // blocking on a FIFO. Returns { fd, st } or throws with a code.
  function openRegular(file, flags) {
    const pre = fs.lstatSync(file);
    if (!pre.isFile() || !ownedAndPrivate(pre)) { const e = new Error('refused'); e.code = 'EREFUSED'; throw e; }
    const fd = fs.openSync(file, flags | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    const st = fs.fstatSync(fd);
    // A hard link could point decisions.md at another file: refuse it.
    if (!st.isFile() || st.ino !== pre.ino || st.dev !== pre.dev || st.nlink !== 1) { fs.closeSync(fd); const e = new Error('refused'); e.code = 'EREFUSED'; throw e; }
    return { fd, st };
  }

  // Returns { status, text }. "missing" means there is no list yet;
  // "unreadable" means one exists (or should) but could not be read. Neither
  // may ever be shown as an empty, calm list (founder review, 2026-12-06).
  function readText(name, fromEnd = false) {
    const ds = dirState();
    if (ds !== 'ok') return { status: ds, text: '' };
    let opened;
    try {
      opened = openRegular(path.join(dir, name), fs.constants.O_RDONLY);
      const len = Math.min(opened.st.size, MAX_READ);
      const buf = Buffer.alloc(len);
      // The work list is read from the top, where active work is; decisions
      // from the end, where the newest are. Never a cut-off line.
      const from = fromEnd ? opened.st.size - len : 0;
      const got = fs.readSync(opened.fd, buf, 0, len, from);
      let text = buf.subarray(0, got).toString('utf8');
      if (opened.st.size > MAX_READ) {
        text = fromEnd ? text.slice(text.indexOf('\n') + 1) : text.slice(0, Math.max(0, text.lastIndexOf('\n')));
      }
      return { status: 'ok', text, cut: opened.st.size > MAX_READ, updated: opened.st.mtime.toISOString() };
    } catch (e) {
      return { status: e && e.code === 'ENOENT' ? 'missing' : 'unreadable', text: '' };
    } finally {
      if (opened) try { fs.closeSync(opened.fd); } catch { /* ignore */ }
    }
  }

  // Lines that start with "- " are items; everything else (headings, blanks) is
  // left out. Each item keeps its full text (raw) for Resolve, and a shorter
  // plain version for the screen.
  function rawItems(text) {
    return String(text || '').split('\n')
      .map((l) => l.trim())
      .filter((l) => l.startsWith('- '))
      .map((l) => clean(l.slice(2)))
      .filter(Boolean);
  }
  // An item longer than the cap is shown cut, with "…", and is never handed
  // to Claude Code: Resolve hands over whole items only (review of #2595).
  const capped = (full) => (full.length > MAX_ITEM ? `${full.slice(0, MAX_ITEM)}…` : full);
  const shown = (raw) => raw.replace(/\*\*/g, '').slice(0, MAX_SHOWN + 1);

  // A stable id for an item, from its full text. MAIN finds the item again by
  // this id, so the renderer never sends item text back.
  const idFor = (text) => `w${crypto.createHash('sha256').update(text).digest('hex').slice(0, 16)}`;

  function read() {
    const n = readText(NOW);
    const d = readText(DECISIONS, true);
    // The whole list, never the first 40: a decision waiting on Kelly or a
    // security item must never disappear because the list grew (founder
    // ruling 2026-12-08; Stage 1). The list keeps its own order; the counts
    // of items that need Kelly and of security or safety items travel with it.
    // MAX_READ still bounds the read; `cut` says when the file was longer.
    const raws = rawItems(n.text);
    return {
      now: raws.map((r) => shown(capped(r))),
      decisions: rawItems(d.text).map((r) => shown(capped(r))),
      items: raws.map((full) => ({ id: idFor(full), text: shown(capped(full)), raw: capped(full), whole: full.length <= MAX_ITEM })),
      needs_you: raws.filter(needsKelly).length,
      security: raws.filter(isSecurity).length,
      updated: n.updated || null,
      cut: { now: Boolean(n.cut), decisions: Boolean(d.cut) },
      status: { now: n.status, decisions: d.status },
    };
  }

  // The item as it stands in the list now, or null if it changed or is gone.
  function findItem(id) {
    if (typeof id !== 'string' || !/^w[0-9a-f]{16}$/.test(id)) return null;
    return read().items.find((it) => it.id === id) || null;
  }

  // One decision, one line, appended only on Kelly's click. Kelly's own words
  // are kept with it where there are any. A decision that is already the last
  // one written is not written twice; going back to an earlier decision is
  // written again, so the newest line is always the one that stands.
  // Returns { line, duplicate }.
  // `revises`: the date of the decision this one revises, 'unknown' when
  // JARVIS marked it a revision but the earlier line was not found, or ''.
  function appendDecision(text, kellyWords, date = new Date(), revises = '') {
    const t = clean(text).replace(/\*\*/g, '').slice(0, MAX_DECISION);
    if (!t) return null;
    const words = clean(kellyWords).replace(/\*\*/g, '').replace(/"/g, '”').slice(0, MAX_WORDS);
    ensureDir();
    const file = path.join(dir, DECISIONS);
    const day = date.toISOString().slice(0, 10);
    // The decision sentence is JARVIS's wording; Kelly's own words are quoted
    // separately, so the two are never confused (security review of #2595).
    const who = words
      ? `(JARVIS's wording; Kelly said: "${words}"; recorded by Kelly's click in JARVIS Desktop.)`
      : '(JARVIS\'s wording, recorded by Kelly\'s click in JARVIS Desktop.)';
    const rev = /^\d{4}-\d{2}-\d{2}$/.test(revises) ? ` Revises the decision of ${revises}.`
      : revises === 'unknown' ? ' Marked as a revision; the earlier decision was not found in the kept list.' : '';
    const line = `- ${day} · ${t} ${who}${rev} **NOT YET RECORDED.**`;
    let fd;
    try {
      try {
        fd = openRegular(file, fs.constants.O_RDWR | fs.constants.O_APPEND).fd;
      } catch (e) {
        if (e.code !== 'ENOENT') throw e;
        fd = fs.openSync(file, fs.constants.O_RDWR | fs.constants.O_APPEND | fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_NOFOLLOW, 0o600);
      }
      const st = fs.fstatSync(fd);
      fs.fchmodSync(fd, 0o600);
      const existing = st.size > 0 ? Buffer.alloc(Math.min(st.size, MAX_READ)) : Buffer.alloc(0);
      if (existing.length) fs.readSync(fd, existing, 0, existing.length, st.size - existing.length);
      const before = existing.toString('utf8');
      const last = rawItems(before).pop();
      if (last && last.includes(` · ${t} (`)) return { line, duplicate: true };
      const lead = st.size > 0 && !before.endsWith('\n') ? '\n' : '';
      fs.writeSync(fd, `${lead}${line}\n`);
    } finally {
      if (fd !== undefined) try { fs.closeSync(fd); } catch { /* ignore */ }
    }
    return { line, duplicate: false };
  }

  return { read, findItem, appendDecision, dir };
}

module.exports = { createSharedWork, defaultDir, forPrompt, clean, needsKelly, isSecurity, NOW, DECISIONS };
