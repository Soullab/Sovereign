'use strict';
// Where Kelly was (R2, DESIGN_AND_ROADMAP §2.3): one file, place.v1.json, in the
// shared-work folder (~/.jarvis/work) that Desktop and JARVIS in Claude Code
// already both read. founder-focus.v1.json is left as it is: read-only legacy.
//
// Custody is R1's (kept-store.js), for one file:
//   - the folder is used only if it is a real folder (a symlink is refused);
//   - the file is 0600, written to an exclusively created temp file and renamed;
//   - a file that is a symlink, owned by someone else, writable by others, too
//     big, or that does not validate is UNREADABLE, and is never overwritten,
//     moved or deleted. Holding a new place then fails and says so.
//   - a place is removed only by Kelly's deliberate, confirmed "delete my
//     place". There is no clear. "Start over" does not reach this file.
//
// This store sends nothing anywhere. A related held place may be added to a
// turn's standing for Claude by talk-controller.js (recall.js).

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const PLACE = require('./place.js');

const MAX_FILE_BYTES = 512 * 1024;
const FILE_NAME = 'place.v1.json';

function defaultDir() {
  return path.join(os.homedir(), '.jarvis', 'work');
}

function createPlaceStore(dir = defaultDir()) {
  const file = path.join(dir, FILE_NAME);

  function ensureDir() {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const st = fs.lstatSync(dir);
    if (st.isSymbolicLink() || !st.isDirectory()) throw new Error('place folder refused');
  }

  // { status: 'ok' | 'missing' | 'unreadable', doc }
  function read() {
    let st;
    try { st = fs.lstatSync(file); } catch { return { status: 'missing', doc: PLACE.empty() }; }
    try {
      const dst = fs.lstatSync(dir);
      if (dst.isSymbolicLink() || !dst.isDirectory()) return { status: 'unreadable', doc: null };
      if (st.isSymbolicLink() || !st.isFile() || st.size > MAX_FILE_BYTES) return { status: 'unreadable', doc: null };
      if (typeof process.getuid === 'function' && st.uid !== process.getuid()) return { status: 'unreadable', doc: null };
      if ((st.mode & 0o022) !== 0) return { status: 'unreadable', doc: null };
      const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
      let raw;
      try {
        const fst = fs.fstatSync(fd);
        if (!fst.isFile() || fst.ino !== st.ino) return { status: 'unreadable', doc: null };
        raw = fs.readFileSync(fd, 'utf8');
      } finally { fs.closeSync(fd); }
      const doc = PLACE.validate(JSON.parse(raw));
      return doc ? { status: 'ok', doc } : { status: 'unreadable', doc: null };
    } catch {
      return { status: 'unreadable', doc: null };
    }
  }

  // Writes the whole document. Refuses when the file there now cannot be read,
  // so an unreadable place is never replaced.
  function write(doc) {
    const clean = PLACE.validate(doc);
    if (!clean) throw new Error('place refused');
    const now = read();
    if (now.status === 'unreadable') throw new Error('place unreadable');
    ensureDir();
    const text = `${JSON.stringify(clean, null, 2)}\n`;
    if (Buffer.byteLength(text) > MAX_FILE_BYTES) throw new Error('place too large');
    const tmp = path.join(dir, `.${FILE_NAME}.${process.pid}.tmp`);
    try { fs.unlinkSync(tmp); } catch { /* none */ }
    try {
      fs.writeFileSync(tmp, text, { mode: 0o600, flag: 'wx' });
      fs.renameSync(tmp, file);
    } catch (e) {
      try { fs.unlinkSync(tmp); } catch { /* none */ }
      throw e;
    }
    return clean;
  }

  return { dir, file, read, write };
}

module.exports = { createPlaceStore, defaultDir, FILE_NAME, MAX_FILE_BYTES };
