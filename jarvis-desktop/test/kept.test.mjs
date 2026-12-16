// R1: one capture for thoughts and held commitments, plus read-back (founder
// rulings 2026-12-10: "Yes, both"; "Yes, proceed with R1 as designed").
// Pins: Kelly's words kept whole; the item survives closing JARVIS and "Start
// over"; custody (owner-only, atomic, symlinks refused, unreadable files never
// rewritten); kind proposed and correctable in one sentence; commitments held
// untouched; and the four hard invariants of DESIGN_AND_ROADMAP §2.2.
import test from 'node:test';
import assert from 'node:assert/strict';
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
const { createConversationStore } = require(path.join(src, 'talk', 'conversation-store.js'));
const { createSharedWork } = require(path.join(src, 'talk', 'shared-work.js'));
const KEPT = require(path.join(src, 'talk', 'kept.js'));
const KS = require(path.join(src, 'talk', 'kept-store.js'));
const IPC = require(path.join(src, 'talk', 'talk-ipc.js'));

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-kept-'));
const mode = (p) => fs.statSync(p).mode & 0o777;
const NOW = new Date('2026-12-10T21:00:00.000Z');

function controller({ base, keptDir, conversation = true, work = true } = {}) {
  const calls = { think: [], open: [], timers: 0, decisions: 0 };
  const shared = work ? createSharedWork(path.join(base, 'work')) : null;
  if (shared) {
    const orig = shared.appendDecision;
    shared.appendDecision = (...a) => { calls.decisions += 1; return orig(...a); };
  }
  const c = createTalkController({
    stt: { availability: () => ({ ready: true }) },
    thinker: { keyAvailability: () => ({ ready: true }), think: async (args) => { calls.think.push(JSON.stringify(args)); return { ok: true, reply: SHAPE.validateReply({ answer: 'Model answer.', options: [], brief: null }) }; } },
    speaker: { availability: async () => ({ ready: true }), synthesize: async () => ({ ok: false, reason: 'no voice in tests' }), play: () => new EventEmitter() },
    getStanding: async () => 'standing',
    openExternal: async (url) => { calls.open.push(url); },
    setTimeout: () => { calls.timers += 1; return 0; },
    store: conversation ? createConversationStore(path.join(base, 'conversation')) : null,
    shared,
    kept: keptDir === null ? null : KS.createKeptStore(keptDir || path.join(base, 'kept')),
    now: () => NOW,
  });
  return { c, calls, dir: keptDir || path.join(base, 'kept') };
}
const files = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => n.endsWith('.md')).sort() : []);
const snapshot = (dir) => (fs.existsSync(dir) ? Object.fromEntries(fs.readdirSync(dir).sort().map((n) => [n, fs.readFileSync(path.join(dir, n), 'utf8')])) : {});

// ---------------------------------------------------------------- hearing it
test('capture phrases are heard, with or without "George", and questions are not', () => {
  assert.deepEqual(KEPT.parseCapture("George, I have something I don't want to forget: call the dentist."), { words: 'call the dentist.', kind: null });
  assert.deepEqual(KEPT.parseCapture('Capture this. The scroll should feel like water.'), { words: 'The scroll should feel like water.', kind: null });
  assert.deepEqual(KEPT.parseCapture('Hey George, remember that the lease renews in March'), { words: 'the lease renews in March', kind: null });
  assert.deepEqual(KEPT.parseCapture('George, remember this.'), { words: '', kind: null });
  assert.equal(KEPT.parseCapture('Remind me to pay the water bill').kind, 'commitment');
  // Kelly's own phrase (2026-12-10): "for me" is never part of the thing kept.
  assert.deepEqual(KEPT.parseCapture('Keep this for me.'), { words: '', kind: null });
  assert.deepEqual(KEPT.parseCapture('George, keep this for me: call the accountant Friday'), { words: 'call the accountant Friday', kind: null });
  assert.deepEqual(KEPT.parseCapture('Please keep that for me'), { words: '', kind: null });
  assert.deepEqual(KEPT.parseCapture('Remember this for me: buy stamps'), { words: 'buy stamps', kind: null });
  assert.deepEqual(KEPT.parseCapture('Keep this in mind: the board meets in January'), { words: 'the board meets in January', kind: null });
  assert.equal(KEPT.parseCapture('Keep this for meetings with Morgan'), null);
  // Families of phrasing (Kelly, 2026-12-10: "Natural language must be the interface").
  assert.deepEqual(KEPT.parseCapture("Remember what I'm about to tell you."), { words: '', kind: null });
  assert.deepEqual(KEPT.parseCapture("Don't let me forget to call Sam"), { words: 'call Sam', kind: 'commitment' });
  assert.deepEqual(KEPT.parseCapture("Don't let me forget this: the vet on Tuesday"), { words: 'the vet on Tuesday', kind: null });
  assert.deepEqual(KEPT.parseCapture('I need you to keep this for me: the code is in the drawer'), { words: 'the code is in the drawer', kind: null });
  assert.deepEqual(KEPT.parseCapture('Hold onto this for me'), { words: '', kind: null });
  assert.deepEqual(KEPT.parseCapture('Make a note of this: Dune at dusk'), { words: 'Dune at dusk', kind: null });
  // Ordinary conversation is never a capture.
  assert.equal(KEPT.parseCapture('Keep that going'), null);
  assert.equal(KEPT.parseCapture('Keep this simple for the team'), null);
  assert.equal(KEPT.parseCapture('Remember something?'), null);
  assert.equal(KEPT.parseCapture('Do you remember what we decided about pricing?'), null);
  assert.equal(KEPT.parseCapture('Remember that meeting with Morgan?'), null);
  assert.equal(KEPT.parseCapture('What does today need from me?'), null);
});

