// R2: the place-keeper, "take me back" (DESIGN_AND_ROADMAP §2.3; Kelly,
// 2026-12-10: "Yes, start R2"). Pins: a place is held only when Kelly asks;
// every field is words already said, kept as said; "take me back" answers from
// the held place alone and never reaches the model; it survives closing JARVIS
// and "Start over"; custody (owner-only, atomic, symlinks refused, an
// unreadable place never overwritten); near-misses stay conversation.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const src = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'src');
const SHAPE = require(path.join(src, 'talk', 'reply-shape.js'));
const { createTalkController } = require(path.join(src, 'talk', 'talk-controller.js'));
const { createConversationStore } = require(path.join(src, 'talk', 'conversation-store.js'));
const KS = require(path.join(src, 'talk', 'kept-store.js'));
const PLACE = require(path.join(src, 'talk', 'place.js'));
const PS = require(path.join(src, 'talk', 'place-store.js'));
const IPC = require(path.join(src, 'talk', 'talk-ipc.js'));
const { createTalkGate } = require(path.join(src, 'talk', 'talk-gate.js'));

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-place-'));
const mode = (p) => fs.statSync(p).mode & 0o777;
const NOW = new Date('2026-12-10T23:40:00.000Z');
const FOUND = 'Per-seat pricing fits teams. Per-studio pricing fits solo writers. The Writer\'s Studio free tier is built but switched off.';

function controller(base, { answer = FOUND, options = [{ label: 'Per seat', prompt: 'Per seat' }, { label: 'Per studio', prompt: 'Per studio' }], placeDir, gate } = {}) {
  const calls = { think: [] };
  const c = createTalkController({
    stt: { availability: () => ({ ready: true }) },
    thinker: { keyAvailability: () => ({ ready: true }), think: async (args) => { calls.think.push(JSON.stringify(args)); return { ok: true, reply: SHAPE.validateReply({ answer, options, brief: null }) }; } },
    speaker: { availability: async () => ({ ready: true }), synthesize: async () => ({ ok: false, reason: 'no voice in tests' }), play: () => new EventEmitter() },
    getStanding: async () => 'standing',
    setTimeout: () => 0,
    store: createConversationStore(path.join(base, 'conversation')),
    kept: KS.createKeptStore(path.join(base, 'kept')),
    place: placeDir === null ? null : PS.createPlaceStore(placeDir || path.join(base, 'work')),
    now: () => NOW,
    ...(gate ? { gate } : {}),
  });
  return { c, calls, file: path.join(placeDir || path.join(base, 'work'), PS.FILE_NAME) };
}
const say = async (c, text) => (await c.ask({ text })).reply.answer;

// ---------------------------------------------------------------- hearing it
test('holding a place is heard by intent; ordinary sentences are not', () => {
  const holds = [
    'Hold my place', 'George, hold my place.', 'Mark my place', 'Save my spot', 'Bookmark this thread',
    'Can you hold my place?', 'Hold my place on pricing', 'Hold my place: I was working out studio pricing',
    'Before I switch, hold my place', 'Park this thread', 'Keep my place for me',
  ];
  for (const t of holds) assert.ok(PLACE.parseHold(t), `should hold: ${t}`);
  assert.deepEqual(PLACE.parseHold('Hold my place on pricing'), { thread: 'pricing', words: '' });
  assert.deepEqual(PLACE.parseHold('Hold my place: I was working out studio pricing'), { thread: '', words: 'I was working out studio pricing' });
  for (const t of ['Keep this thread going', 'Hold the door', 'Mark the place where the river bends on the map', 'What place should I hold the retreat?', 'Save the spot for my guest at dinner tonight', 'Remember this: my place is a mess']) {
    assert.equal(PLACE.parseHold(t), null, `not a hold: ${t}`);
  }
});

