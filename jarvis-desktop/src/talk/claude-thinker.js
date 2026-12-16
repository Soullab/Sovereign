'use strict';
// JARVIS thinks with Claude (Anthropic API), MAIA's primary AI.
//
// Key custody: the API key is read from the macOS Keychain (service
// "soullab.anthropic.api", account = this macOS user), the same Keychain-backed
// pattern Desktop already uses for provider credentials, or from
// ANTHROPIC_API_KEY when Desktop is started from a shell that has it. The value
// is held only for the call. It is never logged, returned, shown or written.
//
// What crosses to Anthropic on each turn: the founder's words (up to 150,000
// characters, whatever Kelly types or pastes), recent turns of this
// conversation (the last 12 whole exchanges, within 200,000 characters, including turns
// restored from the copy saved on this Mac; so a long paste is sent again on
// later turns until it leaves that window), a bounded summary of project
// standing (programme names, work-unit states, open asks, the top of the
// priority thread log), and the shared JARVIS work list and decisions from this
// Mac (up to 40 items each), and, on Kelly's own turns only, the few things
// Kelly kept on this Mac (thoughts, open commitments, held places) that relate
// to what Kelly just said (at most 6, 400 characters each; recall.js). JARVIS reads no member data itself; pasted text is
// whatever Kelly chooses to paste. No tools.

const os = require('node:os');
const { execFileSync } = require('node:child_process');
const SHAPE = require('./reply-shape.js');

const KEYCHAIN_SERVICE = 'soullab.anthropic.api';
const MODEL = 'claude-opus-5-5';
const MAX_HISTORY_TURNS = 12;

function readKeychain(service, account) {
  if (process.platform !== 'darwin') return null;
  try {
    const out = execFileSync('/usr/bin/security', ['find-generic-password', '-a', account, '-s', service, '-w'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000,
    });
    const v = out.trim();
    return v || null;
  } catch { return null; }
}

// Returns { key, source } or { key:null, source:null }. Never logs the value.
function resolveKey(opts = {}) {
  const env = opts.env || process.env;
  if (env.ANTHROPIC_API_KEY) return { key: env.ANTHROPIC_API_KEY, source: 'environment' };
  const account = env.USER || os.userInfo().username;
  const key = (opts.readKeychain || readKeychain)(KEYCHAIN_SERVICE, account);
  return key ? { key, source: 'keychain' } : { key: null, source: null };
}

function keyAvailability(opts = {}) {
  const { source } = resolveKey(opts);
  return source
    ? { ready: true, source }
    : { ready: false, reason: 'JARVIS cannot reach Claude yet: the Anthropic key is not in this Mac\'s Keychain (item "soullab.anthropic.api").' };
}

function loadSdk() {
  // Loaded lazily so the rest of Desktop runs even if the dependency is absent.
  const mod = require('@anthropic-ai/sdk');
  return mod.default || mod.Anthropic || mod;
}

function extractJson(message) {
  const text = (message?.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  if (!text.trim()) throw new Error('Claude returned no text.');
  return JSON.parse(text);
}

// history: [{ role: 'user'|'assistant', content: string }] — this conversation's
// recent turns. They are also saved, owner-only, on this Mac
// (conversation-store.js) and are sent to Anthropic as context each turn.
async function think({ text, history = [], standing = '' }, opts = {}) {
  const { key } = resolveKey(opts);
  if (!key) return { ok: false, code: 'NO_KEY', reason: keyAvailability(opts).reason };
  // Said plainly if this build lacks the part that talks to Claude (12-09:
  // builds d1ee2fd98 to a9bdda22e shipped without it, and every question
  // failed as "JARVIS could not answer").
  let client;
  try {
    const Anthropic = opts.Anthropic || loadSdk();
    client = new Anthropic({ apiKey: key, maxRetries: 2, timeout: 120000 });
  } catch {
    return { ok: false, code: 'NO_SDK', reason: 'This build of JARVIS is missing the part that talks to Claude, so it cannot answer. It needs a corrected build.' };
  }

  const messages = [
    ...history.slice(-MAX_HISTORY_TURNS * 2),
    {
      role: 'user',
      content: `<project_standing>\n${standing || 'No project standing could be read right now.'}\n</project_standing>\n\nKelly says: ${text}`,
    },
  ];

  try {
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SHAPE.systemPrompt(),
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SHAPE.REPLY_SCHEMA } },
      messages,
    });
    if (response.stop_reason === 'refusal') {
      return { ok: false, code: 'REFUSAL', reason: 'Claude declined to answer that one. Try putting it another way.' };
    }
    if (response.stop_reason === 'max_tokens') {
      return { ok: false, code: 'TRUNCATED', reason: 'The answer ran too long and was cut off. Try a narrower question.' };
    }
    const reply = SHAPE.validateReply(extractJson(response));
    return { ok: true, reply, model: response.model };
  } catch (e) {
    const status = e?.status;
    const reason = status === 401 ? 'The Anthropic key in the Keychain was refused.'
      : status === 429 ? 'Claude is busy right now (rate limit). Try again in a minute.'
      : status >= 500 ? 'Claude is having trouble right now. Try again shortly.'
      : status === 400 || status === 413 ? 'That was too much for Claude to take in at once, with the conversation so far. Try a shorter piece, or Start over and send it again.'
      : e?.name === 'SyntaxError' ? 'Claude\'s answer came back in the wrong shape.'
      : /timeout/i.test(String(e?.name || '')) ? 'Claude took too long to answer. With very long text, try a shorter piece.'
      : 'JARVIS could not reach Claude. Check the internet connection.';
    return { ok: false, code: 'API_ERROR', reason };
  }
}

module.exports = { think, resolveKey, keyAvailability, KEYCHAIN_SERVICE, MODEL };
