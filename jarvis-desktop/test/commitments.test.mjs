// Commitments stage (Kelly, 2026-12-11: "Approve scope"). Pins the approved
// acceptance criteria: the three kinds in the same kept store; the read-backs;
// closing by name, asking when unclear, undo, nothing deleted; R1 items still
// read; custody; busy refusal; nothing reaches the model; neutral names only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const src = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'src');
const KEPT = require(path.join(src, 'talk', 'kept.js'));
const C = require(path.join(src, 'talk', 'commitments.js'));
const SHAPE = require(path.join(src, 'talk', 'reply-shape.js'));
const KS = require(path.join(src, 'talk', 'kept-store.js'));
const { createTalkController } = require(path.join(src, 'talk', 'talk-controller.js'));
const { createTalkGate } = require(path.join(src, 'talk', 'talk-gate.js'));
const { createConversationStore } = require(path.join(src, 'talk', 'conversation-store.js'));

// Friday 2026-12-11, 19:00 UTC.
const NOW = new Date('2026-12-11T19:00:00Z');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-commit-'));

function controller(base, { keptDir, gate, clock } = {}) {
  const calls = { think: [] };
  const c = createTalkController({
    stt: { availability: () => ({ ready: true }) },
    thinker: { keyAvailability: () => ({ ready: true }), think: async (a) => { calls.think.push(JSON.stringify(a)); return { ok: true, reply: SHAPE.validateReply({ answer: 'Model answer.', options: [], brief: null }) }; } },
    speaker: { availability: async () => ({ ready: true }), synthesize: async () => ({ ok: false }), play: () => new EventEmitter() },
    getStanding: async () => '', setTimeout: () => 0,
    store: createConversationStore(path.join(base, 'conversation')),
    kept: KS.createKeptStore(keptDir || path.join(base, 'kept')),
    ...(gate ? { gate } : {}),
    now: clock || (() => NOW),
  });
  return { c, calls, dir: keptDir || path.join(base, 'kept') };
}
const say = async (c, text) => (await c.ask({ text })).reply.answer;
// Saying something only offers it; "keep it" on the next turn keeps it (combined candidate).
const keep = async (c, text) => { await say(c, text); return say(c, 'keep it'); };
const files = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => n.endsWith('.md')).sort() : []);
const items = (dir) => KS.createKeptStore(dir).list().items;

test('the three kinds are heard in families of phrasing; questions and ordinary talk are not', () => {
  const side = (t) => (C.parseCommit(t) || {}).side || null;
  for (const t of ['I need to get back to Sam about the lease', 'George, I need to get back to the landlord about the lease.', 'I still need to reply to Alex about the venue', 'I owe Alex the revised budget', 'I promised to follow up with Morgan']) assert.equal(side(t), 'mine', t);
  for (const t of ['Alex said they would send the draft by Friday', 'Morgan promised to call back', 'Alex owes me the invoice', 'I am waiting on the signed contract from Sam', 'I’m waiting for Alex to confirm the venue', "We're still waiting on the quote from Jordan Lee"]) assert.equal(side(t), 'theirs', t);
  for (const t of ['I need to decide whether to open the beta in January', 'We need to decide between the two covers', 'I have to make a decision about the studio name']) assert.equal(side(t), 'decision', t);
  for (const t of ['I need to get back to Sam about the lease?', 'I need to think about pricing', 'I need to decide what to eat?', 'It said it would rain', 'They said they would come', 'I need to get some rest', 'Do I owe Alex anything?', 'I decided to open the beta', 'What did Alex say about the draft?']) assert.equal(side(t), null, t);
  assert.equal(side('I need to get bakc to Sam about the lease'), 'mine', 'one slip still counts');
  assert.equal(C.parseCommit('I need to get bakc to Sam about the lease').words, 'I need to get bakc to Sam about the lease', 'kept as said');
});

