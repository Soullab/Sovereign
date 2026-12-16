// One slip in a command phrase still counts (Kelly, 2026-12-11: "Fix both
// first", after "Hold my placve" fell through). Pins: one edit in a command word
// is mended; real words are never changed; the words Kelly keeps are never
// changed; ordinary sentences stay conversation; and George's single, plain
// description of what JARVIS keeps.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const src = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'src');
const F = require(path.join(src, 'talk', 'forgive.js'));
const KEPT = require(path.join(src, 'talk', 'kept.js'));
const PLACE = require(path.join(src, 'talk', 'place.js'));
const SHAPE = require(path.join(src, 'talk', 'reply-shape.js'));
const { createTalkController } = require(path.join(src, 'talk', 'talk-controller.js'));
const { createConversationStore } = require(path.join(src, 'talk', 'conversation-store.js'));
const KS = require(path.join(src, 'talk', 'kept-store.js'));
const PS = require(path.join(src, 'talk', 'place-store.js'));

test('one slip in a command word is mended; real words and short words never are', () => {
  for (const [slip, word] of [['placve', 'place'], ['plave', 'place'], ['palce', 'place'], ['bakc', 'back'], ['remeber', 'remember'], ['rmember', 'remember'], ['hodl', 'hold'], ['tkae', 'take'], ['whre', 'where'], ['goerge', 'george'], ['captrue', 'capture'], ['askd', 'asked']]) {
    assert.equal(F.meant(slip), word, slip);
  }
  for (const real of ['plate', 'pace', 'plaice', 'here', 'there', 'held', 'have', 'black', 'bank', 'gorge', 'sold', 'deep', 'park', 'mark', 'note', 'were', 'hole', 'bake', 'tale']) {
    assert.equal(F.meant(real), null, `a real word stays: ${real}`);
  }
  assert.equal(F.meant('bk'), null);
  assert.equal(F.meant('rember'), null, 'two slips is too far');
});

test('commands with one slip are heard, in all four families', () => {
  assert.deepEqual(PLACE.parseHold('Hold my placve'), { thread: '', words: '' });
  assert.deepEqual(PLACE.parseHold('Goerge, hodl my place.'), { thread: '', words: '' });
  assert.deepEqual(PLACE.parseBack('Take me bakc'), { to: '' });
  assert.deepEqual(PLACE.parseBack('Whre was I?'), { to: '' });
  assert.deepEqual(KEPT.parseReadBack('What did I ask you to remeber?'), { only: null });
  assert.deepEqual(KEPT.parseCapture('Remeber that the lease renews in March'), { words: 'the lease renews in March', kind: null });
  assert.deepEqual(KEPT.parseCapture('Goerge, remeber this.'), { words: '', kind: null });
});

test('the words Kelly keeps are never mended, even when they hold slips', () => {
  assert.deepEqual(KEPT.parseCapture('Remeber that we take the bakc road'), { words: 'we take the bakc road', kind: null });
  assert.deepEqual(KEPT.parseCapture('George, remeber this: hte bakc door is palce'), { words: 'hte bakc door is palce', kind: null });
  assert.deepEqual(PLACE.parseHold('Hold my placve: the bakc office plan'), { thread: '', words: 'the bakc office plan' });
  // Without a slip in the command, the words are exactly as before.
  assert.deepEqual(KEPT.parseCapture('Remember that we take the bakc road'), { words: 'we take the bakc road', kind: null });
});

test('ordinary sentences near the command words stay conversation', () => {
  for (const t of ['Hold my plate', 'Hold my pace', 'Take me to the bank', 'Tale me back to the start of the story?', 'Where was I born?', 'Do you remeber what we decided about pricing?', 'Keep this thread going', 'I left the park early', 'Hold the door', 'Where were we on the launch plan?']) {
    assert.equal(PLACE.parseHold(t), null, `not a hold: ${t}`);
    assert.equal(PLACE.parseBack(t), null, `not take me back: ${t}`);
    assert.equal(KEPT.parseReadBack(t), null, `not a read-back: ${t}`);
  }
  assert.equal(KEPT.parseCapture('Remeber that meeting?'), null, 'still a question');
  assert.equal(KEPT.parseCapture('Do you remeber the lease?'), null);
});

test('"Hold my placve" holds the place and never reaches the model', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-forgive-'));
  const calls = [];
  const c = createTalkController({
    stt: { availability: () => ({ ready: true }) },
    thinker: { keyAvailability: () => ({ ready: true }), think: async (a) => { calls.push(JSON.stringify(a)); return { ok: true, reply: SHAPE.validateReply({ answer: 'Writer\'s Studio first, then the Dream Team field.', options: [], brief: null }) }; } },
    speaker: { availability: async () => ({ ready: true }), synthesize: async () => ({ ok: false }), play: () => new EventEmitter() },
    getStanding: async () => '', setTimeout: () => 0,
    store: createConversationStore(path.join(base, 'c')),
    kept: KS.createKeptStore(path.join(base, 'kept')),
    place: PS.createPlaceStore(path.join(base, 'work')),
    now: () => new Date('2026-12-11T19:00:00Z'),
  });
  await c.ask({ text: 'What should I focus on this afternoon?' });
  const r = await c.ask({ text: 'Hold my placve' });
  assert.match(r.reply.answer, /^Held your place on "What should I focus on this afternoon"/);
  assert.match((await c.ask({ text: 'skip' })).reply.answer, /^Okay, held/);
  assert.match((await c.ask({ text: 'Take me bakc' })).reply.answer, /Your question: "What should I focus on this afternoon"/);
  assert.equal(calls.length, 1);
  for (const call of calls) assert.doesNotMatch(call, /placve|bakc/);
});

test('George has one plain description of what JARVIS keeps, and does not guess about his build', () => {
  const p = SHAPE.systemPrompt();
  assert.match(p, /STAYS ON THIS MAC: everything Kelly keeps \(thoughts, commitments, decisions still to make\) and Kelly\\?'s held places; the saved copy of this conversation is on this Mac too \(until Kelly clicks New chat\)/);
  assert.match(p, /"George, remember this" or "Remember that…"/);
  assert.match(p, /"What have I asked you to remember\?"/);
  assert.match(p, /holds a place with "Hold my place" and returns with "Take me back"/);
  assert.match(p, /if asked which version or build of JARVIS is running, say you cannot tell from here/);
  assert.doesNotMatch(p, /You keep nothing yourself between conversations/);
  assert.equal((p.match(/Hold my place/g) || []).length, 1, 'said once, in one place');
});
