// Show-ready cockpit (2026-12-09): Presentation mode, rooms, the System
// panel and the voice's real state. Kelly will show JARVIS to the new team;
// these tests hold that nothing private can reach the screen or the voice
// while presenting, and that no room section is ever filled in.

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
const M = require(path.join(src, 'cockpit-model.js'));
const SHAPE = require(path.join(src, 'talk', 'reply-shape.js'));
const { createSharedWork } = require(path.join(src, 'talk', 'shared-work.js'));
const { createTalkController } = require(path.join(src, 'talk', 'talk-controller.js'));
const tick = () => new Promise((r) => setImmediate(r));

const SECRET = 'two serious security holds are open on the live sign-up page';
const LIST = [
  "[done] Writer's Studio standing as of 2026-12-08 19:00Z, from #1938 — result: direction adopted, two-writer beta; credential rotation done; release hold stands",
  '[done] Dream Team standing as of 2026-12-08 19:00Z, from #1913 and GitHub — result: #2570 merged 17:08Z',
  `[needs you] Writer's Studio launch step 2: ${SECRET}`,
  '[needs you] Walk the typing zoom fix on your phone',
  '[running] Tess Miller, Astrology Studio founder tester — invitation sent from the founder email',
  "[in review] Writer's Studio library sign-in fix — PR #2601 open",
  '[done] Creative accompaniment guidance — result: adopted with your yes',
  '[done] Restore drill on the main server — result: backup verified',
  '[live] Astrology Studio deploy — live, version 5c0cde926',
];
// The decisions record keeps the newest last.
const DECISIONS = [
  "2026-12-06 · Writer's Studio: rotate the credentials before the beta.",
  '2026-12-07 · Unrelated: keep the BETA badge off.',
  "2026-12-08 · Writer's Studio creative accompaniment: adopt the seven principles as the beta's listening guide.",
];
function workDir(lines, decisions = []) {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-sr-')), 'work');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(dir, 'now.md'), lines.map((l) => `- ${l}\n`).join(''), { mode: 0o600 });
  if (decisions.length) fs.writeFileSync(path.join(dir, 'decisions.md'), decisions.map((l) => `- ${l}\n`).join(''), { mode: 0o600 });
  return dir;
}
const readWork = () => {
  const w = createSharedWork(workDir(LIST, DECISIONS)).read();
  return { ...w, items: w.items.map((i) => ({ id: i.id, text: i.text, resolvable: false })) };
};

