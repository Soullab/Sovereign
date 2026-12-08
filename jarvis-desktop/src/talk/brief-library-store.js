'use strict';
// The Library of briefs, kept on this Mac (founder request 2026-12-07: "one
// place to browse and reread every brief JARVIS has drafted").
//
// Same custody as the saved conversation (conversation-store.js), file for
// file: the folder is 0700, the file is 0600, written to a temp file and
// renamed into place. A symlinked folder is refused; a symlink in place of the
// file is never read and is replaced on the next save; a file owned by someone
// else, or writable by others, is not loaded.
//
// Unlike the conversation, this store has NO clear(). The Library is a record
// of what was drafted, so "Start over" (which deletes conversation.v1.json)
// never touches it. Briefs only leave it when the oldest pass the bound kept
// by brief-library.js.
//
// A Library file that is there but cannot be loaded (damaged, refused, too big)
// is never overwritten silently: before the next save it is moved aside to
// brief-library.v1.json.unreadable-<time>, owner-only, and only the 3 newest of
// those copies are kept.
//
// The file stays on this Mac. Nothing in it is sent anywhere by the Library.

const fs = require('node:fs');
const path = require('node:path');

const FILE = 'brief-library.v1.json';
const SCHEMA = 'jarvis-brief-library.v1';
// 1000 briefs of the largest size validateBrief allows come to well under this.
const MAX_BYTES = 24 * 1024 * 1024;
const ASIDE = `${FILE}.unreadable-`;
const KEEP_ASIDE = 3;

function createBriefLibraryStore(dir) {
  const file = path.join(dir, FILE);
  // When this run moved an unreadable Library file aside (kept in memory only).
  let setAsideAt = null;

  function ensureDir() {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const st = fs.lstatSync(dir);
    if (st.isSymbolicLink() || !st.isDirectory()) throw new Error('library folder refused');
    if ((st.mode & 0o077) !== 0) fs.chmodSync(dir, 0o700);
  }

  function load() {
    try {
      const st = fs.lstatSync(file);
      if (st.isSymbolicLink() || !st.isFile() || st.size > MAX_BYTES) return null;
      if (typeof process.getuid === 'function' && st.uid !== process.getuid()) return null;
      if ((st.mode & 0o022) !== 0) return null;
      // Open without following links or blocking on a FIFO swapped in.
      const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
      let raw;
      try {
        const fst = fs.fstatSync(fd);
        if (!fst.isFile() || fst.ino !== st.ino) return null;
        raw = fs.readFileSync(fd, 'utf8');
      } finally { fs.closeSync(fd); }
      const parsed = JSON.parse(raw);
      return parsed && parsed.schema === SCHEMA ? parsed : null;
    } catch {
      return null;
    }
  }

  // If a file is there that load() cannot use, keep it: move it aside rather
  // than let the next save replace it. Throws if it cannot be moved, so the
  // save does not go ahead and nothing is lost.
  function moveAsideIfUnreadable() {
    try { fs.lstatSync(file); } catch { return; }   // nothing there
    if (load() !== null) return;                      // it loads: the save replaces it as usual
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const taken = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };
    let target = path.join(dir, `${ASIDE}${stamp}`);
    for (let n = 1; taken(target); n += 1) target = path.join(dir, `${ASIDE}${stamp}-${n}`);
    fs.renameSync(file, target);   // moves a symlink itself, never what it points at
    try { if (fs.lstatSync(target).isFile()) fs.chmodSync(target, 0o600); } catch { /* not ours to change */ }
    setAsideAt = new Date().toISOString();
    // Keep the copy just made, plus the newest of the others, 3 in all. "Newest"
    // is by modification time, not by name, so a clock that went backwards
    // cannot make the copy just made, or a newer one, the one that is removed.
    try {
      const mine = path.basename(target);
      const others = fs.readdirSync(dir).filter((n) => n.startsWith(ASIDE) && n !== mine)
        .map((n) => { let t = 0; try { t = fs.lstatSync(path.join(dir, n)).mtimeMs; } catch { /* gone */ } return { n, t }; })
        .sort((a, b) => b.t - a.t || (a.n < b.n ? 1 : -1));
      for (const old of others.slice(KEEP_ASIDE - 1)) { try { fs.unlinkSync(path.join(dir, old.n)); } catch { /* ignore */ } }
    } catch { /* no folder */ }
  }

  function save(data) {
    ensureDir();
    const text = JSON.stringify({ schema: SCHEMA, saved_at: new Date().toISOString(), ...data });
    if (Buffer.byteLength(text) > MAX_BYTES) return false;
    moveAsideIfUnreadable();
    const tmp = `${file}.${process.pid}.tmp`;
    try { fs.unlinkSync(tmp); } catch { /* none */ }
    try {
      fs.writeFileSync(tmp, text, { mode: 0o600, flag: 'wx' });
      try {
        const st = fs.lstatSync(file);
        if (st.isSymbolicLink()) fs.unlinkSync(file);
      } catch { /* no previous file */ }
      fs.renameSync(tmp, file);
    } catch (e) {
      try { fs.unlinkSync(tmp); } catch { /* none */ }   // never leave a stray copy behind
      throw e;
    }
    return true;
  }

  return { load, save, file, get setAsideAt() { return setAsideAt; } };
}

// A store that keeps nothing: used when no folder is given (tests, dev).
function memoryBriefLibraryStore() {
  let data = null;
  return { load: () => data, save: (d) => { data = JSON.parse(JSON.stringify(d)); return true; } };
}

module.exports = { createBriefLibraryStore, memoryBriefLibraryStore, FILE, SCHEMA, MAX_BYTES, ASIDE, KEEP_ASIDE };
