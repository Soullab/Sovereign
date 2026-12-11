// Tap to talk (Kelly's ruling, 2026-12-10, replacing hold to talk): tap Talk to
// start and Done to finish; pauses never end the turn; Cancel, Escape and Stop
// close the microphone and send nothing; the microphone is closed whenever the
// turn ends; spoken words go through the same ask() as typed words.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, '..', 'src');
const tick = () => new Promise((r) => setImmediate(r));
const settle = async (n = 10) => { for (let i = 0; i < n; i += 1) await tick(); };

async function mount(t) {
  let JSDOM;
  try { ({ JSDOM } = require('jsdom')); } catch { t.skip('jsdom is not installed here'); return null; }
  const dom = new JSDOM('<!doctype html><main id="main"><div id="cockpitRoot"></div></main>', { runScripts: 'outside-only', pretendToBeVisual: true, url: 'http://localhost/' });
  t.after(() => dom.window.close());
  const w = dom.window;
  w.HTMLElement.prototype.scrollIntoView = () => {};
  const calls = [];
  const mic = { opened: 0, live: 0 };
  let clock = 1_000_000;
  w.Date.now = () => clock;
  w.navigator.mediaDevices = { getUserMedia: async () => { mic.opened += 1; mic.live += 1; let on = true; return { getTracks: () => [{ stop() { if (on) { on = false; mic.live -= 1; } } }] }; } };
  w.AudioContext = class { constructor() { this.sampleRate = 48000; this.audioWorklet = { addModule: async () => {} }; } createMediaStreamSource() { return { connect() {}, disconnect() {} }; } close() {} };
  w.AudioWorkletNode = class { constructor() { this.port = { onmessage: null }; } disconnect() {} };
  let stateCb = null;
  w.jarvis = {
    talk: async (verb, req) => {
      calls.push(verb === 'ask' || verb === 'listen-end' ? [verb, req] : [verb]);
      return ({
        'listen-begin': { granted: true, listen_id: 'L1' },
        'listen-end': { ok: true, text: 'hello there' },
        'listen-cancel': { state: 'idle' },
        ask: { ok: true },
        availability: { ears: { ready: true }, mind: { ready: true }, voice: { ready: true } },
        conversation: { turns: [] },
        work: { now: [], decisions: [], items: [], status: { now: 'ok', decisions: 'ok' } },
        state: { state: 'idle', listen_allowed: true, speech_alive: false, note: null },
      })[verb] ?? null;
    },
    onTalkState: (cb) => { stateCb = cb; },
  };
  for (const f of ['talk-renderer.js', 'cockpit-model.js', 'cockpit-renderer.js']) w.eval(fs.readFileSync(path.join(src, f), 'utf8'));
  w.JarvisCockpit.mount({ build: 'test' });
  await settle(12);
  const doc = w.document;
  return {
    w, doc, calls, mic, stateCb: () => stateCb,
    advance: (ms) => { clock += ms; },
    btn: () => doc.querySelector('[data-talk="talk"]'),
    verbs: () => calls.map((c) => c[0]),
  };
}

test('tap to talk: tap starts, a long pause does not end the turn, tap Done sends what was said and closes the mic', async (t) => {
  const m = await mount(t); if (!m) return;
  const { doc, w } = m;
  assert.equal(doc.querySelector('[data-talk="hold"]'), null, 'no hold-to-talk control');
  assert.equal(m.btn().textContent.trim(), 'Talk');
  m.btn().click(); await settle();
  assert.equal(m.mic.live, 1, 'the microphone is open after one tap');
  assert.equal(m.btn().textContent.trim(), 'Done');
  assert.equal(m.btn().getAttribute('aria-pressed'), 'true');
  assert.ok(doc.querySelector('[data-talk="cancel-listen"]'), 'Cancel is offered while listening');
  assert.match(doc.querySelector('.talkListening').textContent, /Listening\. Take your time; tap Done/);
  assert.equal(doc.querySelector('.ck-voice').textContent, 'Listening');
  // A natural pause, a mouse release and the window losing focus do not end the turn.
  m.advance(25000);
  doc.dispatchEvent(new w.Event('pointerup'));
  w.dispatchEvent(new w.Event('blur'));
  await settle();
  assert.equal(m.mic.live, 1, 'still listening through the pause');
  assert.ok(!m.verbs().includes('listen-end'));
  // Tap Done.
  m.btn().click(); await settle(20);
  assert.equal(m.mic.live, 0, 'the microphone is closed');
  const end = m.calls.find((c) => c[0] === 'listen-end');
  assert.ok(end && end[1].listen_id === 'L1' && end[1].wav, 'the recording went to on-device transcription');
  const ask = m.calls.find((c) => c[0] === 'ask');
  assert.deepEqual([ask[1].text, ask[1].heard], ['hello there', true], 'heard words go through the same ask as typed');
  assert.equal(m.btn().textContent.trim(), 'Talk');
});

test('tap to talk: Cancel and Escape close the microphone and send nothing', async (t) => {
  const m = await mount(t); if (!m) return;
  const { doc, w } = m;
  m.btn().click(); await settle(); m.advance(4000);
  doc.querySelector('[data-talk="cancel-listen"]').click(); await settle();
  assert.equal(m.mic.live, 0);
  assert.ok(m.verbs().includes('listen-cancel'));
  assert.ok(!m.verbs().includes('listen-end') && !m.verbs().includes('ask'), 'nothing heard, nothing sent');
  assert.equal(m.btn().textContent.trim(), 'Talk');
  m.btn().click(); await settle(); m.advance(4000);
  assert.equal(m.mic.live, 1);
  doc.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await settle();
  assert.equal(m.mic.live, 0, 'Escape closes it too');
  assert.ok(!m.verbs().includes('listen-end') && !m.verbs().includes('ask'));
});

test('tap to talk: the microphone never stays open past the two-minute limit; the turn finishes by itself', async (t) => {
  const m = await mount(t); if (!m) return;
  m.btn().click(); await settle();
  assert.equal(m.mic.live, 1);
  m.advance(116000);
  await new Promise((r) => setTimeout(r, 1150)); await settle(20);
  assert.equal(m.mic.live, 0, 'closed at the limit');
  assert.ok(m.verbs().includes('listen-end'), 'what he said is kept and sent, not lost');
});

test('tap to talk: a tap straight back is too short; nothing is sent and the mic is closed', async (t) => {
  const m = await mount(t); if (!m) return;
  m.btn().click(); await settle(); m.advance(100);
  m.btn().click(); await settle();
  assert.equal(m.mic.live, 0);
  assert.ok(!m.verbs().includes('ask'));
  assert.match(m.doc.querySelector('.callout.bad').textContent, /Tap Talk, speak, then tap Done/);
});
