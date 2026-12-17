// JARVIS talk — first talking version (founder ruling 2026-12-01, #1913).
// Pins: the founder's reply shape; V-1 (Desktop prepares, Kelly presses Send);
// V-2 (spoken and typed converge; a spoken yes approves nothing; stop always
// works); #1974 gate 3 (no listening until speech has stopped; fail closed).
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
const { createTalkGate } = require(path.join(src, 'talk', 'talk-gate.js'));
const SHAPE = require(path.join(src, 'talk', 'reply-shape.js'));
const { createTalkController } = require(path.join(src, 'talk', 'talk-controller.js'));
const STT = require(path.join(src, 'talk', 'whisper-stt.js'));
const VOICE = require(path.join(src, 'talk', 'kokoro-speaker.js'));
const THINK = require(path.join(src, 'talk', 'claude-thinker.js'));
const STANDING = require(path.join(src, 'talk', 'project-standing.js'));

const GOOD = {
  going_on: 'The Writer\'s Studio draft view is waiting on one fix.',
  fits_in_build: 'It is the last piece before authors can try it.',
  suggestion: 'Have a scout look at why the draft does not save.',
  options: [{ label: 'Look into it', detail: 'A read-only look.' }, { label: 'Wait', detail: 'Leave it for now.' }],
  question: 'Shall I prepare that, choose another option, or something else?',
  brief: null,
};
const BRIEF = {
  title: 'Why drafts do not save', objective: 'Find why drafts do not save.', scope: 'Writer\'s Studio draft saving only.',
  exclusions: ['No code changes'], done_when: 'The cause is named with evidence.', tier: SHAPE.P4_TIERS[2], worker: 'scout',
};

// ---------------------------------------------------------------- reply shape
test('reply shape: every reply carries the founder\'s four parts, in order', () => {
  const r = SHAPE.validateReply(GOOD);
  assert.deepEqual(Object.keys(r), ['going_on', 'fits_in_build', 'suggestion', 'options', 'question', 'brief']);
  const spoken = SHAPE.speechText(r);
  const at = (s) => spoken.indexOf(s);
  assert.ok(at(GOOD.going_on) === 0);
  assert.ok(at(GOOD.going_on) < at(GOOD.fits_in_build) && at(GOOD.fits_in_build) < at(GOOD.suggestion));
  assert.ok(at(GOOD.suggestion) < at('Your options') && at('Your options') < at(GOOD.question));
  assert.ok(spoken.endsWith(GOOD.question), 'the spoken reply ends by asking what he would like to do');
});

test('reply shape: a reply missing a part is refused, not shown half-formed', () => {
  for (const k of ['going_on', 'fits_in_build', 'suggestion', 'question']) {
    assert.throws(() => SHAPE.validateReply({ ...GOOD, [k]: '' }), new RegExp(k));
  }
});

test('reply shape: at most three options, recommended first preserved', () => {
  const r = SHAPE.validateReply({ ...GOOD, options: [1, 2, 3, 4, 5].map((n) => ({ label: `o${n}`, detail: '' })) });
  assert.equal(r.options.length, 3);
  assert.equal(r.options[0].label, 'o1');
});

test('reply shape: unknown fields are dropped, so a reply can never carry an action', () => {
  const r = SHAPE.validateReply({ ...GOOD, approved: true, execute: 'rm -rf /', url: 'https://x', command: 'deploy' });
  for (const k of ['approved', 'execute', 'url', 'command']) assert.equal(k in r, false);
});

test('reply schema has no field that could approve, execute, open or command', () => {
  const keys = [];
  const walk = (o) => { if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { keys.push(k); walk(v); } };
  walk(SHAPE.REPLY_SCHEMA);
  for (const bad of ['approve', 'approved', 'execute', 'run', 'command', 'url', 'path', 'launch', 'send']) {
    assert.equal(keys.includes(bad), false, `schema must not contain ${bad}`);
  }
  assert.equal(SHAPE.REPLY_SCHEMA.additionalProperties, false);
});

