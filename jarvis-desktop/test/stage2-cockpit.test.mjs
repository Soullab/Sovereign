// Stage 2 of the JARVIS Desktop UI/UX roadmap (2026-12-08): the cockpit.
// Founder direction: "Keep the design. Make it real." These tests hold the
// cockpit to the truth: it reads only the shared work list, never hides what
// needs Kelly, never shows invented progress, and never reassures when it
// cannot see.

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
const { createSharedWork } = require(path.join(src, 'talk', 'shared-work.js'));
const tick = () => new Promise((r) => setImmediate(r));

const LIST = [
  "[done] Writer's Studio standing as of 2026-12-08 19:00Z, from #1938 — result: direction adopted, two-writer beta; release hold stands",
  '[done] Dream Team standing as of 2026-12-08 19:00Z, from #1913 and GitHub — result: #2570 admitted; #2598 open',
  "[done] Writer's Studio standing as of 2026-12-07 10:00Z, from #1938 — result: older standing",
  '[needs you] Walk the typing zoom fix on your phone — live now, not yet felt',
  '[running] #1793 restore integrity — assigned 12-08',
  '[in review] Automatic team invitations — PR #2620 open for your review',
  '[done] Creative accompaniment guidance — result: adopted with your yes',
  '[live] BETA badge off everywhere — live 2026-12-07',
  '[ready] Fix: small buttons in Astrology Studio',
  ...Array.from({ length: 40 }, (_, i) => `[done] Earlier piece ${i + 1} — result: finished`),
  "[needs you] Writer's Studio launch step 2: security holds rechecked — 2 serious open",
];
function workDir(lines) {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-s2-')), 'work');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(dir, 'now.md'), lines.map((l) => `- ${l}\n`).join(''), { mode: 0o600 });
  return dir;
}

test('cockpit model: built only from the work list; every item that needs Kelly, including item 50', () => {
  const m = M.build(createSharedWork(workDir(LIST)).read());
  assert.equal(m.status, 'ok');
  assert.equal(m.needs.length, 2, 'both needs-you items, the last one at position 50');
  assert.equal(m.needs[1].security, true, 'the security hold is marked');
  assert.deepEqual(m.care.map((x) => x.state), ['running', 'in review']);
  assert.ok(m.done.some((x) => x.state === 'live'));
  assert.equal(m.done.some((x) => /standing as of/.test(x.text)), false, 'standing items are rooms, not accomplishments');
});

test('cockpit model: projects as rooms from their dated standing, newest per project, with no invented progress', () => {
  const m = M.build(createSharedWork(workDir(LIST)).read());
  assert.deepEqual(m.rooms.map((r) => r.name), ["Writer's Studio", 'Dream Team']);
  assert.equal(m.rooms[0].as_of, '2026-12-08 19:00Z', 'the newest standing wins');
  assert.equal(m.rooms[0].source, '#1938');
  for (const r of m.rooms) {
    assert.deepEqual(Object.keys(r).sort(), ['as_of', 'id', 'name', 'source', 'summary'], 'no percentage, milestone track or session count exists in the model');
  }
});

