// Presentation mode must be able to explain itself.
//
// Observed in a live showing (2026-12-16): asked "I don't understand how do I
// use presentation mode", JARVIS answered "That touches something private, so
// I'll keep it for when we're not presenting." Nothing private was asked and
// nothing was classified — PRIVATE_RE names 'private' and 'personal' among its
// own terms, so any plain answer about the feature matched it and was replaced.
// The control could not be learned from inside the control.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(here, '..', 'src');
const SHAPE = require(path.join(src, 'talk', 'reply-shape.js'));
const { isPrivate } = require(path.join(src, 'cockpit-model.js'));
const TALK = require(path.join(src, 'talk', 'talk-controller.js'));
const { createTalkController, presentingHelp, PRESENTING_HELP, PRESENTING_WITHHELD, PRESENTING_NOT_HERE } = TALK;

// The two questions actually asked on stage.
const FROM_THE_SHOWING = [
  "I don't understand how do I use presentation mode.",
  'Is Presenting for presentations for Team? How do I use this field?',
];
// The question that DID get through, and ordinary work talk.
const WORK_TALK = [
  'where are we on the Writer Studio roadmap for launch',
  'what is going on with writers studio',
  'tell me about the house page',
];

test('the defect is real: a plain answer about the mode trips the privacy rule', () => {
  // Not a claim about the model's wording — a claim about the detector. These
  // are the words anyone would use to explain the feature.
  assert.equal(isPrivate('Presentation mode keeps private details off screen while you show the team.'), true);
  assert.equal(isPrivate('Presenting is for when you show the team, so personal notes stay off screen.'), true);
  // And the refusal matches its own detector, so it hides itself if re-scanned.
  assert.equal(isPrivate(PRESENTING_WITHHELD), true);
});

test('the help line carries nothing that could be private', () => {
  assert.equal(isPrivate(PRESENTING_HELP), false, 'the fixed answer must pass the rule it bypasses');
});

test('questions about the mode are answered while presenting', () => {
  for (const q of [...FROM_THE_SHOWING, 'how do I use presentation mode', 'what is presenting', 'what does presentation mode do', 'why is presenting on', 'turn presenting off']) {
    assert.equal(presentingHelp(q, true), PRESENTING_HELP, q);
  }
});

test('work talk is left to the model, presenting or not', () => {
  for (const q of WORK_TALK) assert.equal(presentingHelp(q, true), null, q);
});

test('off stage nothing is intercepted — there is no gate to escape', () => {
  for (const q of [...FROM_THE_SHOWING, ...WORK_TALK]) assert.equal(presentingHelp(q, false), null, q);
});

test('the two refusals say different things, because they mean different things', () => {
  assert.notEqual(PRESENTING_WITHHELD, PRESENTING_NOT_HERE);
  // NOT_HERE must not claim a privacy finding it never made.
  assert.equal(/private|personal|confidential/i.test(PRESENTING_NOT_HERE), false);
});

function harness(reply) {
  const deps = {
    stt: { availability: () => ({ ready: true }), transcribe: async () => ({ ok: true, text: '' }) },
    thinker: { keyAvailability: () => ({ ready: true }), think: async () => ({ ok: true, reply: SHAPE.validateReply(reply) }) },
    speaker: {
      availability: async () => ({ ready: true }),
      synthesize: async () => ({ ok: true, audio: Buffer.from('RIFF') }),
      play: () => { const c = new EventEmitter(); c.kill = () => setImmediate(() => c.emit('exit', null, 'SIGKILL')); return c; },
    },
    getStanding: async () => 'standing',
    openExternal: async () => {},
    setTimeout: () => 0,
    store: null, shared: null,
  };
  return createTalkController(deps);
}

test('end to end: asking how to use the mode is answered, not withheld', async () => {
  // The model is told to answer about the feature. Before the fix this reply
  // reached PRIVACY.isPrivate and was replaced wholesale.
  const modelAnswer = { answer: 'Presentation mode keeps private details off screen.', options: [], brief: null };
  const c = harness(modelAnswer);
  const r = await c.ask({ text: "I don't understand how do I use presentation mode.", presentation: true });
  assert.equal(r.ok, true);
  assert.equal(r.reply.answer, PRESENTING_HELP);
  assert.notEqual(r.reply.answer, PRESENTING_WITHHELD, 'the question was never private');
});

test('end to end: a private reply about the work is still withheld', async () => {
  const leaky = { answer: 'The minisforum host password needs rotating.', options: [], brief: null };
  const c = harness(leaky);
  const r = await c.ask({ text: 'where are we on the Writer Studio roadmap for launch', presentation: true });
  assert.equal(r.ok, true);
  assert.equal(r.reply.answer, PRESENTING_WITHHELD, 'the content gate must still fire on work content');
});
