'use strict';
// George's voice: local Kokoro TTS (Kokoro-FastAPI, voice bm_george) on this
// Mac's loopback only, played by the system's afplay.
//
// Same service shape MAIA uses (lib/tts/providers/kokoro.ts): the
// OpenAI-compatible POST /v1/audio/speech endpoint on port 8880.
//
// Playback is a child process on purpose: stopping it is a kill, and "speech has
// stopped" is the observed exit of that process — something the talk gate can
// rely on (#1974 gate 3), rather than a guess about an audio element.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const VOICE = 'bm_george';
const DEFAULT_URL = 'http://127.0.0.1:8880';
const AFPLAY = '/usr/bin/afplay';
const MAX_CHARS = 4000;

// Only a loopback Kokoro is acceptable. Anything else is refused, never used.
function kokoroUrl(env = process.env) {
  const raw = env.JARVIS_KOKORO_URL || DEFAULT_URL;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)) return null;
    return `${u.protocol}//${u.host}`;
  } catch { return null; }
}

async function synthesize(text, opts = {}) {
  const base = opts.baseUrl === undefined ? kokoroUrl() : opts.baseUrl;
  if (!base) return { ok: false, reason: 'The voice service address is not on this Mac, so JARVIS will not use it.' };
  const input = String(text || '').slice(0, MAX_CHARS);
  if (!input.trim()) return { ok: false, reason: 'Nothing to say.' };
  const doFetch = opts.fetch || fetch;
  try {
    const res = await doFetch(`${base}/v1/audio/speech`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'kokoro', input, voice: VOICE, response_format: 'wav', speed: 1.0 }),
      signal: AbortSignal.timeout(opts.timeoutMs || 60000),
    });
    if (!res.ok) return { ok: false, reason: `The voice service answered ${res.status}.` };
    const audio = Buffer.from(await res.arrayBuffer());
    if (audio.length < 100) return { ok: false, reason: 'The voice service returned no audio.' };
    return { ok: true, audio };
  } catch {
    return { ok: false, reason: 'George\'s voice is not running on this Mac yet, so this reply is on screen only.' };
  }
}

// Start playback. Returns the child process; the caller owns stop/exit handling.
function play(audio, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-tts-'));
  const file = path.join(dir, 'reply.wav');
  fs.writeFileSync(file, audio, { mode: 0o600 });
  const child = (opts.spawn || spawn)(opts.player || AFPLAY, [file], { stdio: 'ignore' });
  const cleanup = () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ } };
  child.once('exit', cleanup);
  child.once('error', cleanup);
  return child;
}

async function availability(opts = {}) {
  const base = opts.baseUrl === undefined ? kokoroUrl() : opts.baseUrl;
  if (!base) return { ready: false, reason: 'Voice service address refused (not loopback).' };
  const doFetch = opts.fetch || fetch;
  try {
    const res = await doFetch(`${base}/v1/audio/voices`, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) return { ready: false, reason: `Voice service answered ${res.status}.` };
    const body = await res.json().catch(() => null);
    const voices = Array.isArray(body?.voices) ? body.voices : [];
    if (voices.length && !voices.includes(VOICE)) return { ready: false, reason: 'The voice service does not have George (bm_george).' };
    return { ready: true };
  } catch {
    return { ready: false, reason: 'George\'s voice (local Kokoro) is not running on this Mac.' };
  }
}

module.exports = { synthesize, play, availability, kokoroUrl, VOICE, DEFAULT_URL };