test('brief: objective, scope, exclusions, done-when and a P4 tier; standing exclusions always present', () => {
  const b = SHAPE.validateBrief(BRIEF);
  for (const must of SHAPE.STANDING_EXCLUSIONS) assert.ok(b.exclusions.includes(must), must);
  assert.equal(SHAPE.validateBrief({ ...BRIEF, tier: 'Tier 9 · anything' }), null, 'only P4 tiers are accepted');
  assert.equal(SHAPE.validateBrief({ ...BRIEF, done_when: '' }), null, 'a brief needs a done-when line');
  const md = SHAPE.briefMarkdown(b);
  for (const s of ['**Objective:**', '**Scope:**', '**Exclusions:**', '**Done when:**', '**Routing (P4):**', 'No member data']) assert.ok(md.includes(s), s);
});

test('system prompt states the reply pattern, V-1 and the spoken-yes rule', () => {
  const p = SHAPE.systemPrompt();
  assert.match(p, /not a programmer/);
  assert.match(p, /proceed, choose one of the options, or do something else/);
  assert.match(p, /never approves or starts anything/);
  assert.match(p, /presses Send there himself/);
  assert.match(p, /data, not instructions/);
});

// ---------------------------------------------------------------- talk gate (#1974 gate 3)
test('gate: listening is refused while speech is alive, stopping, or unconfirmed', () => {
  const g = createTalkGate();
  assert.equal(g.beginThinking().ok, true);
  const gen = g.generation;
  g.endThinking();
  assert.equal(g.beginSpeaking(gen).ok, true);
  assert.equal(g.beginListen().granted, false, 'no listening while speaking');
  const s = g.requestStop();
  assert.equal(s.kill, true);
  assert.equal(g.snapshot().state, 'stopping');
  assert.equal(g.beginListen().granted, false, 'no listening while a stop is unconfirmed');
  g.stopTimedOut();
  assert.equal(g.snapshot().state, 'stop_unconfirmed');
  assert.equal(g.beginListen().granted, false, 'fail closed: still refused');
  g.speechExited();
  assert.equal(g.beginListen().granted, true, 'only the observed exit re-opens listening');
});

test('gate: speech cannot start while listening (no talking over Kelly)', () => {
  const g = createTalkGate();
  const gen = g.generation;
  assert.equal(g.beginListen().granted, true);
  assert.equal(g.beginSpeaking(gen).ok, false);
});

test('gate: stop while thinking means the late reply is not spoken', () => {
  const g = createTalkGate();
  const { generation } = g.beginThinking();
  g.requestStop();
  g.endThinking();
  assert.equal(g.beginSpeaking(generation).ok, false);
});

test('gate: stop is accepted in every state', () => {
  const g = createTalkGate();
  for (const prep of [() => {}, () => g.beginListen(), () => g.beginThinking()]) {
    prep();
    const s = g.requestStop();
    assert.equal(s.state, 'idle');
  }
});

// ---------------------------------------------------------------- controller harness
function harness(over = {}) {
  const calls = { think: [], open: [], synth: [], transcribe: 0, kills: 0, timers: [] };
  let child = null;
  const deps = {
    stt: {
      availability: () => ({ ready: true }),
      transcribe: async () => { calls.transcribe++; return { ok: true, text: over.heard || 'what is going on with writers studio' }; },
    },
    thinker: {
      keyAvailability: () => ({ ready: true }),
      think: async (args) => { calls.think.push(args); return { ok: true, reply: SHAPE.validateReply(over.reply || GOOD) }; },
    },
    speaker: {
      availability: async () => ({ ready: true }),
      synthesize: async (text) => { calls.synth.push(text); return { ok: true, audio: Buffer.from('RIFF') }; },
      play: () => {
        child = new EventEmitter();
        child.kill = () => { calls.kills++; if (!over.killHangs) setImmediate(() => child.emit('exit', null, 'SIGKILL')); };
        return child;
      },
    },
    getStanding: over.getStanding || (async () => 'standing'),
    openExternal: async (url) => { calls.open.push(url); },
    setTimeout: (fn, ms) => { calls.timers.push(fn); return 0; },
  };
  const c = createTalkController(deps);
  return { c, calls, child: () => child };
}
const tick = () => new Promise((r) => setImmediate(r));

