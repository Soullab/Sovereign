// Stage 1 of the JARVIS Desktop UI/UX roadmap (2026-12-08): trustworthy awareness.
// Each test names the misleading behaviour it rules out; each fails on the
// build before Stage 1 (option clicks sent "I choose: …", the work list was cut
// at 40 items, decisions were cut at 40, the footer showed the pinned snapshot).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, '..', 'src');
const { createSharedWork } = require(path.join(src, 'talk', 'shared-work.js'));
const SHAPE = require(path.join(src, 'talk', 'reply-shape.js'));
const { createTalkController } = require(path.join(src, 'talk', 'talk-controller.js'));
const LIB = require(path.join(src, 'talk', 'brief-library.js'));
const LS = require(path.join(src, 'talk', 'brief-library-store.js'));
const STANDING = require(path.join(src, 'talk', 'project-standing.js'));

const tick = () => new Promise((r) => setImmediate(r));
function workDir(lines, decisions = []) {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-s1-')), 'work');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(dir, 'now.md'), lines.map((l) => `- ${l}\n`).join(''), { mode: 0o600 });
  if (decisions.length) fs.writeFileSync(path.join(dir, 'decisions.md'), decisions.map((l) => `- ${l}\n`).join(''), { mode: 0o600 });
  return dir;
}
// 49 items, as on 2026-12-08: the two that need Kelly sit at 43 and 49.
const LIST = Array.from({ length: 49 }, (_, i) => {
  if (i === 42) return '[needs you] Walk the typing zoom fix on your phone';
  if (i === 46) return '[ready] Review: the open safety change for the crisis checks';
  if (i === 48) return "[needs you] Writer's Studio launch step 2: security holds";
  if (i === 45) return '[done] (was [needs you]) Merge the zoom fix';
  return `[done] Earlier piece of work number ${i + 1}`;
});

test('Stage 1: the whole work list is read, so nothing that needs Kelly is hidden past item 40', () => {
  const w = createSharedWork(workDir(LIST)).read();
  assert.equal(w.now.length, 49, 'every item, not the first 40');
  assert.equal(w.items.length, 49);
  assert.ok(w.now.some((x) => /security holds/.test(x)), 'item 49, the security hold that needs Kelly, is read');
  assert.equal(w.needs_you, 2, 'two items need Kelly; a done item that once did is not counted');
  assert.equal(w.security, 2, 'the security and the safety item are counted');
  assert.deepEqual(w.cut, { now: false, decisions: false });
  assert.match(String(w.updated), /^\d{4}-\d{2}-\d{2}T/, 'the list carries the time it was last updated');
  assert.equal(w.now[0], LIST[0], 'the list keeps its own order');
});

test('Stage 1: a work list longer than Desktop reads says so instead of looking complete', () => {
  const long = Array.from({ length: 900 }, (_, i) => `[done] ${'A long finished item. '.repeat(4)} ${i}`);
  const w = createSharedWork(workDir(long)).read();
  assert.equal(w.cut.now, true);
  assert.ok(w.now.length < 900);
});

test('Stage 1: the Akashic no longer calls a 45-item list "may be cut"; only a really cut list is', () => {
  const lib = LIB.createBriefLibrary({ store: LS.memoryBriefLibraryStore() });
  const many = Array.from({ length: 45 }, (_, i) => `[done] Other piece of work number ${i}`);
  assert.equal(lib.list(createSharedWork(workDir(many)).read()).list_may_be_cut, false);
  const long = Array.from({ length: 900 }, (_, i) => `[done] ${'A long finished item. '.repeat(4)} ${i}`);
  assert.equal(lib.list(createSharedWork(workDir(long)).read()).list_may_be_cut, true);
});