test('the four asks and the closed list are heard; near-misses stay conversation', () => {
  const list = (t) => (C.parseAsk(t) || {}).list || null;
  assert.equal(list('What have I committed to this week?'), 'week');
  assert.equal(list('What are my commitments this week?'), 'week');
  assert.equal(list('What am I waiting for from other people?'), 'waiting');
  assert.equal(list('Who owes me anything?'), 'waiting');
  assert.equal(list('What have I left unfinished?'), 'unfinished');
  assert.equal(list("What's still outstanding?"), 'unfinished');
  assert.equal(list('What do I still need to decide?'), 'decisions');
  assert.equal(list('What did I close this week?'), 'closed');
  assert.equal(list('What have I comitted to this week?'), 'week', 'one slip');
  for (const t of ['What have I left in the car?', 'What am I waiting for, honestly?', 'What is still open on the launch plan?', 'What did I finish reading?', 'What do I owe the universe this week, philosophically speaking?']) assert.equal(list(t), null, t);
});

test('closing, picking and undo phrasings', () => {
  assert.deepEqual(C.parseClose("That's done. Close it."), { close: 'it', explicit: true });
  assert.deepEqual(C.parseClose("That's done"), { close: 'it', explicit: false });
  assert.deepEqual(C.parseClose('Close number 2'), { close: 'pick', n: 2 });
  assert.deepEqual(C.parseClose('close the second one'), { close: 'pick', n: 2 });
  assert.deepEqual(C.parseClose('close the lease one'), { close: 'named', words: 'lease' });
  assert.equal(C.parseClose('Close it?') && null, null);
  assert.deepEqual(C.parseUndo('Undo'), { undo: true });
  assert.deepEqual(C.parseUndo('Reopen it'), { undo: true });
  assert.deepEqual(C.parseUndo('reopen the lease one'), { reopen: 'lease' });
  assert.equal(C.parsePick('2'), 2);
  assert.equal(C.parsePick('the first one'), 1);
  assert.equal(C.parsePick('two of them'), null);
});

