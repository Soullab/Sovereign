// The Library of briefs (founder request 2026-12-07): a read-only, durable
// record of every brief JARVIS has drafted, with its status from the shared
// work list. Pins: owner-only custody; survives "Start over"; seeded once from
// the saved conversation with dates from the ids; the bound; conservative
// matching; the one read-only verb; and that how a brief is opened is unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(here, '..', 'src');
const SHAPE = require(path.join(src, 'talk', 'reply-shape.js'));
const { createTalkController } = require(path.join(src, 'talk', 'talk-controller.js'));
const { createConversationStore, FILE: CONVERSATION_FILE } = require(path.join(src, 'talk', 'conversation-store.js'));
const LS = require(path.join(src, 'talk', 'brief-library-store.js'));
const LIB = require(path.join(src, 'talk', 'brief-library.js'));
const { createSharedWork } = require(path.join(src, 'talk', 'shared-work.js'));
const IPC = require(path.join(src, 'talk', 'talk-ipc.js'));
const VIEW = require(path.join(src, 'library-renderer.js'));

const GOOD = { answer: 'One fix is waiting.', options: [], brief: null };
const BRIEF = {
  title: 'Why drafts do not save', objective: 'Find why drafts do not save.', scope: 'Writer\'s Studio draft saving only.',
  exclusions: ['No code changes'], done_when: 'The cause is named with evidence.', tier: SHAPE.P4_TIERS[2], worker: 'scout',
};
const brief = (title, extra = {}) => ({ ...BRIEF, title, objective: `Look into ${title}.`, ...extra });
const tmp = (name = 'jarvis-lib-') => fs.mkdtempSync(path.join(os.tmpdir(), name));
const tick = () => new Promise((r) => setImmediate(r));
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const idAt = (n, ms) => `b${n}-${ms.toString(36)}`;

function controller({ dir, work, reply, now } = {}) {
  const calls = { open: [] };
  const replies = Array.isArray(reply) ? [...reply] : null;
  const c = createTalkController({
    stt: { availability: () => ({ ready: true }) },
    thinker: { keyAvailability: () => ({ ready: true }), think: async () => ({ ok: true, reply: SHAPE.validateReply(replies ? replies.shift() : (reply || GOOD)) }) },
    speaker: { availability: async () => ({ ready: true }), synthesize: async () => ({ ok: false, reason: 'no voice in tests' }), play: () => new EventEmitter() },
    getStanding: async () => 'standing',
    openExternal: async (url) => { calls.open.push(url); },
    setTimeout: () => 0,
    store: dir ? createConversationStore(dir) : null,
    shared: work ? createSharedWork(work) : null,
    library: dir ? LIB.createBriefLibrary({ store: LS.createBriefLibraryStore(dir), ...(now ? { now } : {}) }) : null,
  });
  return { c, calls };
}
function writeNow(workDir, lines) {
  fs.mkdirSync(workDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(workDir, 'now.md'), `# JARVIS\n\n${lines.map((l) => `- ${l}`).join('\n')}\n`, { mode: 0o600 });
}