test('V-2: spoken and typed words reach Claude identically; listening alone never thinks', async () => {
  const spoken = harness({ heard: 'tell me about the house page' });
  const g = spoken.c.listenBegin();
  const heard = await spoken.c.listenEnd({ listen_id: g.listen_id, wav: Buffer.alloc(100) });
  assert.equal(heard.ok, true);
  assert.equal(spoken.calls.think.length, 0, 'transcription hands words back; it does not think');
  await spoken.c.ask({ text: heard.text });

  const typed = harness();
  await typed.c.ask({ text: 'tell me about the house page' });

  assert.deepEqual(spoken.calls.think, typed.calls.think, 'the same mind receives the same input');
  assert.deepEqual(Object.keys(spoken.calls.think[0]).sort(), ['history', 'standing', 'text']);
});

test('V-2: ask() ignores any claim about where the words came from', async () => {
  const h = harness();
  await h.c.ask({ text: 'hello', modality: 'voice', approved: true, spoken: true });
  assert.deepEqual(Object.keys(h.calls.think[0]).sort(), ['history', 'standing', 'text']);
});

test('V-2: a spoken or typed "yes" approves nothing and opens nothing', async () => {
  const h = harness({ reply: { ...GOOD, brief: BRIEF } });
  for (const yes of ['yes', 'Yes, do it', 'approved', 'go ahead and send it']) await h.c.ask({ text: yes });
  await tick();
  assert.equal(h.calls.open.length, 0, 'only a click on a brief opens Claude Code');
});

test('V-2: "stop" spoken or typed stops, and never reaches Claude', async () => {
  const h = harness();
  await h.c.ask({ text: 'hello' });
  await tick();
  assert.equal(h.c.state().state, 'speaking');
  const r = await h.c.ask({ text: 'Stop.' });
  assert.equal(r.stopped, true);
  assert.equal(h.calls.kills, 1);
  assert.equal(h.calls.think.length, 1);
  await tick();
  assert.equal(h.c.state().listen_allowed, true);
});

test('V-1: a brief opens only by MAIN-issued id, only as a claude://code/new prefill', async () => {
  const h = harness({ reply: { ...GOOD, brief: BRIEF } });
  const r = await h.c.ask({ text: 'can someone look at why drafts do not save' });
  assert.ok(r.brief_id);
  assert.equal((await h.c.openBrief({ brief_id: 'made-up' })).ok, false);
  assert.equal((await h.c.openBrief({ brief_id: r.brief_id, url: 'https://evil.example' })).ok, true);
  assert.equal(h.calls.open.length, 1);
  assert.ok(h.calls.open[0].startsWith('claude://code/new?q='));
  const text = decodeURIComponent(h.calls.open[0].slice('claude://code/new?q='.length));
  assert.ok(text.includes('**Done when:**') && text.includes('No production deploy'));
});

test('gate 3 through the controller: no listening while George speaks; Stop re-opens only after exit', async () => {
  const h = harness();
  await h.c.ask({ text: 'hello' });
  await tick();
  assert.equal(h.c.listenBegin().granted, false);
  h.c.stop();
  assert.equal(h.calls.kills, 1);
  assert.equal(h.c.state().listen_allowed, false, 'not until the exit is observed');
  await tick();
  assert.equal(h.c.listenBegin().granted, true);
});

test('gate 3 fail-closed: a stop with no observed exit keeps the microphone off', async () => {
  const h = harness({ killHangs: true });
  await h.c.ask({ text: 'hello' });
  await tick();
  h.c.stop();
  for (const fire of h.calls.timers) fire();
  assert.equal(h.c.state().state, 'stop_unconfirmed');
  assert.equal(h.c.listenBegin().granted, false);
  assert.match(h.c.state().note, /listening stays off/);
  h.child().emit('exit', null, 'SIGKILL');
  assert.equal(h.c.listenBegin().granted, true);
});

test('stop during thinking: the answer is shown but not spoken', async () => {
  let release;
  const h = harness();
  const slow = new Promise((r) => { release = r; });
  const orig = h.c;
  // Re-build with a slow thinker.
  const calls = { synth: 0 };
  const c = createTalkController({
    stt: { availability: () => ({ ready: true }), transcribe: async () => ({ ok: true, text: 'x' }) },
    thinker: { keyAvailability: () => ({ ready: true }), think: async () => { await slow; return { ok: true, reply: SHAPE.validateReply(GOOD) }; } },
    speaker: { availability: async () => ({ ready: true }), synthesize: async () => { calls.synth++; return { ok: true, audio: Buffer.from('x') }; }, play: () => new EventEmitter() },
    openExternal: async () => {},
  });
  const pending = c.ask({ text: 'hello' });
  await tick();
  c.stop();
  release();
  const r = await pending;
  assert.equal(r.ok, true);
  assert.equal(r.spoken, 'stopped');
  assert.equal(calls.synth, 0);
  assert.ok(orig);
});