test('going back is heard by intent; near-misses stay conversation', () => {
  const backs = [
    'Take me back', 'George, take me back.', 'Where was I?', 'Where were we?', 'Where did I leave off?',
    'What was I doing?', 'What was I working on before?', 'Remind me where I was', "Let's pick up where we left off",
    'Can you take me back to where I was?', 'Bring me back to my place', "Let's go back to where we were",
  ];
  for (const t of backs) assert.deepEqual(PLACE.parseBack(t), { to: '' }, `should go back: ${t}`);
  assert.deepEqual(PLACE.parseBack('Take me back to the pricing question'), { to: 'pricing' });
  assert.deepEqual(PLACE.parseBack("Let's go back to studio pricing"), { to: 'studio pricing' });
  for (const t of ['Where was I born?', 'What was I doing in March?', 'Where were we on the Elemental Alchemy launch plan?', 'Take me through the plan', 'What were you saying?', 'Go back', 'Do you remember where I parked?']) {
    assert.equal(PLACE.parseBack(t), null, `not going back: ${t}`);
  }
});

// ---------------------------------------------------------------- the flow
test('switch away mid-thought, come back: question and next step, word for word, with no model call', async () => {
  const base = tmp();
  const { c, calls, file } = controller(base);
  await c.ask({ text: 'Should Writer\'s Studio be priced per seat or per studio?' });
  assert.equal(calls.think.length, 1);
  const held = await say(c, 'George, hold my place.');
  assert.match(held, /^Held your place on "Should Writer's Studio be priced per seat or per studio"\. Before we switch, what were you about to do next\?/);
  const noted = await say(c, 'Ask the sales lead which teams would actually pay per seat.');
  assert.match(noted, /^Got it\. Next: "Ask the sales lead which teams would actually pay per seat"/);
  await c.ask({ text: 'Now, something else entirely: what is on today?' });   // switched away
  assert.equal(calls.think.length, 2);
  const back = await say(c, 'Take me back');
  assert.equal(calls.think.length, 2, 'take me back never reaches the model');
  assert.match(back, /^Here's where you were, Dec 10 at /);
  assert.match(back, /Your question: "Should Writer's Studio be priced per seat or per studio"\./);
  assert.match(back, /What we'd found: "Per-seat pricing fits teams\. Per-studio pricing fits solo writers\. The Writer's Studio free tier is built but switched off"\./);
  assert.match(back, /Still open: "Per seat"; "Per studio"\./);
  assert.match(back, /Next, you were going to: "Ask the sales lead which teams would actually pay per seat"\./);
  // Custody of the file.
  assert.equal(mode(file), 0o600);
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(doc.schema, 'place.v1');
  assert.equal(doc.foreground.next_intended, 'Ask the sales lead which teams would actually pay per seat.');
  // Nothing about the place entered the model's view.
  for (const call of calls.think) assert.doesNotMatch(call, /sales lead|hold my place|Take me back/);
});

test('Kelly\'s own words become the question; "skip" holds with no next step', async () => {
  const base = tmp();
  const { c } = controller(base);
  await say(c, 'Hold my place on the launch: I was choosing between a March and an April launch for Elemental Alchemy');
  assert.match(await say(c, 'skip'), /^Okay, held without a next step/);
  const back = await say(c, 'Where was I?');
  assert.match(back, /Your question: "I was choosing between a March and an April launch for Elemental Alchemy"\./);
  assert.match(back, /What we'd found: nothing yet\./);
  assert.match(back, /Next: you didn't say\./);
});

test('a question after "hold my place" is answered as a question, not taken as the next step', async () => {
  const base = tmp();
  const { c, calls, file } = controller(base);
  await c.ask({ text: 'What does the Dream Team need from me?' });
  await say(c, 'Hold my place');
  await c.ask({ text: 'What is the weather like?' });
  assert.equal(calls.think.length, 2);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).foreground.next_intended, '');
  // And "never mind" (a stop phrase) leaves the place held, with nothing pending.
  await say(c, 'Hold my place');
  await c.ask({ text: 'never mind' });
  await c.ask({ text: 'Call the printer back.' });
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).foreground.next_intended, '');
});

test('nothing to hold, nothing held: honest answers', async () => {
  const base = tmp();
  const { c } = controller(base);
  assert.equal(await say(c, 'Take me back'), PLACE.NOTHING_HELD);
  assert.equal(await say(c, 'Hold my place'), PLACE.NOTHING_TO_HOLD);
  assert.equal(fs.existsSync(path.join(base, 'work', PS.FILE_NAME)), false);
});