// ---------------------------------------------------------------- the store
test('library store: owner-only folder and file, atomic, refuses symlinks, has no way to clear', () => {
  const base = tmp();
  try {
    const dir = path.join(base, 'conversation');
    const st = LS.createBriefLibraryStore(dir);
    assert.equal(st.load(), null);
    assert.equal(st.save({ seeded: true, entries: [] }), true);
    assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
    assert.equal(fs.statSync(st.file).mode & 0o777, 0o600);
    assert.deepEqual(fs.readdirSync(dir), [LS.FILE], 'no temp file left behind');
    assert.equal(st.clear, undefined, 'the Library cannot be cleared through its store');
    // a symlink where the file should be is not followed for reading
    fs.rmSync(st.file);
    const target = path.join(base, 'elsewhere.json');
    fs.writeFileSync(target, JSON.stringify({ schema: LS.SCHEMA, entries: [{ id: 'b1-abc', brief: BRIEF }] }));
    fs.symlinkSync(target, st.file);
    assert.equal(st.load(), null);
    st.save({ seeded: true, entries: [] });
    assert.equal(fs.lstatSync(st.file).isSymbolicLink(), false, 'saving replaces the link, never writes through it');
    assert.match(fs.readFileSync(target, 'utf8'), /b1-abc/, 'the link target is untouched');
    // a file others can write to is not loaded; a symlinked folder is refused
    fs.chmodSync(st.file, 0o666);
    assert.equal(st.load(), null);
    const real = path.join(base, 'real'); fs.mkdirSync(real);
    fs.symlinkSync(real, path.join(base, 'linked'));
    assert.throws(() => LS.createBriefLibraryStore(path.join(base, 'linked')).save({ entries: [] }), /refused/);
    assert.deepEqual(fs.readdirSync(real), [], 'nothing was written through the linked folder');
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('library store: a failed save leaves no stray copy', () => {
  const base = tmp();
  try {
    const dir = path.join(base, 'c');
    const st = LS.createBriefLibraryStore(dir);
    st.save({ entries: [] });
    fs.chmodSync(dir, 0o500);   // the folder can no longer be written to
    try { assert.throws(() => st.save({ entries: [] })); } finally { fs.chmodSync(dir, 0o700); }
    assert.deepEqual(fs.readdirSync(dir), [LS.FILE]);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

// ------------------------------------------------- recorded, and survives Start over
test('a drafted brief is recorded with its date; opening it is recorded; the same brief is one entry', async () => {
  const base = tmp();
  try {
    const dir = path.join(base, 'conversation');
    const clock = [new Date('2026-12-07T09:00:00Z'), new Date('2026-12-07T09:30:00Z')];
    const { c } = controller({ dir, reply: { ...GOOD, brief: BRIEF }, now: () => clock.shift() || new Date('2026-12-08T00:00:00Z') });
    const a = await c.ask({ text: 'look at drafts' });
    await c.ask({ text: 'again' });   // the identical brief: one card, one library entry
    let lib = c.library();
    assert.equal(lib.entries.length, 1);
    assert.equal(lib.entries[0].id, a.brief_id);
    assert.equal(lib.entries[0].created_at, '2026-12-07T09:00:00.000Z');
    assert.equal(lib.entries[0].opened, false);
    await c.openBrief({ brief_id: a.brief_id });
    lib = c.library();
    assert.equal(lib.entries[0].opened, true);
    assert.equal(lib.entries[0].opened_at, '2026-12-07T09:30:00.000Z');
    assert.equal(fs.statSync(path.join(dir, LS.FILE)).mode & 0o777, 0o600);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('Start over clears the conversation exactly as before, and the Library keeps every brief', async () => {
  const base = tmp();
  try {
    const dir = path.join(base, 'conversation');
    const { c } = controller({ dir, reply: { ...GOOD, brief: BRIEF } });
    const a = await c.ask({ text: 'look at drafts' });
    assert.ok(fs.existsSync(path.join(dir, CONVERSATION_FILE)));
    c.forget();
    assert.equal(fs.existsSync(path.join(dir, CONVERSATION_FILE)), false, 'the conversation file is deleted');
    assert.deepEqual(c.conversation().turns, []);
    assert.equal((await c.openBrief({ brief_id: a.brief_id })).ok, false, 'the conversation no longer holds the brief');
    assert.equal(c.library().entries.length, 1, 'the Library still lists it');
    assert.equal(c.library().entries[0].title, BRIEF.title);
    // and after a restart
    const again = controller({ dir });
    assert.equal(again.c.library().entries.length, 1);
    assert.equal(again.c.library().entries[0].id, a.brief_id);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('briefs are no longer lost after the conversation keeps 20', async () => {
  const base = tmp();
  try {
    const dir = path.join(base, 'conversation');
    const replies = Array.from({ length: 23 }, (_, i) => ({ ...GOOD, brief: brief(`Brief number ${i}`) }));
    const { c } = controller({ dir, reply: replies });
    for (let i = 0; i < 23; i += 1) await c.ask({ text: `ask ${i}` });
    assert.equal(c.library().entries.length, 23);
    assert.equal(controller({ dir }).c.library().entries.length, 23);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

// ---------------------------------------------------------------- seeding
test('seeded once from the saved conversation, dated from each id; never again', () => {
  const base = tmp();
  try {
    const dir = path.join(base, 'conversation');
    const t1 = Date.UTC(2026, 10, 30, 12, 0, 0);
    const t2 = Date.UTC(2026, 11, 5, 8, 30, 0);
    const conv = createConversationStore(dir);
    conv.save({
      turns: [{ who: 'jarvis', reply: SHAPE.validateReply({ ...GOOD, brief: brief('Second brief here') }), brief_id: idAt(2, t2), opened: true }],
      history: [],
      briefs: [[idAt(1, t1), SHAPE.validateBrief(brief('First brief here'))], [idAt(2, t2), SHAPE.validateBrief(brief('Second brief here'))],
        ['not-an-id', SHAPE.validateBrief(brief('Bad id'))], [idAt(3, t2), { objective: 'no tier or done-when' }]],
    });
    const first = controller({ dir }).c.library();
    assert.deepEqual(first.entries.map((e) => [e.title, e.created_at, e.opened]), [
      ['Second brief here', new Date(t2).toISOString(), true],
      ['First brief here', new Date(t1).toISOString(), false],
    ], 'newest first; dates come from the ids; invalid ones are dropped');
    assert.equal(fs.statSync(path.join(dir, LS.FILE)).mode & 0o777, 0o600);
    // a later conversation brief is not pulled in by a second seeding
    conv.save({ turns: [], history: [], briefs: [[idAt(9, t2 + 1000), SHAPE.validateBrief(brief('Late arrival'))]] });
    assert.equal(controller({ dir }).c.library().entries.length, 2, 'seeding happens once');
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('a Library file that was edited cannot add anything but briefs of the ordinary shape', () => {
  const base = tmp();
  try {
    const dir = path.join(base, 'conversation');
    const st = LS.createBriefLibraryStore(dir);
    const good = { id: idAt(1, Date.UTC(2026, 11, 1)), brief: BRIEF, created_at: '2026-12-01T00:00:00.000Z', opened: false };
    st.save({ seeded: true, entries: [
      { ...good, brief: { ...BRIEF, url: 'https://evil.example', action: 'run' } },
      { id: 'b2-zzz', brief: { title: 'x' } },
      { ...good, id: 'not valid', brief: BRIEF },
      { ...good, id: idAt(3, Date.UTC(2026, 11, 2)), created_at: 'garbage' },
      { ...good },   // duplicate id: first wins
      null, 5, 'x',
    ] });
    const lib = LIB.createBriefLibrary({ store: st });
    const out = lib.list(null).entries;
    assert.equal(out.length, 2);
    assert.ok(out.every((e) => !('url' in e.brief) && !('action' in e.brief)));
    assert.equal(out.find((e) => e.id === idAt(3, Date.UTC(2026, 11, 2))).created_at, new Date(Date.UTC(2026, 11, 2)).toISOString(), 'a bad date is re-derived from the id');
    assert.equal(lib.size, 2);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('a damaged Library file never stops JARVIS from opening', () => {
  const base = tmp();
  try {
    const dir = path.join(base, 'conversation');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(dir, LS.FILE), '{ not json', { mode: 0o600 });
    const { c } = controller({ dir });
    assert.deepEqual(c.library().entries, []);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('seeding waits for a conversation file that could be read, or is truly not there', () => {
  const base = tmp();
  try {
    const dir = path.join(base, 'conversation');
    const t1 = Date.UTC(2026, 10, 30, 12, 0, 0);
    const conv = createConversationStore(dir);
    const goodSave = () => conv.save({ turns: [], history: [], briefs: [[idAt(1, t1), SHAPE.validateBrief(brief('Waiting to be seeded'))]] });
    goodSave();
    const good = fs.readFileSync(conv.file);
    const libFile = path.join(dir, LS.FILE);
    const seededFlag = () => JSON.parse(fs.readFileSync(libFile, 'utf8')).seeded;
    // damaged, group-writable, a symlink: each leaves the seeding pending
    const breakIt = {
      damaged: () => fs.writeFileSync(conv.file, '{ not json', { mode: 0o600 }),
      writable: () => { fs.writeFileSync(conv.file, good, { mode: 0o600 }); fs.chmodSync(conv.file, 0o666); },
      linked: () => { fs.writeFileSync(path.join(base, 'real.json'), good); fs.symlinkSync(path.join(base, 'real.json'), conv.file); },
      wrongSchema: () => fs.writeFileSync(conv.file, JSON.stringify({ schema: 'something-else' }), { mode: 0o600 }),
    };
    for (const [name, damage] of Object.entries(breakIt)) {
      fs.rmSync(libFile, { force: true }); fs.rmSync(conv.file, { force: true }); fs.rmSync(path.join(base, 'real.json'), { force: true });
      damage();
      const first = controller({ dir }).c;
      assert.deepEqual(first.library().entries, [], `${name}: nothing could be read, so nothing is seeded`);
      assert.equal(fs.existsSync(libFile) ? seededFlag() : false, false, `${name}: the seeding is still pending`);
      // the file is made readable again: a later start seeds it
      fs.rmSync(conv.file, { force: true }); fs.writeFileSync(conv.file, good, { mode: 0o600 });
      const later = controller({ dir }).c.library().entries;
      assert.deepEqual(later.map((e) => e.title), ['Waiting to be seeded'], `${name}: a later start retries and seeds`);
      assert.equal(seededFlag(), true);
    }
    // a file that truly is not there is a finished seeding (there was nothing to add)
    fs.rmSync(libFile, { force: true }); fs.rmSync(conv.file, { force: true });
    assert.deepEqual(controller({ dir }).c.library().entries, []);
    assert.equal(seededFlag(), true);
    goodSave();
    assert.deepEqual(controller({ dir }).c.library().entries, [], 'once done, it is not done again');
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('a Library file that cannot be loaded is moved aside, owner-only, before the next save; 3 newest copies kept', () => {
  const base = tmp();
  try {
    const dir = path.join(base, 'conversation');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = path.join(dir, LS.FILE);
    const asides = () => fs.readdirSync(dir).filter((n) => n.startsWith(`${LS.FILE}.unreadable-`)).sort();
    // a healthy file is simply replaced
    const st = LS.createBriefLibraryStore(dir);
    st.save({ seeded: true, entries: [] });
    st.save({ seeded: true, entries: [] });
    assert.deepEqual(asides(), []);
    // a damaged, group-writable file is kept, at 0600, and the save goes ahead
    fs.writeFileSync(file, 'damaged 1', { mode: 0o600 }); fs.chmodSync(file, 0o666);
    const lib = LIB.createBriefLibrary({ store: LS.createBriefLibraryStore(dir) });
    assert.equal(lib.size, 0);
    assert.equal(fs.readFileSync(file, 'utf8'), 'damaged 1', 'merely loading changes nothing');
    lib.record('b1-abc', BRIEF);
    assert.equal(asides().length, 1);
    const kept = path.join(dir, asides()[0]);
    assert.equal(fs.readFileSync(kept, 'utf8'), 'damaged 1');
    assert.equal(fs.statSync(kept).mode & 0o777, 0o600);
    assert.match(asides()[0], /^brief-library\.v1\.json\.unreadable-\d{4}-\d{2}-\d{2}T[\d-]+Z/);
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).entries.length, 1, 'the new file is the valid one');
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    // a symlink in its place is moved aside as a link; what it points at is untouched
    fs.rmSync(file); fs.writeFileSync(path.join(base, 'target.json'), 'target text');
    fs.symlinkSync(path.join(base, 'target.json'), file);
    LS.createBriefLibraryStore(dir).save({ seeded: true, entries: [] });
    assert.equal(fs.readFileSync(path.join(base, 'target.json'), 'utf8'), 'target text');
    assert.equal(asides().length, 2);
    // only the 3 newest are kept
    for (let i = 2; i <= 6; i += 1) {
      fs.writeFileSync(file, `damaged ${i}`, { mode: 0o600 });
      LS.createBriefLibraryStore(dir).save({ seeded: true, entries: [] });
    }
    const left = asides();
    assert.equal(left.length, 3);
    const texts = left.map((n) => { const p = path.join(dir, n); return fs.lstatSync(p).isSymbolicLink() ? 'link' : fs.readFileSync(p, 'utf8'); }).sort();
    assert.deepEqual(texts, ['damaged 4', 'damaged 5', 'damaged 6']);
    assert.ok(left.every((n) => (fs.lstatSync(path.join(dir, n)).mode & 0o077) === 0));
    // a failed move never lets the save overwrite the file
    fs.writeFileSync(file, 'damaged 7', { mode: 0o600 });
    fs.chmodSync(dir, 0o500);
    try { assert.throws(() => LS.createBriefLibraryStore(dir).save({ seeded: true, entries: [] })); } finally { fs.chmodSync(dir, 0o700); }
    assert.equal(fs.readFileSync(file, 'utf8'), 'damaged 7');
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('pruning never removes the copy just made, and goes by modification time, not by name, even if the clock went backwards', () => {
  const base = tmp();
  try {
    const dir = path.join(base, 'conversation');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const at = (y) => new Date(Date.UTC(y, 0, 1));
    // Three earlier copies whose NAMES look newest (the clock was ahead then) but whose files are older.
    for (const [name, year, text] of [['2035', 2001, 'e'], ['2034', 2002, 'f'], ['2033', 2003, 'g']]) {
      const p = path.join(dir, `${LS.FILE}.unreadable-${name}-01-01T00-00-00-000Z`);
      fs.writeFileSync(p, text, { mode: 0o600 }); fs.utimesSync(p, at(year), at(year));
    }
    const file = path.join(dir, LS.FILE);
    fs.writeFileSync(file, 'just made aside', { mode: 0o600 }); fs.utimesSync(file, at(2000), at(2000));   // the oldest of all
    const store = LS.createBriefLibraryStore(dir);
    store.save({ seeded: true, entries: [] });
    const left = fs.readdirSync(dir).filter((n) => n.startsWith(`${LS.FILE}.unreadable-`));
    const texts = left.map((n) => fs.readFileSync(path.join(dir, n), 'utf8')).sort();
    assert.equal(left.length, 3);
    assert.deepEqual(texts, ['f', 'g', 'just made aside'], 'the copy just made stays; of the others the two newest by mtime stay');
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('moving an unreadable Library file aside is recorded for this run and reported by library()', async () => {
  const base = tmp();
  try {
    const dir = path.join(base, 'conversation');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    assert.equal(LIB.createBriefLibrary({ store: LS.createBriefLibraryStore(dir) }).list(null).set_aside_at, null, 'nothing set aside, nothing said');
    fs.writeFileSync(path.join(dir, LS.FILE), 'damaged', { mode: 0o600 });
    const { c } = controller({ dir, reply: { ...GOOD, brief: BRIEF } });
    // starting seeds the Library, which is the first save, so the damaged file is moved aside then
    const at = c.library().set_aside_at;
    assert.ok(fs.readdirSync(dir).some((n) => n.startsWith(`${LS.FILE}.unreadable-`)));
    await c.ask({ text: 'draft' });
    assert.equal(c.library().set_aside_at, at, 'it stays reported for this run');
    assert.equal(typeof at, 'string');
    assert.ok(Number.isFinite(Date.parse(at)));
    assert.equal(c.library().entries.length, 1, 'a fresh Library started');
    assert.equal(controller({ dir }).c.library().set_aside_at, null, 'kept in memory for this run only');
    const store = LS.createBriefLibraryStore(dir);
    assert.equal(store.setAsideAt, null);
    assert.equal(LS.memoryBriefLibraryStore().setAsideAt, undefined);
    assert.equal(LIB.createBriefLibrary({ store: LS.memoryBriefLibraryStore() }).list(null).set_aside_at, null);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('the same brief drafted again straight after is one entry; a different one in between is not', () => {
  const lib = LIB.createBriefLibrary({ store: LS.memoryBriefLibraryStore() });
  assert.equal(lib.record('b1-abc', BRIEF), true);
  assert.equal(lib.record('b2-abc', BRIEF), false, 'identical to the newest: skipped');
  assert.equal(lib.size, 1);
  lib.record('b3-abc', brief('A different brief'));
  assert.equal(lib.record('b4-abc', BRIEF), true, 'the newest is now a different brief, so this one is a new draft');
  assert.equal(lib.size, 3);
});

// ---------------------------------------------------------------- the bound
test('the bound: only the oldest are dropped, and only past the limit', () => {
  assert.equal(LIB.MAX_ENTRIES, 1000);
  const lib = LIB.createBriefLibrary({ store: LS.memoryBriefLibraryStore(), max: 3 });
  for (let i = 1; i <= 5; i += 1) lib.record(idAt(i, Date.UTC(2026, 11, i)), brief(`Brief ${i}`));
  assert.deepEqual(lib.list(null).entries.map((e) => e.title), ['Brief 5', 'Brief 4', 'Brief 3']);
  const big = LIB.createBriefLibrary({ store: LS.memoryBriefLibraryStore() });
  for (let i = 1; i <= 1000; i += 1) big.record(`b${i}-abc`, { ...BRIEF, title: `T ${i}` });
  assert.equal(big.size, 1000, 'nothing is dropped at the limit');
  big.record('b1001-abc', { ...BRIEF, title: 'T 1001' });
  assert.equal(big.size, 1000);
  const titles = big.list(null).entries.map((e) => e.title);
  assert.equal(titles.includes('T 1'), false, 'the oldest went');
  assert.equal(titles.includes('T 1001'), true);
});

// ---------------------------------------------------------------- matching to the work list
function listFor(lines, briefs, opts = {}) {
  const base = tmp('jarvis-match-');
  try {
    const workDir = path.join(base, 'work');
    if (lines) writeNow(workDir, lines);
    const lib = LIB.createBriefLibrary({ store: LS.memoryBriefLibraryStore() });
    briefs.forEach((b, i) => lib.record(idAt(i + 1, Date.UTC(2026, 11, 1 + i)), b));
    const out = lib.list(createSharedWork(workDir).read());
    return opts.whole ? out : out.entries;
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
}

test('matching: a brief finds its item by title, ignoring case and punctuation, and shows the state word', () => {
  const [e] = listFor(['[running] WHY DRAFTS, do not save! — scout is looking (PR #2601)'], [BRIEF]);
  assert.equal(e.status.state, 'running');
  assert.equal(e.status.label, 'running');
  assert.match(e.status.line, /scout is looking \(PR #2601\)/, 'the PR number in the line is shown');
  assert.equal(e.status.result, null);
  const [r] = listFor(['[in review] Why drafts do not save'], [BRIEF]);
  assert.equal(r.status.state, 'in review');
  const [n] = listFor(['[needs you] Why drafts do not save: waiting on you'], [BRIEF]);
  assert.equal(n.status.state, 'needs you');
});

test('matching: a done item shows its result', () => {
  const [e] = listFor(['[done] Why drafts do not save — closed. result: the draft handler dropped the save; fixed in PR #2610'], [BRIEF]);
  assert.equal(e.status.state, 'done');
  assert.equal(e.status.result, 'the draft handler dropped the save; fixed in PR #2610');
  assert.equal(e.markdown, SHAPE.briefMarkdown(SHAPE.validateBrief(BRIEF)), 'the full brief text is the same text that would be sent');
});

test('matching: no confident match is "Not on the work list yet", never a guess', () => {
  const lines = ['[running] Something else entirely', '[done] Why drafts do not save a thing in the studio at all', '[ready] Drafts'];
  const [e] = listFor(lines, [BRIEF]);
  assert.equal(e.status.state, 'unlisted');
  assert.equal(e.status.label, 'Not on the work list yet');
  assert.equal(e.status.result, null);
  // a very short or generic title names nothing
  assert.equal(listFor(['[running] Fix'], [brief('Fix')])[0].status.state, 'unlisted');
  assert.equal(listFor(['[running] Work brief from JARVIS'], [{ ...BRIEF, title: '' }])[0].status.state, 'unlisted');
  // two items that fit equally well: nothing is chosen
  assert.equal(listFor(['[running] Why drafts do not save — part one', '[done] Why drafts do not save — part two'], [BRIEF])[0].status.state, 'unlisted');
  // an item that merely starts with the same words is a different item: only the whole title counts
  assert.equal(listFor(['[done] Why drafts do not save again later', '[running] Why drafts do not save — scout'], [BRIEF])[0].status.state, 'running');
  assert.equal(listFor(['[done] Why drafts do not save again later'], [BRIEF])[0].status.state, 'unlisted');
  assert.equal(listFor(['[running] Why drafts do not save · scout looking'], [BRIEF])[0].status.state, 'running');
});

test('matching: an item with no state is shown as on the list; the list is read, never written', () => {
  const base = tmp('jarvis-match-');
  try {
    const workDir = path.join(base, 'work');
    writeNow(workDir, ['Why drafts do not save — sketched']);
    const before = fs.readFileSync(path.join(workDir, 'now.md'));
    const lib = LIB.createBriefLibrary({ store: LS.memoryBriefLibraryStore() });
    lib.record('b1-abc', BRIEF);
    const e = lib.list(createSharedWork(workDir).read()).entries[0];
    assert.equal(e.status.state, 'listed');
    assert.equal(e.status.label, 'on the work list');
    assert.deepEqual(fs.readFileSync(path.join(workDir, 'now.md')), before, 'now.md is untouched');
    assert.deepEqual(fs.readdirSync(workDir), ['now.md']);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('matching: an unreadable work list is never shown as "not on the list"; a missing one is', () => {
  const lib = LIB.createBriefLibrary({ store: LS.memoryBriefLibraryStore() });
  lib.record('b1-abc', BRIEF);
  const unreadable = lib.list({ items: [], status: { now: 'unreadable', decisions: 'unreadable' } });
  assert.equal(unreadable.work_list, 'unreadable');
  assert.equal(unreadable.entries[0].status.state, 'unreadable');
  assert.equal(lib.list(null).entries[0].status.state, 'unreadable');
  const missing = lib.list({ items: [], status: { now: 'missing', decisions: 'missing' } });
  assert.equal(missing.entries[0].status.state, 'unlisted');
});

test('matching: the same title drafted twice is matched for the newest only; a long list is flagged', () => {
  const [newest, older] = listFor(['[running] Why drafts do not save — scout'], [{ ...BRIEF, objective: 'First wording.' }, { ...BRIEF, objective: 'Second wording.' }]);
  assert.equal(newest.brief.objective, 'Second wording.');
  assert.equal(newest.status.state, 'running');
  assert.equal(older.status.state, 'unlisted');
  const many = Array.from({ length: 45 }, (_, i) => `[done] Other piece of work number ${i}`);
  const out = listFor(many, [BRIEF], { whole: true });
  // Stage 1 (2026-12-08): the whole list is read, so 45 items are not "cut";
  // a really cut list is covered in stage1-trustworthy-awareness.test.mjs.
  assert.equal(out.list_may_be_cut, false, 'the whole list is read, so "not on the list" means not on it');
  assert.equal(listFor(['[done] Other piece of work'], [BRIEF], { whole: true }).list_may_be_cut, false);
});

// ---------------------------------------------------------------- the verb
test('the library verb: read-only, owner window only, newest first, and it opens nothing', async () => {
  assert.ok(IPC.VERBS.includes('library'));
  const base = tmp();
  try {
    const dir = path.join(base, 'conversation');
    const workDir = path.join(base, 'work');
    writeNow(workDir, ['[running] Why drafts do not save — scout']);
    const lib = LIB.createBriefLibrary({ store: LS.createBriefLibraryStore(dir) });
    lib.record(idAt(1, Date.UTC(2026, 10, 1)), brief('An older brief to read'));
    lib.record(idAt(2, Date.UTC(2026, 11, 1)), BRIEF);
    let handler = null;
    const opened = [];
    const webContents = {};
    const talk = IPC.registerTalk({
      ipcMain: { handle: (ch, fn) => { if (ch === 'jarvis:talk') handler = fn; } },
      shell: { openExternal: async (u) => { opened.push(u); } },
      systemPreferences: null,
      getWindow: () => ({ webContents, isDestroyed: () => false }),
      getStanding: async () => '',
      conversationDir: dir,
      sharedWorkDir: workDir,
    });
    try {
      assert.equal((await handler({ sender: {} }, { verb: 'library' })).ok, false, 'another window is refused');
      const r = await handler({ sender: webContents }, { verb: 'library', brief_id: 'x', url: 'https://evil.example', text: 'open it' });
      assert.equal(r.ok, true);
      assert.deepEqual(r.entries.map((e) => e.title), ['Why drafts do not save', 'An older brief to read']);
      assert.equal(r.entries[0].status.state, 'running');
      assert.equal(r.entries[0].markdown, SHAPE.briefMarkdown(SHAPE.validateBrief(BRIEF)));
      assert.deepEqual(Object.keys(r.entries[0]).sort(), ['brief', 'created_at', 'id', 'markdown', 'opened', 'opened_at', 'status', 'title']);
      assert.deepEqual(opened, [], 'nothing was opened, sent or started');
      // the verb carries no way to act: asking it for a brief by id still opens nothing
      assert.deepEqual(Object.keys(r).sort(), ['entries', 'list_may_be_cut', 'ok', 'saved', 'set_aside_at', 'work_list']);
    } finally { talk.shutdown(); }
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('the ratified allow-list names every verb, including library, and the preload gained no field', async () => {
  const { RATIFIED_INVOKE_CHANNELS } = await import(path.resolve(here, '..', '..', 'scripts', 'builder', '__tests__', 'desktop-preload-allowlist.mjs'));
  const talkChannel = RATIFIED_INVOKE_CHANNELS.find((c) => c.channel === 'jarvis:talk');
  for (const v of IPC.VERBS) assert.ok(talkChannel.purpose.includes(v), `allow-list purpose names "${v}"`);
  const preload = fs.readFileSync(path.join(src, 'preload.js'), 'utf8');
  const block = /talk: \(verb, payload = \{\}\) => \{[\s\S]*?\n {2}\},/.exec(preload)[0];
  assert.deepEqual([...block.matchAll(/req\.(\w+) =/g)].map((m) => m[1]).sort(), ['brief_id', 'decision_id', 'heard', 'item_id', 'listen_id', 'presentation', 'text', 'wav']);
});

// ------------------------------------------------- how a brief is opened is unchanged
test('openBrief: the URL and text are byte-identical, with or without the Library', async () => {
  const md = SHAPE.briefMarkdown(SHAPE.validateBrief(BRIEF));
  assert.equal(sha(md), 'ac9f99d7088a7ece6dc7bc2fc1d139a3d95a816586135ea06f6aae547a7ab03e', 'briefMarkdown is unchanged');
  const base = tmp();
  try {
    const plain = controller({ reply: { ...GOOD, brief: BRIEF } });
    const withLib = controller({ dir: path.join(base, 'c'), reply: { ...GOOD, brief: BRIEF } });
    const a = await plain.c.ask({ text: 'x' });
    const b = await withLib.c.ask({ text: 'x' });
    const ra = await plain.c.openBrief({ brief_id: a.brief_id });
    const rb = await withLib.c.openBrief({ brief_id: b.brief_id });
    assert.deepEqual(rb, ra);
    assert.equal(rb.markdown, md);
    assert.equal(plain.calls.open.length, 1);
    assert.equal(withLib.calls.open.length, 1);
    assert.equal(plain.calls.open[0], withLib.calls.open[0]);
    assert.equal(sha(withLib.calls.open[0]), '24a434cf96712de6112bdd2605c9ab38e17def4a22bc173df6a757d751913353', 'the URL is unchanged');
    assert.equal(withLib.c.briefUrl(SHAPE.validateBrief(BRIEF)), withLib.calls.open[0]);
    // reading the Library opens nothing more
    withLib.c.library(); withLib.c.library();
    assert.equal(withLib.calls.open.length, 1);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

// ---------------------------------------------------------------- the screen
test('screen: the date reads like "7 Dec 2026"; search, status and date filters work', () => {
  assert.equal(VIEW.formatDate(new Date(2026, 11, 7, 12).toISOString()), '7 Dec 2026');
  assert.equal(VIEW.formatDate(new Date(2026, 8, 3, 12).toISOString()), '3 Sep 2026', 'September is never "Sept"');
  assert.equal(VIEW.formatDate(null), 'Date not known');
  const now = Date.UTC(2026, 11, 7, 12);
  const day = 24 * 60 * 60 * 1000;
  const e = (id, title, objective, state, ago) => ({ id, title, brief: { objective, scope: 'Scope', exclusions: [], done_when: 'Done', worker: 'scout' }, created_at: ago == null ? null : new Date(now - ago * day).toISOString(), status: { state } });
  const list = [e('a', 'Fix the Writer drafts', 'Drafts do not save', 'running', 1), e('b', 'Astrology check', 'Chart wheel looks wrong', 'done', 10), e('c', 'Old idea', 'Something about drafts', 'unlisted', 40), e('d', 'Undated', 'No date', 'done', null)];
  const ids = (f) => VIEW.filterEntries(list, f, now).map((x) => x.id);
  assert.deepEqual(ids({}), ['a', 'b', 'c', 'd']);
  assert.deepEqual(ids({ query: 'DRAFTS' }), ['a', 'c'], 'searches the title and the brief, ignoring case');
  assert.deepEqual(ids({ query: 'drafts save' }), ['a'], 'every word must appear');
  assert.deepEqual(ids({ status: 'done' }), ['b', 'd']);
  assert.deepEqual(ids({ status: 'unlisted' }), ['c']);
  assert.deepEqual(ids({ range: '7' }), ['a']);
  assert.deepEqual(ids({ range: '30' }), ['a', 'b'], 'an undated brief is not claimed by a date filter');
  assert.deepEqual(ids({ query: 'drafts', status: 'running', range: '30' }), ['a']);
  const opts = VIEW.statusOptions(list).map((o) => o[0]);
  assert.deepEqual(opts.slice(0, 10), ['all', 'ready', 'needs you', 'running', 'in review', 'merged', 'live', 'accepted', 'done', 'unlisted']);
});

test('Start over says plainly that briefs stay in the Library, and its behaviour is the same', () => {
  const tr = fs.readFileSync(path.join(src, 'talk-renderer.js'), 'utf8');
  assert.ok(tr.includes("window.confirm('Start over? This clears the conversation on this Mac. Your briefs stay in Soullab\\'s Akashic; Start over doesn\\'t remove them.')"));
  assert.ok(tr.includes("Your briefs stay in Soullab's Akashic.</span>"));
  assert.ok(tr.includes("api.talk('forget')"), 'it still sends the same forget request');
  assert.doesNotThrow(() => new Function(tr), 'the renderer still parses');
});

test('screen: it is reachable from the navigation and has no way to open, send, resend, start or resolve', () => {
  const html = fs.readFileSync(path.join(src, 'founder-workspace.html'), 'utf8');
  assert.match(html, /<button data-view="library">[\s\S]*?Soullab's Akashic/);
  assert.match(html, /<script src="library-renderer\.js"><\/script>/);
  const ws = fs.readFileSync(path.join(src, 'founder-workspace-renderer.js'), 'utf8');
  assert.match(ws, /\['cockpit','today','work','library','graph','monitor','disk','system'\]/);
  const code = fs.readFileSync(path.join(src, 'library-renderer.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const verbs = [...code.matchAll(/api\.talk\(\s*'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(verbs, ['library'], 'the only request it makes is to read the Library');
  assert.doesNotMatch(code, /open-brief|resolve-item|record-decision|openExternal|claude:\/\/|Resolve|Open in Claude Code|fetch\(|XMLHttpRequest|WebSocket/);
  assert.doesNotMatch(code, /data-talk=/);
  assert.doesNotMatch(code, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|createContextualFragment|DOMParser/, 'nothing is ever parsed as HTML');
  const buttons = [...code.matchAll(/h\('button'[\s\S]{0,160}/g)].map((m) => m[0]);
  assert.equal(buttons.length, 1);
  assert.ok(buttons.every((b) => /'data-lib-entry':/.test(b)), 'the only buttons choose a brief to read');
  assert.doesNotMatch(code, /<button/, 'no button is written as text');
});

test('screen: it lists newest first, filters, shows a brief with its status and result, and says "No briefs yet."', async (t) => {
  let JSDOM;
  try { ({ JSDOM } = require('jsdom')); } catch { t.skip('jsdom is not installed here'); return; }
  const mk = (id, title, created_at, status) => ({ id, title, created_at, opened: false, opened_at: null, status, brief: { objective: `About ${title}`, scope: 's', exclusions: [], done_when: 'd', worker: '' }, markdown: `# ${title}\n\n**Objective:** About ${title}` });
  const reply = {
    ok: true, work_list: 'ok', list_may_be_cut: false, saved: true,
    entries: [
      mk('b2-x', 'Newer brief', '2026-12-05T10:00:00.000Z', { state: 'done', label: 'done', result: 'it is fixed (PR #9)', line: 'x' }),
      mk('b1-x', 'Older brief', '2026-11-01T10:00:00.000Z', { state: 'unlisted', label: 'Not on the work list yet', result: null, line: null }),
    ],
  };
  const make = async (r) => {
    const dom = new JSDOM('<!doctype html><div id="libraryPanel"></div>', { runScripts: 'outside-only', pretendToBeVisual: true });
    const calls = [];
    dom.window.jarvis = { talk: async (verb) => { calls.push(verb); return r; }, onTalkState: () => {} };
    dom.window.eval(fs.readFileSync(path.join(src, 'library-renderer.js'), 'utf8'));
    dom.window.JarvisLibrary.mount();
    for (let i = 0; i < 6; i += 1) await tick();
    return { dom, calls, doc: dom.window.document };
  };
  const { dom, calls, doc } = await make(reply);
  assert.deepEqual(calls, ['library']);
  assert.deepEqual([...doc.querySelectorAll('.libTitle')].map((n) => n.textContent), ['Newer brief', 'Older brief']);
  assert.deepEqual([...doc.querySelectorAll('.libDate')].map((n) => n.textContent.length > 0), [true, true]);
  assert.match(doc.querySelector('.libItem').textContent, /Done/);
  assert.match(doc.querySelector('.libKept').textContent, /^Kept only on this Mac\. Start over doesn't remove briefs, and there's no delete button yet\.$/);
  assert.doesNotMatch(doc.getElementById('libResults').textContent, /kept aside/, 'no notice when nothing was set aside');
  doc.querySelector('.libItem').click();
  const detail = doc.querySelector('.libDetail');
  assert.ok(detail.textContent.includes('it is fixed (PR #9)'), 'the result is shown');
  assert.ok(detail.querySelector('.libBrief').textContent.includes('**Objective:** About Newer brief'), 'the full brief is shown');
  assert.equal(doc.querySelectorAll('button').length, 2, 'only the two briefs are buttons');
  const search = doc.getElementById('libSearch');
  search.value = 'older'; search.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  assert.deepEqual([...doc.querySelectorAll('.libTitle')].map((n) => n.textContent), ['Older brief']);
  assert.match(doc.getElementById('libResults').textContent, /Not on the work list yet/);
  const st = doc.getElementById('libStatus'); st.value = 'done'; st.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  assert.match(doc.getElementById('libResults').textContent, /No briefs match/);
  dom.window.close();
  // Markup in a title or a brief is only ever text.
  const evil = '<img src=x onerror="window.__pwned=1"><b>bold</b>';
  const hostile = await make({ ...reply, entries: [mk('b3-x', evil, '2026-12-06T10:00:00.000Z', { state: 'done', label: 'done', result: evil, line: evil })] });
  hostile.doc.querySelector('.libItem').click();
  assert.equal(hostile.doc.querySelectorAll('img, b').length, 0, 'no element was made from markup');
  assert.equal(hostile.doc.querySelector('.libTitle').textContent, evil, 'the title shows as the text it is');
  assert.ok(hostile.doc.querySelector('.libDetail h2').textContent === evil);
  assert.ok(hostile.doc.querySelector('.libDetail').textContent.includes(evil));
  assert.equal(hostile.dom.window.__pwned, undefined);
  hostile.dom.window.close();
  const aside = await make({ ...reply, set_aside_at: '2026-12-07T10:00:00.000Z' });
  assert.match(aside.doc.getElementById('libResults').textContent, /An earlier file for Soullab's Akashic couldn't be read, so it was kept aside on this Mac and a fresh one started\./);
  aside.dom.window.close();
  const empty = await make({ ...reply, entries: [] });
  assert.match(empty.doc.getElementById('libResults').textContent, /No briefs yet\./);
  empty.dom.window.close();
});