test('presentation model: no needs-you list, no work in motion, nothing private or engineering', () => {
  const m = M.present(M.build(readWork()));
  assert.deepEqual(m.needs, []);
  assert.deepEqual(m.care, []);
  assert.deepEqual(m.done.map((x) => x.title), ['Creative accompaniment guidance'], 'the restore drill and the deploy hash are kept off');
  const ws = m.rooms.find((r) => r.name === "Writer's Studio");
  assert.match(ws.summary, /two-writer beta/);
  assert.doesNotMatch(ws.summary, /credential/, 'a private clause is dropped whole');
  assert.equal(m.rooms.find((r) => r.name === 'Dream Team').withheld, true, 'a standing with nothing showable is withheld, not trimmed to nonsense');
  assert.doesNotMatch(JSON.stringify(m), /security holds|Tess|tester|#19\d\d|5c0cde926/);
});

test('rooms: built only from the work list and decisions; sections without a source say not yet', () => {
  const r = M.room(readWork(), "Writer's Studio");
  assert.equal(r.as_of, '2026-12-08 19:00Z');
  assert.deepEqual(r.active.map((x) => x.state), ['needs you', 'in review']);
  assert.equal(r.decisions.length, 2, 'only decisions that name the project');
  assert.match(r.decisions[0], /^2026-12-08/, 'newest first');
  for (const k of ['vision', 'roadmap', 'library', 'people', 'milestone']) assert.equal(r[k], null, `${k} is never invented`);
  const shown = M.room(readWork(), "Writer's Studio", true);
  assert.deepEqual(shown.active, [], 'nothing private or engineering from active work while presenting');
  assert.deepEqual(shown.decisions.map((d) => /credentials/.test(d)), [false]);
  assert.equal(M.room(readWork(), 'No such project'), null);
});

async function mount(t) {
  let JSDOM;
  try { ({ JSDOM } = require('jsdom')); } catch { t.skip('jsdom is not installed here'); return null; }
  const asked = [];
  const dom = new JSDOM('<!doctype html><main id="main"><div id="cockpitRoot"></div></main>', { runScripts: 'outside-only', pretendToBeVisual: true, url: 'http://localhost/' });
  const w = dom.window;
  w.HTMLElement.prototype.scrollIntoView = () => {};
  const work = readWork();
  let stateCb = null;
  w.jarvis = {
    talk: async (verb, req) => {
      if (verb === 'ask') { asked.push(req); return { ok: true }; }
      return ({
        availability: { ears: { ready: true }, mind: { ready: true }, voice: { ready: true } },
        conversation: { turns: [{ who: 'kelly', text: `Earlier: ${SECRET}` }, { who: 'jarvis', reply: { answer: `Yes, ${SECRET}.`, options: [], brief: null, decision: null } }] },
        work,
        state: { state: 'idle', listen_allowed: true, speech_alive: false, note: null },
      })[verb] ?? null;
    },
    onTalkState: (cb) => { stateCb = cb; },
  };
  for (const f of ['talk-renderer.js', 'cockpit-model.js', 'cockpit-renderer.js']) w.eval(fs.readFileSync(path.join(src, f), 'utf8'));
  w.JarvisCockpit.mount({ build: 'a9bdda22e' });
  for (let i = 0; i < 12; i += 1) await tick();
  return { dom, doc: w.document, asked, state: (s) => stateCb && stateCb(s) };
}

test('Presentation mode on screen: off by default; once on, no private text anywhere in the page, earlier conversation included', async (t) => {
  const m = await mount(t);
  if (!m) return;
  const { doc, dom, asked } = m;
  assert.match(doc.body.textContent, /security holds/, 'Kelly sees everything by default');
  assert.equal(doc.querySelector('[data-cockpit="present"]').getAttribute('aria-pressed'), 'false');
  doc.querySelector('[data-cockpit="present"]').click();
  for (let i = 0; i < 4; i += 1) await tick();
  const all = doc.documentElement.outerHTML;
  assert.doesNotMatch(all, /security holds|Tess|tester|sign-up|credential/i, 'no private text in the page, not even hidden');
  assert.match(doc.body.textContent, /earlier conversation is kept off screen/i);
  assert.equal(doc.querySelector('.ck-needs'), null);
  assert.equal(doc.querySelector('[data-view="library"]'), null, 'no way into views that are not filtered');
  // A question asked while presenting tells JARVIS so.
  doc.getElementById('talkTyped').value = 'Tell the team where we are';
  doc.getElementById('talkTyped').dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  for (let i = 0; i < 6; i += 1) await tick();
  assert.equal(asked.at(-1)?.presentation, true);
  // Entering a room while presenting keeps the same rule.
  doc.querySelector('[data-cockpit-room="Writer\'s Studio"]').click();
  assert.match(doc.querySelector('.ck-crumb').textContent, /Your world/);
  assert.doesNotMatch(doc.documentElement.outerHTML, /security holds|credential|#2601/i);
  dom.window.close();
});

test('controller: while presenting, JARVIS sees nothing private, none of the earlier conversation, and a private reply is neither shown nor spoken', async () => {
  let seen = null;
  let spoken = '';
  let answer = 'Writer\'s Studio is in its two-writer beta.';
  const c = createTalkController({
    stt: { availability: () => ({ ready: true }), transcribe: async () => ({ ok: true, text: '' }) },
    thinker: {
      keyAvailability: () => ({ ready: true }),
      think: async (req) => { seen = req; return { ok: true, reply: SHAPE.validateReply({ answer, options: [], brief: null, decision: null }) }; },
    },
    speaker: { availability: async () => ({ ready: true }), synthesize: async (text) => { spoken = text; return { ok: false, reason: 'quiet' }; }, play: () => null },
    getStanding: async () => `owner record: ${SECRET}`,
    openExternal: async () => {}, setTimeout: () => 0,
    shared: createSharedWork(workDir(LIST, DECISIONS)),
  });
  await c.ask({ text: `Before the team arrives: ${SECRET}?` });
  await c.ask({ text: 'Where are we?', presentation: true });
  for (let i = 0; i < 5; i += 1) await tick();
  assert.match(seen.standing, /PRESENTATION MODE/);
  assert.doesNotMatch(seen.standing, /security holds|owner record|Tess|credential rotation/);
  assert.equal(seen.history.length, 0, 'the conversation from before presenting is not given to JARVIS');
  answer = `There are ${SECRET}.`;
  const r = await c.ask({ text: 'Anything risky?', presentation: true });
  for (let i = 0; i < 5; i += 1) await tick();
  assert.doesNotMatch(r.reply.answer, /security/);
  assert.match(r.reply.answer, /keep it for when we're not presenting/);
  assert.doesNotMatch(spoken, /security/, 'the voice never says it');
  // Off again: Kelly's own view is whole.
  await c.ask({ text: 'And now just us?' });
  assert.match(seen.standing, /security holds/);
});

test('System panel and voice: the build is one click away; the orb shows only a real state', async (t) => {
  const m = await mount(t);
  if (!m) return;
  const { doc, dom } = m;
  assert.equal(doc.querySelector('.ck-system'), null);
  assert.doesNotMatch(doc.querySelector('.ck-main').textContent, /a9bdda22e/);
  doc.querySelector('[data-cockpit="system"]').click();
  assert.match(doc.querySelector('.ck-system').textContent, /a9bdda22e/);
  const orb = () => doc.querySelector('.ck-orb').className.trim();
  assert.equal(orb(), 'ck-orb', 'idle: the orb shows nothing');
  m.state({ state: 'speaking', listen_allowed: false, speech_alive: true, note: null });
  for (let i = 0; i < 4; i += 1) await tick();
  assert.equal(orb(), 'ck-orb speaking');
  assert.equal(doc.querySelector('.ck-voice').textContent, 'speaking');
  dom.window.close();
});

test('family tokens: one tokens file, loaded before the cockpit; amber appears only for attention', () => {
  const html = fs.readFileSync(path.join(src, 'founder-workspace.html'), 'utf8');
  assert.ok(html.indexOf('soullab-tokens.css') > -1 && html.indexOf('soullab-tokens.css') < html.indexOf('cockpit.css'));
  const css = fs.readFileSync(path.join(src, 'cockpit.css'), 'utf8');
  assert.doesNotMatch(css, /text-shadow|ck-scan|ck-rain/, 'no glow, scanlines or rain');
  const attentionUses = [...css.matchAll(/([^{}]+)\{[^}]*var\(--attention\)/g)].map((x) => x[1].trim());
  for (const sel of attentionUses) assert.match(sel, /needs|needList|ck-btn|ck-warn|talkMic\.on|talkListening|callout|orb\.listening|^\.cockpit\.dune|^\.cockpit\{/, `amber only for attention: ${sel}`);
});

test('founder fixes 2026-12-09: New chat is always in view; a redraw keeps the reading place; a hand-off says sent, not opened', async (t) => {
  const m = await mount(t);
  if (!m) return;
  const { doc, dom } = m;
  t.after(() => dom.window.close());
  // New chat sits in the conversation header, outside the scrolling thread, and is the same Start over action.
  const nc = doc.querySelector('.ck-talk header [data-talk="forget"]');
  assert.ok(nc, 'New chat is in the header');
  assert.equal(nc.textContent.trim(), 'New chat');
  assert.equal(doc.querySelector('.workTurns [data-talk="forget"]'), null, 'not inside the scrolling thread');
  // A redraw (here, a voice state change) keeps the thread where Kelly was reading.
  const turns = () => doc.querySelector('.workTurns');
  const store = new WeakMap();
  Object.defineProperty(dom.window.HTMLElement.prototype, 'scrollTop', { configurable: true, get() { return store.get(this) || 0; }, set(v) { store.set(this, v); } });
  turns().scrollTop = 137;
  const before = turns();
  m.state({ state: 'speaking', listen_allowed: false, speech_alive: true, note: null });
  for (let i = 0; i < 4; i += 1) await tick();
  assert.notEqual(turns(), before, 'the thread was redrawn');
  assert.equal(turns().scrollTop, 137, 'and kept its place');
  // A work-list refresh redraws the cockpit, which takes the conversation off
  // the page and back. A browser resets a moved box's scroll; imitate that here.
  const P = dom.window.Element.prototype; const orig = P.replaceWith;
  P.replaceWith = function (...n) { orig.apply(this, n); for (const x of n) if (x.querySelectorAll) for (const d of x.querySelectorAll('*')) store.delete(d); };
  turns().scrollTop = 222;
  await dom.window.JarvisTalk.refreshWork();
  for (let i = 0; i < 6; i += 1) await tick();
  assert.equal(turns().scrollTop, 222, 'a work refresh keeps the place too');
  P.replaceWith = orig;
  // The hand-off wording claims only what is known.
  const tr = fs.readFileSync(path.join(src, 'talk-renderer.js'), 'utf8');
  assert.doesNotMatch(tr, /Opened in Claude Code/);
  assert.match(tr, /Sent to Claude Code\.<\/b> If no new box appeared there, click Open in Claude Code again\./);
  assert.match(tr, /Resolve again/);
});