test('a held place survives closing JARVIS and "Start over", and nothing is held on its own', async () => {
  const base = tmp();
  const first = controller(base);
  await first.c.ask({ text: 'How should the Research view filter Past, Now, Next and Future?' });
  assert.equal(fs.existsSync(first.file), false, 'talking alone holds nothing');
  await say(first.c, 'Hold my place');
  await say(first.c, 'Sketch the filter row.');
  first.c.forget();   // Start over
  assert.equal(fs.existsSync(first.file), true);
  const again = controller(base);   // JARVIS reopened
  const back = await say(again.c, 'Take me back');
  assert.match(back, /Your question: "How should the Research view filter Past, Now, Next and Future"\./);
  assert.match(back, /Next, you were going to: "Sketch the filter row"\./);
  assert.equal(again.calls.think.length, 0);
});

test('holding a new place pauses the old one; a named thread brings it forward; seven paused at most', async () => {
  const base = tmp();
  const { c, file } = controller(base);
  await say(c, 'Hold my place on pricing: Studio pricing per seat or per studio');
  await say(c, 'skip');
  await say(c, 'Hold my place on the launch: March or April for the book launch');
  await say(c, 'skip');
  let back = await say(c, 'Take me back');
  assert.match(back, /Your question: "March or April for the book launch"\..*I'm holding 1 earlier place too\./);
  back = await say(c, 'Take me back to the pricing question');
  assert.match(back, /Your question: "Studio pricing per seat or per studio"\./);
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(doc.foreground.thread, 'pricing');
  assert.equal(doc.paused[0].thread, 'the launch');
  // A named thread nobody held is ordinary conversation.
  const r = await c.ask({ text: 'Take me back to 2019' });
  assert.equal(r.reply.answer, FOUND);
  for (let i = 0; i < 9; i += 1) { await say(c, `Hold my place: question ${i}`); await say(c, 'skip'); }
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).paused.length, PLACE.MAX_PAUSED);
});

test('custody: a symlinked or unreadable place is never read or overwritten', async () => {
  const base = tmp();
  const work = path.join(base, 'work');
  fs.mkdirSync(work, { mode: 0o700 });
  const file = path.join(work, PS.FILE_NAME);
  fs.writeFileSync(file, '{ not json', { mode: 0o600 });
  const { c } = controller(base);
  await c.ask({ text: 'Something to hold.' });
  assert.equal(await say(c, 'Hold my place'), PLACE.PLACE_UNREADABLE);
  assert.equal(fs.readFileSync(file, 'utf8'), '{ not json');
  assert.match(await say(c, 'Take me back'), /^I can't read the place I was holding/);
  // A symlink in its place is refused, and its target untouched.
  fs.unlinkSync(file);
  const outside = path.join(base, 'outside.json');
  fs.writeFileSync(outside, JSON.stringify({ schema: 'place.v1', foreground: null, paused: [] }), { mode: 0o600 });
  fs.symlinkSync(outside, file);
  assert.equal(PS.createPlaceStore(work).read().status, 'unreadable');
  assert.equal(await say(c, 'Hold my place'), PLACE.PLACE_UNREADABLE);
  assert.equal(JSON.parse(fs.readFileSync(outside, 'utf8')).foreground, null);
  // A world-writable file is not trusted either.
  fs.unlinkSync(file);
  fs.writeFileSync(file, JSON.stringify({ schema: 'place.v1', foreground: null, paused: [] }), { mode: 0o600 });
  fs.chmodSync(file, 0o666);
  assert.equal(PS.createPlaceStore(work).read().status, 'unreadable');
});

test('no store: honest failure, nothing claimed', async () => {
  const base = tmp();
  const { c } = controller(base, { placeDir: null });
  await c.ask({ text: 'Something.' });
  assert.equal(await say(c, 'Hold my place'), PLACE.PLACE_FAILED);
  assert.equal(await say(c, 'Take me back'), PLACE.NOTHING_HELD);
});

test('Presentation mode: holding says nothing about the place; going back is withheld', async () => {
  const base = tmp();
  const { c } = controller(base);
  await c.ask({ text: 'Private pricing question.' });
  const r = await c.ask({ text: 'Hold my place', presentation: true });
  assert.equal(r.reply.answer, 'Held your place.');
  const b = await c.ask({ text: 'Take me back', presentation: true });
  assert.doesNotMatch(b.reply.answer, /pricing/i);
});

test('R1 and R2 do not take each other\'s words; the model is told it holds no place; IPC verbs unchanged', async () => {
  assert.equal(PLACE.parseHold('Remember this: hold the line on price'), null);
  assert.equal(require(path.join(src, 'talk', 'kept.js')).parseCapture('Hold my place'), null);
  assert.equal(require(path.join(src, 'talk', 'kept.js')).parseReadBack('Where was I?'), null);
  assert.match(SHAPE.systemPrompt(), /"Hold my place" keeps where Kelly was, and "Take me back" reads it back/);
  assert.deepEqual(IPC.VERBS, ['state', 'availability', 'listen-begin', 'listen-end', 'listen-cancel', 'ask', 'stop', 'open-brief', 'forget', 'conversation', 'work', 'library', 'resolve-item', 'record-decision']);
});

// ------------------------------------------------- save order (2026-12-11)
test('while George is busy, nothing is held or kept: refused whole and visibly (R2 and R1)', async () => {
  const base = tmp();
  const gate = createTalkGate();
  const { c, calls, file } = controller(base, { gate });
  await c.ask({ text: 'Should Writer\'s Studio be priced per seat or per studio?' });
  assert.equal(gate.beginThinking().ok, true);   // George is busy (as while still speaking)
  for (const text of ['Hold my place', 'Remember this: the lease renews in March', 'Take me back']) {
    const r = await c.ask({ text });
    assert.equal(r.ok, false, `refused while busy: ${text}`);
    assert.match(r.reason, /busy/);
  }
  assert.equal(fs.existsSync(file), false, 'no place written');
  assert.equal(fs.existsSync(path.join(base, 'kept')), false, 'nothing kept');
  assert.equal(calls.think.length, 1);
  gate.endThinking();
  // Free again: the same words now work, once.
  assert.match(await say(c, 'Hold my place'), /^Held your place/);
  assert.match(await say(c, 'skip'), /^Okay, held/);
  assert.match(await say(c, 'Remember this: the lease renews in March'), /^Kept as a thought: "the lease renews in March"/);
  assert.equal(fs.readdirSync(path.join(base, 'kept')).filter((n) => n.endsWith('.md')).length, 1);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).paused.length, 0);
});