test('asking for what is kept is recognised by intent, and near-misses stay conversation', () => {
  // Kelly's five (2026-12-10), then natural variations.
  const asks = [
    'What did I ask you to remember?', 'What were you asked to remember?', 'What have I asked you to keep?',
    'What have I told you not to forget?', "Remind me what I've asked you to remember.",
    'Hey George, can you remind me what I asked you to hold on to?', 'Can you tell me what I wanted you to remember?',
    'So what was it I asked you to keep?', 'Have I asked you to remember anything?', 'What have you been asked to remember?',
    "Tell me everything I've asked you to remember", 'What are you holding for me right now?', 'What have you kept so far?',
    'Remind me of everything I told you not to forget', 'Remind me about what I asked you to keep',
    'What did I get you to remember?', 'what are you remembering for me', 'Show me my commitments',
  ];
  for (const t of asks) {
    assert.ok(KEPT.parseReadBack(t), `should read back: ${t}`);
    assert.equal(KEPT.parseCapture(t), null, `a read-back question is never kept: ${t}`);
  }
  assert.deepEqual(KEPT.parseReadBack('Which thoughts did I ask you to save?'), { only: 'thought' });
  const conversation = [
    'Do you remember what we decided about pricing?', 'What do you remember about the Q3 plan?',
    'What should I keep in mind for the board meeting?', 'What did I ask you yesterday?', 'What are you working on?',
    'What are you keeping an eye on?', 'What have you kept from the old design?', 'What are my thoughts on pricing?',
    'Tell me what to remember for the trip', 'What does the team want me to remember?',
    'Which commitments did I make to the board?', 'What is your name?',
  ];
  for (const t of conversation) assert.equal(KEPT.parseReadBack(t), null, `not a read-back: ${t}`);
  // A request to be reminded later is still a capture, not a read-back.
  assert.equal(KEPT.parseReadBack('Remind me to tell you what I want you to remember'), null);
  assert.equal(KEPT.parseCapture('Remind me to tell you what I want you to remember').kind, 'commitment');
  // Questions never capture.
  assert.equal(KEPT.parseCapture('Can you keep this for me?'), null);
  assert.equal(KEPT.parseCapture('Remember that meeting?'), null);
});

test('read-back and correction phrases', () => {
  assert.deepEqual(KEPT.parseReadBack('George, what have I asked you to remember?'), { only: null });
  assert.deepEqual(KEPT.parseReadBack('What commitments have I asked you to keep?'), { only: 'commitment' });
  assert.deepEqual(KEPT.parseReadBack('read me back my thoughts'), { only: 'thought' });
  assert.deepEqual(KEPT.parseReadBack('What did I ask you to keep?'), { only: null });
  assert.deepEqual(KEPT.parseReadBack('What did I ask you to remember?'), { only: null });
  assert.deepEqual(KEPT.parseReadBack('What are you keeping for me?'), { only: null });
  assert.deepEqual(KEPT.parseReadBack('What did I tell you to remember?'), { only: null });
  assert.equal(KEPT.parseReadBack('What have we decided?'), null);
  assert.equal(KEPT.parseCorrection("That's a commitment."), 'commitment');
  assert.equal(KEPT.parseCorrection('No, make it a thought'), 'thought');
  assert.equal(KEPT.parseCorrection('That is a great idea'), null);
});