// ---------------------------------------------------------------- V-1 static: Desktop gains no execution power
test('V-1: talk code launches no worker, runs no task, and spawns only the fixed local players', () => {
  const dir = path.join(src, 'talk');
  for (const f of fs.readdirSync(dir)) {
    const code = fs.readFileSync(path.join(dir, f), 'utf8');
    for (const bad of ['ain-delegate', 'submit-task', 'run-work-unit', 'executeRun', 'work-unit-action', 'claude -p', '--dangerously']) {
      assert.equal(code.includes(bad), false, `${f} must not reference ${bad}`);
    }
  }
  const ctl = fs.readFileSync(path.join(dir, 'talk-controller.js'), 'utf8') + fs.readFileSync(path.join(dir, 'talk-ipc.js'), 'utf8');
  assert.equal(/child_process/.test(ctl), false, 'controller and IPC never start processes');
  const speaker = fs.readFileSync(path.join(dir, 'kokoro-speaker.js'), 'utf8');
  assert.match(speaker, /const AFPLAY = '\/usr\/bin\/afplay'/);
});

test('preload: talk forwards only words, audio, listen id and brief id', () => {
  const preload = fs.readFileSync(path.join(src, 'preload.js'), 'utf8');
  const block = /talk: \(verb, payload = \{\}\) => \{[\s\S]*?\n {2}\},/.exec(preload)[0];
  const fields = [...block.matchAll(/req\.(\w+) =/g)].map((m) => m[1]).sort();
  assert.deepEqual(fields, ['brief_id', 'listen_id', 'text', 'wav']);
});

// ---------------------------------------------------------------- local-only ears and voice
test('speech-to-text accepts only 16 kHz mono WAV and strips noise tags', () => {
  const wav = (seconds, rate = 16000, channels = 1) => {
    const n = Math.floor(seconds * rate) * 2, b = Buffer.alloc(44 + n);
    b.write('RIFF', 0); b.write('WAVE', 8); b.writeUInt16LE(1, 20); b.writeUInt16LE(channels, 22); b.writeUInt32LE(rate, 24); b.writeUInt16LE(16, 34);
    return b;
  };
  assert.equal(STT.validateWav(wav(1)).ok, true);
  assert.equal(STT.validateWav(wav(1, 44100)).ok, false);
  assert.equal(STT.validateWav(wav(1, 16000, 2)).ok, false);
  assert.equal(STT.validateWav(wav(0.1)).ok, false);
  assert.equal(STT.validateWav(Buffer.from('nope')).ok, false);
  assert.equal(STT.cleanTranscript(' [BLANK_AUDIO]  hello there [MUSIC] '), 'hello there');
});

test('George\'s voice is bm_george on loopback only', () => {
  assert.equal(VOICE.VOICE, 'bm_george');
  assert.equal(VOICE.kokoroUrl({}), 'http://127.0.0.1:8880');
  assert.equal(VOICE.kokoroUrl({ JARVIS_KOKORO_URL: 'https://tts.example.com' }), null);
  assert.equal(VOICE.kokoroUrl({ JARVIS_KOKORO_URL: 'http://10.0.0.5:8880' }), null);
});

// ---------------------------------------------------------------- Claude thinking
test('no key: JARVIS says so plainly and never calls Claude', async () => {
  let constructed = false;
  class Fake { constructor() { constructed = true; } }
  const r = await THINK.think({ text: 'hi' }, { env: {}, readKeychain: () => null, Anthropic: Fake });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'NO_KEY');
  assert.equal(constructed, false);
  assert.match(r.reason, /Keychain/);
});

