'use strict';
// On-device speech-to-text with whisper.cpp. Never a cloud service.
//
// The renderer records while the founder holds the button and sends 16 kHz mono
// 16-bit WAV bytes. MAIN validates them, writes them to a private temp file,
// runs the fixed local whisper-cli binary against a fixed local model, then
// deletes the file. No audio is kept.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const MAX_SECONDS = 120;
const SAMPLE_RATE = 16000;
const MAX_BYTES = 44 + MAX_SECONDS * SAMPLE_RATE * 2;

function defaultPaths(env = process.env) {
  return {
    bin: env.JARVIS_WHISPER_BIN || '/opt/homebrew/bin/whisper-cli',
    model: env.JARVIS_WHISPER_MODEL || path.join(os.homedir(), 'whisper-models', 'ggml-base.en.bin'),
  };
}

function availability(paths = defaultPaths()) {
  if (!fs.existsSync(paths.bin)) return { ready: false, reason: 'The on-device speech engine (whisper) is not installed on this Mac.' };
  if (!fs.existsSync(paths.model)) return { ready: false, reason: 'The on-device speech model file is missing.' };
  return { ready: true };
}

// Accept only the exact WAV shape the renderer produces.
function validateWav(buf) {
  if (!Buffer.isBuffer(buf)) return { ok: false, reason: 'No audio received.' };
  if (buf.length <= 44) return { ok: false, reason: 'The recording was empty.' };
  if (buf.length > MAX_BYTES) return { ok: false, reason: `Recordings are limited to ${MAX_SECONDS} seconds.` };
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') return { ok: false, reason: 'The recording was not a WAV file.' };
  const format = buf.readUInt16LE(20), channels = buf.readUInt16LE(22), rate = buf.readUInt32LE(24), bits = buf.readUInt16LE(34);
  if (format !== 1 || channels !== 1 || rate !== SAMPLE_RATE || bits !== 16) return { ok: false, reason: 'The recording format was not 16 kHz mono.' };
  const seconds = (buf.length - 44) / (SAMPLE_RATE * 2);
  if (seconds < 0.3) return { ok: false, reason: 'That was too short to hear. Hold the button while you speak.' };
  return { ok: true, seconds };
}

// whisper.cpp marks silence and noise with bracketed tags; they are not words.
function cleanTranscript(stdout) {
  return String(stdout || '')
    .replace(/\[(BLANK_AUDIO|MUSIC|NOISE|SILENCE|INAUDIBLE)[^\]]*\]/gi, ' ')
    .replace(/\((?:silence|music|noise)[^)]*\)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function transcribe(buf, opts = {}) {
  const paths = opts.paths || defaultPaths();
  const run = opts.execFile || execFile;
  const v = validateWav(buf);
  if (!v.ok) return Promise.resolve({ ok: false, reason: v.reason });
  const ready = availability(paths);
  if (!ready.ready) return Promise.resolve({ ok: false, reason: ready.reason });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-stt-'));
  const file = path.join(dir, 'utterance.wav');
  fs.writeFileSync(file, buf, { mode: 0o600 });
  const cleanup = () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ } };

  return new Promise((resolve) => {
    run(paths.bin, ['-m', paths.model, '-f', file, '-l', 'en', '-nt', '-np'], { timeout: 60000, maxBuffer: 1024 * 1024 }, (err, stdout) => {
      cleanup();
      if (err) return resolve({ ok: false, reason: 'The on-device speech engine could not read that recording.' });
      const text = cleanTranscript(stdout);
      if (!text) return resolve({ ok: false, reason: 'I did not catch any words. Try again a little closer to the microphone.' });
      resolve({ ok: true, text, seconds: v.seconds });
    });
  });
}

module.exports = { transcribe, validateWav, cleanTranscript, availability, defaultPaths, SAMPLE_RATE, MAX_SECONDS };
