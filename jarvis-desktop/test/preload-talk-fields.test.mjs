// Everything the Talk renderer sends must survive the preload bridge. Presentation
// mode once did not: MAIN never heard of it, and private items were not held back.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function bridge() {
  const sent = [];
  let api = null;
  const electron = {
    contextBridge: { exposeInMainWorld: (_name, value) => { api = value; } },
    ipcRenderer: { invoke: (channel, req) => { sent.push({ channel, req }); return Promise.resolve(); }, on: () => {}, removeListener: () => {} },
  };
  const src = fs.readFileSync(new URL('../src/preload.js', import.meta.url), 'utf8');
  vm.runInNewContext(src, { require: () => electron, Uint8Array });
  return { api, sent };
}

test('presentation crosses the preload bridge, and only when true', () => {
  const { api, sent } = bridge();
  api.talk('ask', { text: 'hello', presentation: true });
  api.talk('ask', { text: 'hello', presentation: false });
  api.talk('ask', { text: 'hello', presentation: 'yes' });
  assert.equal(sent[0].channel, 'jarvis:talk');
  assert.equal(sent[0].req.presentation, true);
  assert.equal('presentation' in sent[1].req, false);
  assert.equal('presentation' in sent[2].req, false);
});

test('every field talk-ipc reads is forwarded by the preload', () => {
  const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
  const wanted = new Set([...read('../src/talk/talk-ipc.js').matchAll(/\br\.([a-z_]+)/g)].map((m) => m[1]));
  const forwarded = new Set([...read('../src/preload.js').matchAll(/\breq\.([a-z_]+) = /g)].map((m) => m[1]).concat('verb'));
  assert.deepEqual([...wanted].filter((k) => !forwarded.has(k)), []);
});