test('kind is proposed; owed_to and by_when come only from his own words, as written', () => {
  const c = KEPT.buildItem({ words: 'Call Morgan back by Friday about the grant', now: NOW });
  assert.equal(c.kind, 'commitment');
  assert.equal(c.kind_proposed_by, 'jarvis');
  assert.equal(c.status, 'open');   // Commitments stage: new commitments are open (R1's "held" still reads as open)
  assert.equal(c.owed_to, 'Morgan');
  assert.equal(c.by_when, 'by Friday');
  const t = KEPT.buildItem({ words: 'What if MAIA met the unfamiliar the way a cell meets a signal', now: NOW });
  assert.equal(t.kind, 'thought');
  assert.equal(t.horizon, 'future');
  assert.equal(t.library_category, 'research');
  assert.equal(t.proposed_by, 'jarvis');
  const n = KEPT.buildItem({ words: 'I need to renew the passport', now: NOW });
  assert.equal(n.kind, 'commitment');
  assert.equal(n.owed_to, null);
  assert.equal(n.by_when, null);
  // Something he did not say can never be on file.
  assert.equal(KEPT.validate({ ...n, owed_to: 'Morgan' }), null);
  assert.equal(KEPT.validate({ ...n, by_when: 'by Friday' }), null);
});

test('his words survive the file whole: newlines, quotes, a "---" line, unicode', () => {
  const words = 'First line\n---\nschema: "fake"\n  "quoted" — café ✨\n\nlast';
  const item = KEPT.buildItem({ words, now: NOW });
  const back = KEPT.parse(KEPT.serialize(item));
  assert.equal(back.words, words);
  assert.deepEqual(back, item);
});