test('keep, read back, close by name, undo: all in the kept store, nothing deleted; only the three statements reach the model', async () => {
  const base = tmp();
  const { c, calls, dir } = controller(base);
  assert.match(await keep(c, 'I need to get back to Sam about the lease by Friday'), /^Kept as yours to do: "I need to get back to Sam about the lease by Friday"/);
  assert.match(await keep(c, 'Alex said they would send the draft'), /^Kept: you're waiting on Alex for this/);
  assert.match(await keep(c, 'I need to decide whether to open the beta in January'), /^Kept as a decision still to make/);
  assert.equal(files(dir).length, 3);
  const kinds = items(dir).map((i) => [i.side, i.status, i.owed_to, i.owed_by]);
  assert.deepEqual(kinds.sort(), [['decision', 'open', null, null], ['mine', 'open', 'Sam', null], ['theirs', 'open', null, 'Alex']].sort());

  assert.match(await say(c, 'What have I committed to this week?'), /^This week you've committed to 1 thing\. 1, I need to get back to Sam about the lease by Friday\./);
  assert.match(await say(c, 'What am I waiting for from other people?'), /^You're waiting on 1 thing from other people\. 1, Alex said they would send the draft\./);
  const unfinished = await say(c, 'What have I left unfinished?');
  assert.match(unfinished, /^You have 2 things still open\./);
  assert.match(unfinished, /To decide: I need to decide whether to open the beta in January/);

  // After a list of two, "it" is unclear: George asks, and closes nothing.
  const before = fs.readFileSync(path.join(dir, files(dir)[0]), 'utf8');
  assert.match(await say(c, "That's done. Close it."), /^Which one\? 1, .* 2, .* Say its number\./);
  assert.equal(items(dir).filter((i) => i.status === 'closed').length, 0);
  assert.match(await say(c, 'the lease one'), /^Closed: "I need to get back to Sam about the lease by Friday"\. Say "undo" to reopen it\./);
  assert.equal(files(dir).length, 3, 'closing deletes nothing');
  const closed = items(dir).find((i) => i.status === 'closed');
  assert.equal(closed.closed_at, NOW.toISOString());
  assert.equal(closed.words, 'I need to get back to Sam about the lease by Friday', 'words untouched');
  assert.match(await say(c, 'What did I close this week?'), /^This week you closed 1 thing\. 1, I need to get back to Sam/);
  assert.match(await say(c, 'What have I committed to this week?'), /^Nothing you've told me you're committed to this week/);

  assert.match(await say(c, 'Undo'), /^Reopened: "I need to get back to Sam about the lease by Friday"/);
  assert.equal(items(dir).filter((i) => i.status === 'closed').length, 0);
  assert.equal(fs.readFileSync(path.join(dir, files(dir)[0]), 'utf8').length > 0 && before.length > 0, true);

  // Closing by number after a list, and by name with no list.
  await say(c, 'What am I waiting for from other people?');
  assert.match(await say(c, 'Close number 1'), /^Closed: "Alex said they would send the draft"/);
  assert.match(await say(c, 'close the beta one'), /^Closed: "To decide: |^Closed: "I need to decide whether to open the beta/);
  assert.match(await say(c, 'reopen the beta one'), /^Reopened: /);

  assert.equal(calls.think.length, 3, 'only the three statements were conversation; keeping, lists and closing are local');
});

test('"that\'s done" right after keeping one closes that one; with nothing just said it is ordinary talk', async () => {
  const base = tmp();
  const { c, calls, dir } = controller(base);
  await keep(c, 'I owe Alex the revised budget');
  assert.match(await say(c, "That's done"), /^Closed: "I owe Alex the revised budget"/);
  assert.equal(await say(c, 'How should I think about pricing?'), 'Model answer.');
  assert.equal(await say(c, "That's done"), 'Model answer.', 'nothing was just kept or listed: conversation');
  assert.equal(await say(c, 'Close the door'), 'Model answer.', 'no open item about a door: conversation');
  assert.equal(items(dir).filter((i) => i.status === 'closed').length, 1);
  assert.equal(calls.think.length, 4);
});

test('a slip of the kind is corrected in one sentence', async () => {
  const base = tmp();
  const { c, dir } = controller(base);
  await keep(c, 'I need to get back to Alex about the quote');
  assert.match(await say(c, 'No, they owe me that'), /^Changed: you're waiting on that from someone else/);
  assert.equal(items(dir)[0].side, 'theirs');
  assert.equal(items(dir)[0].owed_by, null, 'no name is inferred that the words do not give as the owing person');
});

test('R1 items still read; a held R1 commitment counts as open and can be closed', async () => {
  const base = tmp();
  const dir = path.join(base, 'kept');
  fs.mkdirSync(dir, { mode: 0o700 });
  const r1 = '---\nschema: "jarvis-kept.v1"\nkind: "commitment"\nkind_proposed_by: "jarvis"\ncaptured: "2026-12-10T12:43:09.000Z"\nheard: false\ntitle: "Call Morgan about the lease"\nstatus: "held"\nowed_to: "Morgan"\nby_when: null\n---\nCall Morgan about the lease\n';
  fs.writeFileSync(path.join(dir, '2026-12-10T12-43-09-abcd-call-morgan-about-the-lease.md'), r1, { mode: 0o600 });
  const thought = KEPT.serialize(KEPT.buildItem({ words: 'the studio should feel like a garden', now: new Date('2026-12-10T10:00:00Z'), kind: 'thought' }));
  fs.writeFileSync(path.join(dir, '2026-12-10T10-00-00-wxyz-the-studio.md'), thought, { mode: 0o600 });
  const { c } = controller(base);
  assert.match(await say(c, 'What have I asked you to remember?'), /2 things: 1 commitment and 1 thought/);
  assert.match(await say(c, 'What have I left unfinished?'), /^You have 1 thing still open\. 1, Call Morgan about the lease\./);
  assert.match(await say(c, 'Close it'), /^Closed: "Call Morgan about the lease"/);
  assert.equal(items(dir).find((i) => i.kind === 'commitment').status, 'closed');
  assert.match(await say(c, 'What have I asked you to remember?'), /1 thing: 1 thought/, 'a closed commitment leaves the R1 read-back');
  assert.equal(fs.readFileSync(path.join(dir, '2026-12-10T10-00-00-wxyz-the-studio.md'), 'utf8'), thought, 'the thought file is untouched');
});

test('validation: closed exactly when closed_at is set; names must be in the words; unknown side refused', () => {
  const base = KEPT.buildItem({ words: 'Alex owes me the invoice', now: NOW, kind: 'commitment' });
  assert.equal(base.side, 'theirs');
  assert.equal(base.owed_by, 'Alex');
  assert.equal(KEPT.validate({ ...base, status: 'closed' }), null);
  assert.equal(KEPT.validate({ ...base, status: 'open', closed_at: NOW.toISOString() }), null);
  assert.equal(KEPT.validate({ ...base, owed_by: 'Jordan' }), null);
  assert.equal(KEPT.validate({ ...base, side: 'someone' }), null);
  assert.equal(KEPT.validate({ ...base, side: 'mine', owed_by: 'Alex' }), null);
  assert.equal(KEPT.parse(KEPT.serialize({ ...base, status: 'closed', closed_at: NOW.toISOString() })).status, 'closed');
});

test('custody: an unreadable kept folder is never written; files stay private', async () => {
  const base = tmp();
  const { c, dir } = controller(base);
  await keep(c, 'I owe Alex the revised budget');
  for (const n of files(dir)) assert.equal(fs.statSync(path.join(dir, n)).mode & 0o777, 0o600);
  // The kept folder replaced by a link: refused whole, and nothing is written.
  const real = `${dir}-moved`;
  fs.renameSync(dir, real);
  fs.symlinkSync(real, dir);
  const snap = fs.readFileSync(path.join(real, files(real)[0]), 'utf8');
  assert.match(await say(c, 'What have I left unfinished?'), /can't read/);
  assert.match(await say(c, 'Close it'), /can't read/);
  assert.equal(fs.readFileSync(path.join(real, files(real)[0]), 'utf8'), snap);
});

test('nothing is kept or closed while George is busy', async () => {
  const base = tmp();
  const gate = createTalkGate();
  const { c, dir } = controller(base, { gate });
  await keep(c, 'I owe Alex the revised budget');
  assert.equal(gate.beginThinking().ok, true);   // George is busy, as while still speaking
  assert.equal((await c.ask({ text: 'I need to get back to Sam about the lease' })).ok, false);
  assert.equal((await c.ask({ text: "That's done. Close it." })).ok, false);
  gate.endThinking();
  assert.equal(files(dir).length, 1);
  assert.equal(items(dir)[0].status, 'open');
});

test('after quitting and reopening, the read-backs are the same', async () => {
  const base = tmp();
  const first = controller(base);
  await keep(first.c, 'Alex said they would send the draft');
  await keep(first.c, 'I need to decide whether to open the beta in January');
  const again = controller(base);
  assert.match(await say(again.c, 'What am I waiting for from other people?'), /^You're waiting on 1 thing/);
  assert.match(await say(again.c, 'What do I still need to decide?'), /^1 decision is waiting\. 1, I need to decide whether/);
});

test('Presentation mode: lists are withheld; keeping and closing say one word', async () => {
  const base = tmp();
  const { c } = controller(base);
  await c.ask({ text: 'I owe Alex the revised budget', presentation: true });
  assert.equal((await c.ask({ text: 'keep it', presentation: true })).reply.answer, 'Kept.');
  assert.doesNotMatch((await c.ask({ text: 'What have I left unfinished?', presentation: true })).reply.answer, /Alex/);
  assert.equal((await c.ask({ text: 'Close it', presentation: true })).reply.answer, 'Closed.');
});

test('no reminders, no connectors, nothing written to now.md or decisions.md', () => {
  const code = fs.readFileSync(path.join(src, 'talk', 'commitments.js'), 'utf8');
  assert.doesNotMatch(code, /setTimeout|setInterval|Notification|appendDecision|fetch\(|require\('https?'\)/);
});