test('Stage 1: JARVIS thinks with every kept decision and is told never to ask one again', async () => {
  const decisions = Array.from({ length: 45 }, (_, i) => `2026-12-0${(i % 8) + 1} · Decision number ${i + 1}.`);
  let standing = '';
  const c = createTalkController({
    stt: { availability: () => ({ ready: true }), transcribe: async () => ({ ok: true, text: '' }) },
    thinker: {
      keyAvailability: () => ({ ready: true }),
      think: async (req) => { standing = req.standing; return { ok: true, reply: SHAPE.validateReply({ answer: 'ok', options: [], brief: null, decision: null }) }; },
    },
    speaker: { availability: async () => ({ ready: true }), synthesize: async () => ({ ok: false, reason: 'quiet' }), play: () => null },
    getStanding: async () => 'standing',
    openExternal: async () => {}, setTimeout: () => 0,
    shared: createSharedWork(workDir(LIST, decisions)),
  });
  await c.ask({ text: 'Where are we?' });
  for (let i = 0; i < 5; i += 1) await tick();
  assert.match(standing, /Decision number 1\./, 'the oldest decision is still there (it was cut at 40 before)');
  assert.match(standing, /Decision number 45\./);
  assert.match(standing, /Never ask Kelly to make any of these again/);
  assert.match(standing, /security holds/, 'the 49th item reaches JARVIS too');
  assert.match(fs.readFileSync(path.join(src, 'talk', 'reply-shape.js'), 'utf8'), /Never offer a choice Kelly has already made/);
});

test('Stage 1: the older Work Units and the project log reach JARVIS labelled as history, with their date', () => {
  const vm = { work: { units: [{ title: 'Old unit', state: 'OPEN', last_event: '2026-12-01T08:30:00Z · A→B', needs_founder: [{ what: 'decide X' }] }] } };
  const text = STANDING.composeStanding({ vm, root: null, question: 'where are we' });
  assert.match(text, /HISTORY, not today: the older Work Unit records \(last changed 2026-12-01\)/);
  assert.doesNotMatch(text, /What is open in the JARVIS workspace now/);
});

test('Stage 1: clicking an option only fills the message box; nothing is sent or decided', async (t) => {
  let JSDOM;
  try { ({ JSDOM } = require('jsdom')); } catch { t.skip('jsdom is not installed here'); return; }
  const sent = [];
  const dom = new JSDOM('<!doctype html><div id="talkPanel"></div>', { runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  w.HTMLElement.prototype.scrollIntoView = () => {};
  const reply = SHAPE.validateReply({ answer: 'Two ways to go.', options: [{ label: 'Go with the calm version', detail: 'Recommended.' }, { label: 'Wait', detail: 'Later.' }], brief: null, decision: null });
  w.jarvis = {
    talk: async (verb, req) => {
      if (verb === 'ask') { sent.push(req); return { ok: true }; }
      return ({
        availability: { ears: { ready: true }, mind: { ready: true }, voice: { ready: true } },
        conversation: { turns: [{ who: 'kelly', text: 'What now?' }, { who: 'jarvis', reply }] },
        work: { now: LIST, decisions: [], items: LIST.map((x, i) => ({ id: `w${String(i).padStart(16, '0')}`, text: x, resolvable: false })), needs_you: 2, security: 2, updated: new Date().toISOString(), cut: { now: false }, status: { now: 'ok', decisions: 'ok' } },
        state: { state: 'idle', listen_allowed: true, speech_alive: false, note: null },
      })[verb] ?? null;
    },
    onTalkState: () => {},
  };
  w.eval(fs.readFileSync(path.join(src, 'talk-renderer.js'), 'utf8'));
  w.JarvisTalk.mount();
  for (let i = 0; i < 10; i += 1) await tick();
  const doc = w.document;
  assert.match(doc.querySelector('.talkOptions').textContent, /Nothing is decided by clicking/);
  doc.querySelector('[data-talk="choose"]').click();
  for (let i = 0; i < 5; i += 1) await tick();
  assert.deepEqual(sent, [], 'nothing is sent by the click');
  assert.equal(doc.getElementById('talkTyped').value, 'Go with the calm version', 'the words wait in the message box');
  assert.doesNotMatch(doc.body.textContent, /I choose:/);
  const summary = doc.querySelector('details.talkWork summary').textContent;
  assert.match(summary, /49 items/);
  assert.match(summary, /2 need you/);
  assert.match(summary, /updated today/);
  dom.window.close();
});

test('Stage 1: the footer names the running build, never the pinned snapshot\'s detached head', () => {
  const r = fs.readFileSync(path.join(src, 'founder-workspace-renderer.js'), 'utf8');
  const rail = r.slice(r.indexOf('function renderRail()'), r.indexOf('function setBadge'));
  assert.match(rail, /app_build_sha/);
  assert.doesNotMatch(rail, /w\.branch|w\.head|observed_against/, 'no branch or head of the bound snapshot');
  for (const view of ['Today · Kelly', 'Monitor · what needs watching', 'System · accountability']) {
    const at = r.indexOf(view);
    assert.ok(at > 0 && /historyNote\(/.test(r.slice(at, at + 200)), `${view} says it is history`);
  }
});