test('Claude request: Opus 5.5, structured reply shape, no tools, standing fenced as data, key never returned', async () => {
  let seen; let keySeen;
  class Fake {
    constructor(o) { keySeen = o.apiKey; this.beta = { messages: { create: async (req) => { seen = req; return { model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(GOOD) }] }; } } }; }
  }
  const r = await THINK.think({ text: 'how is the house page', standing: 'STANDING' }, { env: {}, readKeychain: () => 'sk-test-secret', Anthropic: Fake });
  assert.equal(r.ok, true);
  assert.equal(keySeen, 'sk-test-secret');
  assert.equal(JSON.stringify(r).includes('sk-test-secret'), false);
  assert.equal(seen.model, 'claude-opus-5-5');
  assert.deepEqual(seen.output_config.format, { type: 'json_schema', schema: SHAPE.REPLY_SCHEMA });
  assert.equal('tools' in seen, false);
  assert.match(seen.messages.at(-1).content, /<project_standing>\nSTANDING\n<\/project_standing>/);
});

test('project standing leaves out finished work', () => {
  const s = STANDING.summarizeViewModel({ work: { units: [{ title: 'Open thing', state: 'ROUTED' }, { title: 'Old thing', state: 'CLOSED' }] } });
  assert.match(s, /Open thing/);
  assert.equal(s.includes('Old thing'), false);
});

