'use strict';
// The JARVIS conversation, kept on this Mac so it survives closing the app
// (founder direction 2026-12-06, R3 on #1913: "remember and resume").
//
// Owner-only by construction (#1980): the folder is 0700, the file is 0600,
// written to a temp file and renamed into place. A symlinked folder is
// refused; a symlink in place of the file is never read and is replaced on the
// next save. The file itself stays on this Mac, but its recent turns are sent to
// Anthropic as context each time JARVIS thinks (claude-thinker.js). "Start
// over" deletes the file.
//
// What is stored is display data plus the model's conversation context. It is
// re-validated on every load by the controller: an edited file cannot add an
// action, a URL or an approval, and a decision's quoted words always come from
// the visible turn before it. A decision is only ever written down by Kelly's
// click.

const fs = require('node:fs');
const path = require('node:path');

const FILE = 'conversation.v1.json';
// Long pastes are kept whole (2026-12-07); the controller keeps the kept
// text under about 3 million characters, which fits well inside this.
const MAX_BYTES = 16 * 1024 * 1024;

function createConversationStore(dir) {
  const file = path.join(dir, FILE);

  function ensureDir() {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const st = fs.lstatSync(dir);
    if (st.isSymbolicLink() || !st.isDirectory()) throw new Error('conversation folder refused');
    if ((st.mode & 0o077) !== 0) fs.chmodSync(dir, 0o700);
  }

  // What loading found: 'ok' with the data, 'missing' when there is truly no
  // file (ENOENT), or 'unreadable' when a file is there but refused (symlink,
  // other owner, writable by others, too big, damaged). load() below is the
  // same as before: data or null. read() lets a caller tell the two apart; the
  // Library uses it so a file that could not be read leaves its seeding pending.
  function read() {
    try {
      const st = fs.lstatSync(file);
      if (st.isSymbolicLink() || !st.isFile() || st.size > MAX_BYTES) return { status: 'unreadable', data: null };
      if (typeof process.getuid === 'function' && st.uid !== process.getuid()) return { status: 'unreadable', data: null };
      if ((st.mode & 0o022) !== 0) return { status: 'unreadable', data: null };
      // Open without following links or blocking on a FIFO swapped in.
      const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
      let raw;
      try {
        const fst = fs.fstatSync(fd);
        if (!fst.isFile() || fst.ino !== st.ino) return { status: 'unreadable', data: null };
        raw = fs.readFileSync(fd, 'utf8');
      } finally { fs.closeSync(fd); }
      const parsed = JSON.parse(raw);
      return parsed && parsed.schema === 'jarvis-conversation.v1' ? { status: 'ok', data: parsed } : { status: 'unreadable', data: null };
    } catch (e) {
      return { status: e && e.code === 'ENOENT' ? 'missing' : 'unreadable', data: null };
    }
  }

  function load() {
    return read().data;
  }

  function save(data) {
    ensureDir();
    const text = JSON.stringify({ schema: 'jarvis-conversation.v1', saved_at: new Date().toISOString(), ...data });
    if (Buffer.byteLength(text) > MAX_BYTES) return false;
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

  // Start over: the saved file and any leftover temporary copy are deleted.
  function clear() {
    try { fs.unlinkSync(file); } catch { /* nothing to clear */ }
    try {
      for (const name of fs.readdirSync(dir)) {
        if (name.startsWith(`${FILE}.`) && name.endsWith('.tmp')) { try { fs.unlinkSync(path.join(dir, name)); } catch { /* ignore */ } }
      }
    } catch { /* no folder */ }
  }

  return { load, read, save, clear, file };
}

// A store that keeps nothing: used when no folder is given (tests, dev).
function memoryStore() {
  let data = null;
  return { load: () => data, read: () => ({ status: data ? 'ok' : 'missing', data }), save: (d) => { data = JSON.parse(JSON.stringify(d)); return true; }, clear: () => { data = null; } };
}

module.exports = { createConversationStore, memoryStore, FILE };
