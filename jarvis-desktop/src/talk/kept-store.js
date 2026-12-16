'use strict';
// What Kelly asked JARVIS to keep (R1, founder rulings 2026-12-10: "Yes, after
// install", "Yes, both", "Yes, proceed with R1 as designed"). One plain text
// file per item in ~/.jarvis/kept/, so Kelly can open the folder in any editor
// and losing JARVIS loses nothing.
//
// Custody is the Library's (brief-library-store.js), applied per file: the
// folder is 0700 and a symlinked folder is refused; every file is 0600, written
// to a temp file and renamed into place; a file that is a symlink, owned by
// someone else, writable by others or too big is never read; every file is
// re-validated on load.
//
// Differences from the Library, all on the side of never losing anything:
//   - A new item never replaces a file: its name is new, and the temp file is
//     created exclusively.
//   - A file that cannot be read or validated is reported as unreadable and is
//     never rewritten, moved or deleted.
//   - Deleting is only Kelly's deliberate act, confirmed first, one readable
//     item at a time (combined candidate). There is no clear. "Start over"
//     does not reach this folder.
//
// This store sends nothing anywhere. talk-controller.js adds a few related
// items to a turn's standing for Claude (recall.js); see claude-thinker.js.

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const KEPT = require('./kept.js');

const MAX_FILE_BYTES = 1024 * 1024;   // a 150,000-character message plus its fields fits well within this
const MAX_FILES = 5000;               // the most files one listing looks at (newest names first)
const NAME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-[a-z0-9]{4}(?:-[a-z0-9-]{1,40})?\.md$/;

function defaultDir() {
  return path.join(os.homedir(), '.jarvis', 'kept');
}

function createKeptStore(dir = defaultDir(), { random = () => Math.random() } = {}) {
  function ensureDir() {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const st = fs.lstatSync(dir);
    if (st.isSymbolicLink() || !st.isDirectory()) throw new Error('kept folder refused');
    if ((st.mode & 0o077) !== 0) fs.chmodSync(dir, 0o700);
  }

  function dirUsable() {
    try {
      const st = fs.lstatSync(dir);
      return !st.isSymbolicLink() && st.isDirectory();
    } catch { return false; }
  }

  // One file, read with the Library's checks. null when it may not be used.
  function readOne(name) {
    const file = path.join(dir, name);
    try {
      const st = fs.lstatSync(file);
      if (st.isSymbolicLink() || !st.isFile() || st.size > MAX_FILE_BYTES) return null;
      if (typeof process.getuid === 'function' && st.uid !== process.getuid()) return null;
      if ((st.mode & 0o022) !== 0) return null;
      const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
      let raw;
      try {
        const fst = fs.fstatSync(fd);
        if (!fst.isFile() || fst.ino !== st.ino) return null;
        raw = fs.readFileSync(fd, 'utf8');
      } finally { fs.closeSync(fd); }
      const item = KEPT.parse(raw);
      return item ? { ...item, file: name } : null;
    } catch {
      return null;
    }
  }

  // Every kept item, newest first, plus the names of files that could not be used.
  // status: 'ok' | 'missing' (nothing kept yet) | 'unreadable' (the folder itself).
  function list() {
    if (!fs.existsSync(dir)) return { status: 'missing', items: [], unreadable: [], cut: false };
    if (!dirUsable()) return { status: 'unreadable', items: [], unreadable: [], cut: false };
    let names;
    try { names = fs.readdirSync(dir); } catch { return { status: 'unreadable', items: [], unreadable: [], cut: false }; }
    const mine = names.filter((n) => n.endsWith('.md') && !n.startsWith('.')).sort().reverse();
    const cut = mine.length > MAX_FILES;
    const items = [];
    const unreadable = [];
    for (const n of mine.slice(0, MAX_FILES)) {
      const item = NAME_RE.test(n) ? readOne(n) : null;
      if (item) items.push(item); else unreadable.push(n);
    }
    items.sort((a, b) => (a.captured < b.captured ? 1 : a.captured > b.captured ? -1 : (a.file < b.file ? 1 : -1)));
    return { status: 'ok', items, unreadable, cut };
  }

  function writeAtomic(name, text, { replace }) {
    const file = path.join(dir, name);
    const tmp = path.join(dir, `.${name}.${process.pid}.tmp`);
    try { fs.unlinkSync(tmp); } catch { /* none */ }
    try {
      fs.writeFileSync(tmp, text, { mode: 0o600, flag: 'wx' });
      let exists = false;
      try { fs.lstatSync(file); exists = true; } catch { /* free */ }
      if (exists && !replace) throw new Error('name taken');
      fs.renameSync(tmp, file);
    } catch (e) {
      try { fs.unlinkSync(tmp); } catch { /* none */ }
      throw e;
    }
  }

  // Keeps a new item. Returns the item as written (with its file name).
  function add(item) {
    const clean = KEPT.validate(item);
    if (!clean) throw new Error('item refused');
    ensureDir();
    const text = KEPT.serialize(clean);
    if (Buffer.byteLength(text) > MAX_FILE_BYTES) throw new Error('item too large');
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const name = KEPT.fileName(clean, random);
      try { writeAtomic(name, text, { replace: false }); return { ...clean, file: name }; } catch (e) {
        if (String(e && e.message) !== 'name taken') throw e;
      }
    }
    throw new Error('no free name');
  }

  // Kelly corrected an item JARVIS just kept. Only a file that still reads and
  // validates is rewritten, so an unreadable file is never overwritten.
  function update(name, change) {
    if (typeof name !== 'string' || !NAME_RE.test(name)) throw new Error('item refused');
    ensureDir();
    const current = readOne(name);
    if (!current) throw new Error('item unreadable');
    const { file, ...rest } = current;
    const next = KEPT.validate({ ...rest, ...change });
    if (!next) throw new Error('item refused');
    writeAtomic(name, KEPT.serialize(next), { replace: true });
    return { ...next, file: name };
  }

  // Kelly deliberately deletes one item (confirmed first by talk-controller).
  // Only a file that still reads and validates is removed, so an unreadable,
  // linked or foreign file is never touched. Closing is not this: a closed
  // commitment stays in its file.
  function remove(name) {
    if (typeof name !== 'string' || !NAME_RE.test(name)) throw new Error('item refused');
    if (!dirUsable()) throw new Error('item unreadable');
    const current = readOne(name);
    if (!current) throw new Error('item unreadable');
    fs.unlinkSync(path.join(dir, name));
    return current;
  }

  return { dir, list, add, update, remove };
}

module.exports = { createKeptStore, defaultDir, MAX_FILE_BYTES, MAX_FILES, NAME_RE };