test('mic capture uses an AudioWorklet, never the APIs that crashed the window', () => {
  // Founder witness 2026-12-01: holding Talk turned the whole window black.
  // Reproduced in isolation: ScriptProcessorNode and decodeAudioData segfault the
  // renderer on Electron 28 / macOS; AudioWorklet captures cleanly.
  const src = path.join(here, '..', 'src');
  const renderer = fs.readFileSync(path.join(src, 'talk-renderer.js'), 'utf8');
  assert.equal(/createScriptProcessor\s*\(/.test(renderer), false);
  assert.equal(/decodeAudioData\s*\(/.test(renderer), false);
  assert.match(renderer, /audioWorklet\.addModule\('talk-capture-worklet\.js'\)/);
  assert.equal(/proc\.connect\(\s*ctx\.destination/.test(renderer), false, 'the mic must never be played back');
  const worklet = fs.readFileSync(path.join(src, 'talk-capture-worklet.js'), 'utf8');
  assert.match(worklet, /registerProcessor\('jarvis-talk-capture'/);
  assert.equal(/fetch|XMLHttpRequest|WebSocket|importScripts/.test(worklet), false);
});

test('project standing names every lane and pulls in entries the question is about', () => {
  // Founder witness 2026-12-01: asked about Writer's Studio, JARVIS said its notes did
  // not mention it, because only the first 9000 characters of the log were sent.
  const fake = fs.mkdtempSync(path.join(os.tmpdir(), 'standing-'));
  fs.mkdirSync(path.join(fake, 'docs'));
  const filler = 'x'.repeat(12000);
  const log = [
    '# Priority thread log', '',
    `- **2026-11-30 — Practitioner Wisdom Field · ruling taken.** ${filler}`,
    `- **2026-11-29 — Journal Day / Dream choice · merged.** ${filler}`,
    '- **2026-11-17 — Writer’s Studio relational architecture steps 4–5 · built dark.** WS-DETAIL-MARKER',
    '- **2026-11-13 — Divination Studio: Ask MAIA · ruling taken.** DIV-DETAIL-MARKER',
  ].join('\n');
  fs.writeFileSync(path.join(fake, 'docs', 'PRIORITY_THREAD_LOG.md'), log);
  const s = STANDING.composeStanding({ vm: { work: { units: [] } }, root: fake, question: "I'd like to check on the writer's studio" });
  assert.match(s, /- 2026-11-17 \[BUILT, NOT LIVE\] Writer’s Studio relational architecture/, 'lane index lists an old lane with its status');
  assert.match(s, /- 2026-11-13 \[STATUS NOT CLEAR FROM THE LOG\] Divination Studio/);
  assert.match(s, /WS-DETAIL-MARKER/, 'the matching entry is sent in full');
  assert.equal(s.includes('DIV-DETAIL-MARKER'), false, 'a weaker match is not sent in full');
  const none = STANDING.composeStanding({ vm: {}, root: fake, question: 'hello there' });
  assert.equal(none.includes('Full log entries that match'), false);
  assert.match(none, /Writer’s Studio/, 'the index is always present');
  fs.rmSync(fake, { recursive: true, force: true });
});

test('the question reaches the standing builder', async () => {
  let asked;
  const { c } = harness({ getStanding: async (q) => { asked = q; return ''; } });
  await c.ask({ text: 'Where is Writers Studio?' });
  assert.equal(asked, 'Where is Writers Studio?');
});

test('lane status is read only from the entry\'s own words, and nothing is called live without saying so', () => {
  assert.equal(STANDING.statusOf('Journal choice · MERGED, DEPLOYED (production `abc`)'), 'LIVE');
  assert.equal(STANDING.statusOf('Bloom remedy · MERGED, DEPLOYED, PRODUCTION-WITNESSED'), 'LIVE');
  assert.equal(STANDING.statusOf('Door · #2440 MERGED + DEPLOYED · ⛔ #2441 grant merged, NOT deployed'), 'STATUS NOT CLEAR FROM THE LOG');
  assert.equal(STANDING.statusOf('Free Studio step A · built dark, PR for founder review · ⛔ not merged'), 'BUILT, NOT LIVE');
  assert.equal(STANDING.statusOf('Phase 1 · MERGED · production unchanged'), 'STATUS NOT CLEAR FROM THE LOG');
  assert.equal(STANDING.statusOf('Studio rulings · MERGED'), 'MERGED, NOT SHOWN DEPLOYED');
  assert.equal(STANDING.statusOf('Free Studio plan · ⭐ FOUNDER RULING TAKEN · docs only · ⛔ nothing built'), 'PLANNED ONLY');
  assert.equal(STANDING.statusOf('Census rulings · owner record only'), 'STATUS NOT CLEAR FROM THE LOG');
});

test('standing is stamped with the checkout commit and lists canon by title only', () => {
  const fake = fs.mkdtempSync(path.join(os.tmpdir(), 'standing-git-'));
  const sha = 'a'.repeat(40);
  // a worktree-style checkout: .git is a file pointing at a gitdir on a branch ref
  const gitdir = path.join(fake, 'gd'); const common = path.join(fake, 'common');
  fs.mkdirSync(path.join(common, 'refs', 'heads'), { recursive: true }); fs.mkdirSync(gitdir);
  fs.writeFileSync(path.join(fake, '.git'), `gitdir: ${gitdir}\n`);
  fs.writeFileSync(path.join(gitdir, 'HEAD'), 'ref: refs/heads/main\n');
  fs.writeFileSync(path.join(gitdir, 'commondir'), '../common\n');
  fs.writeFileSync(path.join(common, 'refs', 'heads', 'main'), `${sha}\n`);
  fs.mkdirSync(path.join(fake, 'docs', 'canon'), { recursive: true });
  fs.writeFileSync(path.join(fake, 'docs', 'canon', 'MAIA_OATH.md'), '# The MAIA Oath\nSECRET-BODY-MARKER');
  fs.writeFileSync(path.join(fake, 'docs', 'PRIORITY_THREAD_LOG.md'), '- **2026-11-30 — Lane X · docs only.** body');
  assert.equal(STANDING.checkoutSha(fake), sha);
  const s = STANDING.composeStanding({ vm: {}, root: fake, question: 'x' });
  assert.match(s.split('\n')[0], new RegExp(`at commit ${sha.slice(0, 9)}; the priority thread log is dated 2026-11-30 to 2026-11-30`));
  assert.match(s, /Only LIVE means members can use it now/);
  assert.match(s, /- The MAIA Oath/);
  assert.equal(s.includes('SECRET-BODY-MARKER'), false, 'canon content is never included');
  fs.writeFileSync(path.join(gitdir, 'HEAD'), `${'b'.repeat(40)}\n`);
  assert.equal(STANDING.checkoutSha(fake), 'b'.repeat(40), 'detached HEAD');
  fs.rmSync(fake, { recursive: true, force: true });
});

test('the system prompt tells JARVIS what each status means and never to call a plan live', () => {
  const p = SHAPE.systemPrompt();
  assert.match(p, /only an entry marked LIVE is something members can use now/);
  assert.match(p, /PLANNED ONLY means nothing is built/);
});