test('cockpit headline: never reassuring when the list cannot be read', () => {
  assert.match(M.headline(M.build({ status: { now: 'unreadable' } })), /can't read the work list.*not the same as nothing/);
  assert.match(M.headline(M.build({ status: { now: 'missing' } })), /no work list yet/);
  assert.equal(M.headline(M.build(createSharedWork(workDir(LIST)).read())), '2 things need you. 2 pieces of work are moving.');
});

test('cockpit rhythm: warm by day, Noir by night, cooler in winter, quieter at the weekend; fixed themes stay fixed', () => {
  const winterTueEvening = new Date(2026, 11, 8, 19, 0);
  const summerSatNoon = new Date(2026, 6, 11, 12, 0);
  assert.equal(M.rhythm('auto', winterTueEvening).theme, 'dusk');
  assert.equal(M.rhythm('auto', new Date(2026, 11, 8, 22, 0)).theme, 'noir');
  assert.equal(M.rhythm('auto', winterTueEvening).warmth, -14);
  const sat = M.rhythm('auto', summerSatNoon);
  assert.equal(sat.theme, 'dusk'); assert.equal(sat.weekend, true); assert.equal(sat.warmth, 10);
  assert.equal(M.rhythm('noir', summerSatNoon).theme, 'noir');
  assert.equal(M.rhythm('dune', winterTueEvening).caption, 'Presence · chosen');
});

test('cockpit rhythm (Kelly, 12-10): Auto never shows bright Presence; Dune from dawn to evening, Clarity at night', () => {
  const at = (h) => M.rhythm('auto', new Date(2026, 11, 10, h, 0));
  for (let h = 0; h < 24; h++) assert.notEqual(at(h).theme, 'dune', `hour ${h} must not be Presence`);
  assert.equal(at(7).theme, 'dusk'); assert.equal(at(7).part, 'dawn');
  assert.equal(at(13).theme, 'dusk'); assert.equal(at(13).part, 'day');
  assert.equal(at(19).theme, 'dusk'); assert.equal(at(19).part, 'evening');
  assert.equal(at(23).theme, 'noir'); assert.equal(at(3).theme, 'noir');
  assert.equal(M.rhythm('dusk', new Date(2026, 11, 10, 23, 0)).theme, 'dusk');
  assert.equal(M.rhythm('dusk', new Date(2026, 11, 10, 23, 0)).caption, 'Dune · chosen');
  assert.equal(M.rhythm('dune', new Date(2026, 11, 10, 13, 0)).theme, 'dune');
  assert.equal(M.rhythm('bogus', new Date(2026, 11, 10, 13, 0)).theme, 'noir');
});

async function mountCockpit(t, work) {
  let JSDOM;
  try { ({ JSDOM } = require('jsdom')); } catch { t.skip('jsdom is not installed here'); return null; }
  const sent = [];
  const dom = new JSDOM('<!doctype html><main id="main"><div id="cockpitRoot"></div></main>', { runScripts: 'outside-only', pretendToBeVisual: true, url: 'http://localhost/' });
  const w = dom.window;
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.jarvis = {
    talk: async (verb, req) => {
      if (verb === 'ask') { sent.push(req); return { ok: true }; }
      return ({
        availability: { ears: { ready: true }, mind: { ready: true }, voice: { ready: true } },
        conversation: { turns: [] },
        work,
        state: { state: 'idle', listen_allowed: true, speech_alive: false, note: null },
      })[verb] ?? null;
    },
    onTalkState: () => {},
  };
  for (const f of ['talk-renderer.js', 'cockpit-model.js', 'cockpit-renderer.js']) w.eval(fs.readFileSync(path.join(src, f), 'utf8'));
  w.JarvisCockpit.mount({ build: '60673178d' });
  for (let i = 0; i < 12; i += 1) await tick();
  return { dom, doc: w.document, sent };
}

test('cockpit view: real data, every needs-you item shown, the conversation with its input, no faked instruments', async (t) => {
  const read = createSharedWork(workDir(LIST)).read();
  const work = { ...read, items: read.items.map((i) => ({ id: i.id, text: i.text, resolvable: false })) };
  const m = await mountCockpit(t, work);
  if (!m) return;
  const { doc, dom, sent } = m;
  assert.match(doc.querySelector('.ck-sub').textContent, /2 things need you/);
  const needs = [...doc.querySelectorAll('.ck-needList li')].map((li) => li.textContent);
  assert.equal(needs.length, 2);
  assert.match(needs[1], /SECURITY/);
  assert.equal(doc.querySelectorAll('.ck-room').length, 2);
  assert.ok(doc.querySelector('#talkPanel .talkComposer textarea'), 'the conversation input is in the cockpit');
  assert.equal(doc.querySelector('.cockpit .talkWork'), null, 'the work list is not repeated inside the conversation');
  assert.equal(doc.querySelector('.ring, .track, .scene'), null, 'no progress ring, milestone track or Modes row');
  assert.doesNotMatch(doc.body.textContent, /SESSIONS WATCHED|LISTENING|OWNER RECORDS/, 'no instrument without a source');
  assert.equal(doc.querySelector('.ck-system'), null, 'engineering detail is not on the primary view');
  assert.doesNotMatch(doc.querySelector('.ck-main').textContent, /60673178d/);
  doc.querySelector('[data-cockpit="system"]').click();
  assert.match(doc.querySelector('.ck-system').textContent, /60673178d/, 'the build is one click away, in System');
  // "Talk it through" only fills the message box.
  doc.querySelector('[data-cockpit="ask-needs"]').click();
  for (let i = 0; i < 4; i += 1) await tick();
  assert.deepEqual(sent, []);
  assert.match(doc.getElementById('talkTyped').value, /What needs me/);
  // The theme control works and is remembered.
  doc.querySelector('[data-cockpit-theme="dune"]').click();
  assert.ok(doc.querySelector('.cockpit').classList.contains('dune'));
  assert.equal(dom.window.localStorage.getItem('jarvis.cockpit.theme'), 'dune');
  doc.querySelector('[data-cockpit-theme="dusk"]').click();
  const ck = doc.querySelector('.cockpit');
  assert.ok(ck.classList.contains('dusk') && !ck.classList.contains('dune'));
  assert.ok(doc.querySelector('.ck-atm.dusk'));
  assert.equal(doc.querySelector('[data-cockpit-theme="dusk"]').textContent, 'Dune');
  assert.equal(dom.window.localStorage.getItem('jarvis.cockpit.theme'), 'dusk');
  dom.window.close();
});

test('cockpit view: an unreadable list is never shown as calm', async (t) => {
  const m = await mountCockpit(t, { now: [], decisions: [], items: [], status: { now: 'unreadable', decisions: 'unreadable' } });
  if (!m) return;
  const text = m.doc.querySelector('.cockpit').textContent;
  assert.match(text, /can't see what needs you right now/);
  assert.doesNotMatch(text, /Nothing on the work list needs you/);
  m.dom.window.close();
});

test('the cockpit is the default view, and Today is reached only as an older view', () => {
  const r = fs.readFileSync(path.join(src, 'founder-workspace-renderer.js'), 'utf8');
  assert.match(r, /loadSession\('jfw:b5:view'\) \|\| 'cockpit'/);
  const html = fs.readFileSync(path.join(src, 'founder-workspace.html'), 'utf8');
  for (const f of ['cockpit.css', 'cockpit-model.js', 'cockpit-renderer.js']) assert.ok(html.includes(f), `${f} is loaded`);
});