// ---------------------------------------------------------------- custody
test('store: owner-only folder and files, symlinked folder refused; deleting removes only a readable item', () => {
  const base = tmp();
  try {
    const dir = path.join(base, 'kept');
    const st = KS.createKeptStore(dir);
    assert.equal(st.list().status, 'missing');
    const a = st.add(KEPT.buildItem({ words: 'one', now: NOW }));
    assert.equal(mode(dir), 0o700);
    assert.equal(mode(path.join(dir, a.file)), 0o600);
    assert.match(a.file, KS.NAME_RE);
    assert.deepEqual(Object.keys(st).sort(), ['add', 'dir', 'list', 'remove', 'update']);
    // Deliberate deletion (combined candidate): only a named, readable item; never a link or a foreign name.
    assert.throws(() => st.remove('../outside.md'), /refused/);
    const b = st.add(KEPT.buildItem({ words: 'two', now: NOW }));
    fs.writeFileSync(path.join(base, 'elsewhere.md'), 'x');
    fs.unlinkSync(path.join(dir, b.file));
    fs.symlinkSync(path.join(base, 'elsewhere.md'), path.join(dir, b.file));
    assert.throws(() => st.remove(b.file), /unreadable/);
    assert.equal(fs.existsSync(path.join(base, 'elsewhere.md')), true);
    fs.unlinkSync(path.join(dir, b.file));
    st.remove(a.file);
    assert.equal(fs.existsSync(path.join(dir, a.file)), false);
    fs.mkdirSync(path.join(base, 'real'));
    fs.symlinkSync(path.join(base, 'real'), path.join(base, 'linked'));
    assert.throws(() => KS.createKeptStore(path.join(base, 'linked')).add(KEPT.buildItem({ words: 'x', now: NOW })), /refused/);
    assert.equal(KS.createKeptStore(path.join(base, 'linked')).list().status, 'unreadable');
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('store: a file it cannot use is reported, never read through, never rewritten', () => {
  const base = tmp();
  try {
    const dir = path.join(base, 'kept');
    const st = KS.createKeptStore(dir);
    const good = st.add(KEPT.buildItem({ words: 'keep me', now: NOW }));
    // damaged
    const damaged = '2026-12-09T10-00-00-abcd-damaged.md';
    fs.writeFileSync(path.join(dir, damaged), '---\nnot valid\n', { mode: 0o600 });
    // writable by others
    const loose = '2026-12-09T10-00-01-abcd-loose.md';
    fs.writeFileSync(path.join(dir, loose), KEPT.serialize(KEPT.buildItem({ words: 'loose', now: NOW })));
    fs.chmodSync(path.join(dir, loose), 0o666);
    // a symlink to something outside
    const secret = path.join(base, 'secret.md');
    fs.writeFileSync(secret, KEPT.serialize(KEPT.buildItem({ words: 'outside', now: NOW })), { mode: 0o600 });
    const linked = '2026-12-09T10-00-02-abcd-linked.md';
    fs.symlinkSync(secret, path.join(dir, linked));
    // canon proposed by JARVIS (invariant 3) is not a valid item
    const canon = KEPT.serialize(KEPT.buildItem({ words: 'a principle', now: NOW })).replace('"research"', '"canon"');
    const canonName = '2026-12-09T10-00-03-abcd-canon.md';
    fs.writeFileSync(path.join(dir, canonName), canon, { mode: 0o600 });

    const before = snapshot(dir);
    const l = st.list();
    assert.deepEqual(l.items.map((i) => i.words), ['keep me']);
    assert.deepEqual(l.unreadable.sort(), [canonName, damaged, linked, loose].sort());
    st.add(KEPT.buildItem({ words: 'another', now: NOW }));
    assert.throws(() => st.update(damaged, { kind: 'commitment' }), /unreadable/);
    const after = snapshot(dir);
    for (const n of Object.keys(before)) assert.equal(after[n], before[n], `${n} unchanged`);
    assert.equal(fs.readFileSync(secret, 'utf8').includes('outside'), true);
    assert.equal(good.file in after, true);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('store: two items in the same second never replace each other', () => {
  const base = tmp();
  try {
    let n = 0;
    const st = KS.createKeptStore(path.join(base, 'kept'), { random: () => (n++ < 8 ? 0 : Math.random()) });
    st.add(KEPT.buildItem({ words: 'same', now: NOW }));
    st.add(KEPT.buildItem({ words: 'same', now: NOW }));
    assert.equal(files(path.join(base, 'kept')).length, 2);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

// ---------------------------------------------------------------- the conversation
test('capture by voice: kept on disk at once, echoed in one line, and survives closing JARVIS and Start over', async () => {
  const base = tmp();
  try {
    const { c, dir } = controller({ base });
    const r = await c.ask({ text: "George, I have something I don't want to forget: the Dune mood should come back at dusk.", heard: true });
    assert.equal(r.ok, true);
    assert.equal(r.kept, true);
    assert.match(r.reply.answer, /^Kept as a thought: "the Dune mood should come back at dusk\."/);
    const [f] = files(dir);
    const item = KEPT.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    assert.equal(item.words, 'the Dune mood should come back at dusk.');
    assert.equal(item.heard, true);
    c.forget();   // Start over
    c.shutdown();
    // A new start of the app, as after closing it.
    const again = controller({ base }).c;
    const rb = await again.ask({ text: 'What have I asked you to remember?' });
    assert.match(rb.reply.answer, /You've asked me to keep 1 thing: 1 thought\./);
    assert.match(rb.reply.answer, /the Dune mood should come back at dusk\./);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('"remember this" then the thing on the next turn; "never mind" keeps nothing', async () => {
  const base = tmp();
  try {
    const { c, dir } = controller({ base });
    const p = await c.ask({ text: 'George, remember this.' });
    assert.match(p.reply.answer, /What would you like me to keep\?/);
    await c.ask({ text: 'Pick up the dry cleaning by tomorrow', heard: true });
    assert.equal(files(dir).length, 1);
    await c.ask({ text: 'Capture this' });
    const n = await c.ask({ text: 'not now' });
    assert.equal(n.reply.answer, 'Okay, nothing kept.');
    assert.equal(files(dir).length, 1);
    // "Never mind" is also Stop: it stops, and the waiting capture is dropped.
    await c.ask({ text: 'Remember this' });
    assert.equal((await c.ask({ text: 'never mind' })).stopped, true);
    assert.equal((await c.ask({ text: 'how is the weather' })).kept, undefined);
    assert.equal(files(dir).length, 1);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('Kelly corrects the kind in one sentence, right after; later it is just conversation', async () => {
  const base = tmp();
  try {
    const { c, dir, calls } = controller({ base });
    const r = await c.ask({ text: 'Remember this: call Morgan by Friday' });
    assert.match(r.reply.answer, /^Kept as a commitment: "call Morgan by Friday" \(by Friday\)/);
    const fix = await c.ask({ text: "No, that's a thought." });
    assert.equal(fix.reply.answer, "Changed: that's now kept as a thought.");
    const [f] = files(dir);
    const item = KEPT.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    assert.equal(item.kind, 'thought');
    assert.equal(item.kind_proposed_by, 'kelly');
    assert.equal(item.words, 'call Morgan by Friday');
    assert.equal(calls.think.length, 0);
    const again = await c.ask({ text: 'Capture this: I owe Sarah the photos' });
    assert.match(again.reply.answer, /^Kept as a commitment/);
    assert.equal((await c.ask({ text: "That's a commitment." })).reply.answer, "Yes, it's kept as a commitment.");
    await c.ask({ text: "That's a commitment." });   // no capture just before: goes to the model
    assert.equal(calls.think.length, 1);
    assert.equal(KEPT.parse(fs.readFileSync(path.join(dir, f), 'utf8')).kind, 'thought');
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('read-back: newest first, filtered by kind, bounded, honest about unreadable files', async () => {
  const base = tmp();
  try {
    const dir = path.join(base, 'kept');
    const st = KS.createKeptStore(dir);
    for (let i = 0; i < 15; i += 1) st.add(KEPT.buildItem({ words: `thought number ${i}`, now: new Date(NOW.getTime() + i * 1000) }));
    st.add(KEPT.buildItem({ words: 'I need to pay the studio rent', now: new Date(NOW.getTime() + 99000) }));
    fs.writeFileSync(path.join(dir, '2026-12-01T00-00-00-zzzz-bad.md'), 'nope', { mode: 0o600 });
    const { c } = controller({ base });
    const all = (await c.ask({ text: 'What have I asked you to remember?' })).reply.answer;
    assert.match(all, /keep 16 things: 1 commitment and 15 thoughts\./);
    assert.match(all, /Newest first\. Commitment, \w+ \d+: I need to pay the studio rent\. Thought, \w+ \d+: thought number 14\./);
    assert.match(all, /And 4 older ones, all still kept\./);
    assert.match(all, /1 kept file couldn't be read; it is untouched/);
    const only = (await c.ask({ text: 'What commitments have I asked you to keep?' })).reply.answer;
    assert.match(only, /^You've asked me to keep 1 commitment\. Newest first\. \w+ \d+: I need to pay the studio rent\. 1 kept file couldn't be read/);
    const none = controller({ base: tmp() }).c;
    assert.match((await none.ask({ text: 'what have I asked you to remember' })).reply.answer, /^You haven't asked me to keep anything yet\./);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('when it cannot be kept, George says so plainly and never claims it was', async () => {
  const base = tmp();
  try {
    fs.writeFileSync(path.join(base, 'kept'), 'a file where the folder should be');
    const { c } = controller({ base });
    const r = await c.ask({ text: 'Remember this: the grant is due on the 15th' });
    assert.match(r.reply.answer, /isn't saved/);
    assert.doesNotMatch(r.reply.answer, /^Kept/);
    const none = controller({ base, keptDir: null }).c;
    assert.match((await none.ask({ text: 'Capture this: anything' })).reply.answer, /isn't saved/);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('Presentation mode: a capture is kept but not repeated; read-back is withheld', async () => {
  const base = tmp();
  try {
    const { c, dir } = controller({ base });
    const r = await c.ask({ text: 'Remember this: talk to the accountant about the loan', presentation: true });
    assert.equal(r.reply.answer, 'Kept.');
    assert.equal(files(dir).length, 1);
    const rb = await c.ask({ text: 'What have I asked you to remember?', presentation: true });
    assert.doesNotMatch(rb.reply.answer, /accountant/);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

// ---------------------------------------------------------------- the four invariants (§2.2)
test('invariant 1: keeping and reading back never write now.md, decisions.md or anything outside the kept folder', async () => {
  const base = tmp();
  try {
    const work = path.join(base, 'work');
    fs.mkdirSync(work, { mode: 0o700 });
    fs.writeFileSync(path.join(work, 'now.md'), '# JARVIS\n\n- One item\n', { mode: 0o600 });
    fs.writeFileSync(path.join(work, 'decisions.md'), '# Decisions\n', { mode: 0o600 });
    const before = snapshot(work);
    const { c, calls } = controller({ base });
    await c.ask({ text: 'Remember this: we decided the cockpit stays warm and dark' });
    await c.ask({ text: "That's a commitment." });
    await c.ask({ text: 'Capture this: I will email the board by Monday' });
    await c.ask({ text: 'What have I asked you to remember?' });
    assert.deepEqual(snapshot(work), before);
    assert.equal(calls.decisions, 0);
    assert.deepEqual(fs.readdirSync(base).sort(), ['conversation', 'kept', 'work']);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('invariant 2: nothing kept opens, dispatches or schedules anything; commitments stay open until Kelly closes them', async () => {
  const base = tmp();
  try {
    const { c, calls, dir } = controller({ base });
    await c.ask({ text: 'Remind me to pay the electricity bill by Friday' });
    await c.ask({ text: 'Remember this: follow up with Morgan tomorrow' });
    await c.ask({ text: 'What commitments have I asked you to keep?' });
    assert.deepEqual(calls.open, []);
    assert.equal(calls.timers, 0);
    for (const f of files(dir)) {
      const item = KEPT.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      assert.equal(item.kind, 'commitment');
      assert.equal(item.status, 'open');
    }
    assert.equal(KEPT.validate({ ...KEPT.buildItem({ words: 'I need to call', now: NOW }), status: 'reminded' }), null);
    assert.deepEqual(IPC.VERBS, ['state', 'availability', 'listen-begin', 'listen-end', 'listen-cancel', 'ask', 'stop', 'open-brief', 'forget', 'conversation', 'work', 'library', 'resolve-item', 'record-decision']);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('invariant 3: canon can only be Kelly\'s', () => {
  const t = KEPT.buildItem({ words: 'Interaction is the unit', now: NOW });
  assert.equal(KEPT.validate({ ...t, library_category: 'canon' }), null);
  assert.equal(KEPT.validate({ ...t, library_category: 'canon', proposed_by: 'kelly' }).library_category, 'canon');
});

test('invariant 4: kept words never go to the model, and keeping never asks it', async () => {
  const base = tmp();
  try {
    const { c, calls } = controller({ base });
    const secret = 'the private number for the clinic is in the blue folder';
    await c.ask({ text: `Remember this: ${secret}` });
    await c.ask({ text: 'What have I asked you to remember?' });
    assert.equal(calls.think.length, 0);
    await c.ask({ text: 'What does today need from me?' });
    assert.equal(calls.think.length, 1);
    assert.equal(calls.think[0].includes('blue folder'), false);
    // The conversation file still shows the exchange to Kelly.
    assert.equal(JSON.stringify(c.conversation()).includes('blue folder'), true);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});

test('the model is told what the app keeps (not the model) and never to claim a thing is kept', () => {
  assert.match(SHAPE.systemPrompt(), /the saved copy of this conversation is on this Mac too \(until Kelly clicks New chat\)/);
  assert.match(SHAPE.systemPrompt(), /never say something is kept/);
  assert.match(SHAPE.systemPrompt(), /You cannot keep, close, change or delete anything yourself/);
});

test('invariant 4 after a restart: kept words are still never in what the model sees', async () => {
  const base = tmp();
  try {
    const first = controller({ base });
    await first.c.ask({ text: 'Keep this for me.' });
    await first.c.ask({ text: 'the safe combination is in the green notebook', heard: true });
    await first.c.ask({ text: 'What did I ask you to keep?' });
    first.c.shutdown();
    const saved = fs.readFileSync(path.join(base, 'conversation', fs.readdirSync(path.join(base, 'conversation'))[0]), 'utf8');
    assert.equal(saved.includes('green notebook'), true);   // still on screen for Kelly
    const again = controller({ base });
    await again.c.ask({ text: 'What does today need from me?' });
    await again.c.ask({ text: 'And what about tomorrow?' });
    assert.equal(again.calls.think.length, 2);
    for (const call of again.calls.think) assert.equal(call.includes('green notebook'), false);
    assert.match((await again.c.ask({ text: 'What did I ask you to keep?' })).reply.answer, /the safe combination is in the green notebook/);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});