test('a pending "remember this" or next-step question is not used up by words refused while busy', async () => {
  const base = tmp();
  const gate = createTalkGate();
  const { c } = controller(base, { gate });
  await say(c, 'George, remember this.');
  gate.beginThinking();
  assert.equal((await c.ask({ text: 'Call the printer back' })).ok, false);
  gate.endThinking();
  assert.match(await say(c, 'Call the printer back'), /^Kept as (?:a thought|a commitment): "Call the printer back"/);
});

// --------------------------------------------- identical holds (2026-12-11)
test('holding the same question again updates that place instead of stacking copies', async () => {
  const base = tmp();
  const { c, file } = controller(base);
  await c.ask({ text: 'Get the Writer\'s Studio status read' });
  await say(c, 'Hold my place');
  await say(c, 'Open the brief in Claude Code.');
  await say(c, 'Hold my place');            // same question again, nothing new said
  await say(c, 'Hold my place');
  let doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(doc.paused.length, 0, 'no copies');
  assert.equal(doc.foreground.next_intended, 'Open the brief in Claude Code.', 'the next step already given is kept');
  assert.doesNotMatch(await say(c, 'Take me back'), /earlier place/);
  // A different question still pauses the first.
  await c.ask({ text: 'What does the Dream Team need from me?' });
  await say(c, 'Hold my place');
  await say(c, 'skip');
  doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(doc.foreground.question, 'What does the Dream Team need from me?');
  assert.equal(doc.paused.length, 1);
  assert.equal(doc.paused[0].question, 'Get the Writer\'s Studio status read');
  // Holding the first again brings it forward with its next step, still one copy each.
  await say(c, 'Hold my place: Get the Writer\'s Studio status read');
  assert.match(await say(c, 'skip'), /^Okay\. Your next step stays: "Open the brief in Claude Code"\./);
  doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(doc.foreground.question, 'Get the Writer\'s Studio status read');
  assert.equal(doc.foreground.next_intended, 'Open the brief in Claude Code.');
  assert.deepEqual(doc.paused.map((p) => p.question), ['What does the Dream Team need from me?']);
});
