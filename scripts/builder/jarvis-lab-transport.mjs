#!/usr/bin/env node
/**
 * JARVIS LAB — chat transport.
 *
 * WHY THIS EXISTS SEPARATELY FROM jarvis-local-worker.mjs
 *   The worker is the bounded coding worker's transport: toolless by
 *   construction, `/api/generate`, one prompt string in, one text out. The
 *   founder's 2026-11-18 ruling keeps it that way. This is the conversational
 *   layer's own transport and does not touch it.
 *
 * WHY /api/chat AND NOT /api/generate
 *   Established by probe on 2026-12-18 against gpt-oss:20b. A harmony-format
 *   model emits a tool call on its commentary channel. Ollama's template parses
 *   that into `message.tool_calls` and leaves `message.content` EMPTY.
 *   `/api/generate` has no tool_calls field, so the call is discarded and the
 *   turn returns an empty string — the model having decided correctly and the
 *   decision never arriving. Four rows:
 *     generate, no tool protocol   resp=471b  tool_calls=-
 *     chat,     no tool protocol   resp=351b  tool_calls=-
 *     chat,     tool protocol      resp=  0b  tool_calls=1  <- the call, intact
 *     chat,     native tools       resp=292b  tool_calls=-
 *
 * SOVEREIGNTY: loopback only, same guard as the worker. This speaks HTTP to a
 * model on this machine and returns text. It executes nothing.
 */
import { isPermittedLocalHost } from './jarvis-local-worker.mjs';

export const LOOPBACK_HOST = 'http://127.0.0.1:11434';
const DEFAULT_TIMEOUT_MS = 180_000;

/**
 * One chat turn.
 *
 * Returns BOTH channels, because either may carry the answer and which one does
 * is a property of the model, not of the question:
 *   content   — the final channel, prose for the human
 *   toolCalls — the commentary channel, parsed by Ollama into objects
 * A turn with neither is a failure and says so rather than returning ''.
 */
export async function chat({
  messages,
  tools,
  model = 'gpt-oss:20b',
  host = LOOPBACK_HOST,
  temperature = 0.4,
  num_ctx = 16384,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  if (!isPermittedLocalHost(host)) {
    return { ok: false, failure_class: 'NONLOCAL_HOST_REFUSED', error: `refused non-loopback host: ${host}`, content: '', toolCalls: [] };
  }
  if (!Array.isArray(messages) || messages.length === 0) {
    return { ok: false, failure_class: 'NO_MESSAGES', error: 'no messages to send', content: '', toolCalls: [] };
  }

  const t0 = Date.now();
  let res;
  try {
    res = await fetch(`${host}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model, messages, stream: false,
        ...(tools && tools.length ? { tools } : {}),
        options: { temperature, num_ctx },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const timedOut = err?.name === 'TimeoutError' || /abort/i.test(String(err?.message));
    return {
      ok: false,
      failure_class: timedOut ? 'WORKER_TIMEOUT' : 'TRANSPORT_UNREACHABLE',
      error: String(err?.message ?? err),
      content: '', toolCalls: [], duration_s: Math.round((Date.now() - t0) / 1000),
    };
  }

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    return { ok: false, failure_class: 'WORKER_EXECUTION_FAILED', error: `HTTP ${res.status}: ${body.slice(0, 400)}`, content: '', toolCalls: [] };
  }

  const j = await res.json();
  const msg = j.message ?? {};
  const content = String(msg.content ?? '').trim();
  const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];

  return {
    ok: true,
    content,
    toolCalls,
    // When BOTH channels are empty the message itself is the only evidence of
    // what those tokens were. Observed 2026-12-18: eval_count 12 with nothing
    // on either channel and no thinking — unexplainable without this.
    ...(content === '' && toolCalls.length === 0
      ? { raw_message: JSON.stringify(msg).slice(0, 600) }
      : {}),
    // Kept so an empty turn is explainable rather than guessed at.
    thinking: String(msg.thinking ?? ''),
    model: j.model ?? model,
    done_reason: j.done_reason ?? null,
    eval_count: j.eval_count ?? null,
    prompt_eval_count: j.prompt_eval_count ?? null,
    duration_s: Math.round((Date.now() - t0) / 1000),
    failure_class: null,
  };
}

/** Is the model reachable, and which models are loaded. */
export async function health(host = LOOPBACK_HOST) {
  if (!isPermittedLocalHost(host)) return { ok: false, failure_class: 'NONLOCAL_HOST_REFUSED', error: `refused non-loopback host: ${host}` };
  try {
    const res = await fetch(`${host}/api/tags`, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return { ok: false, failure_class: 'WORKER_EXECUTION_FAILED', error: `HTTP ${res.status}` };
    const j = await res.json();
    return { ok: true, models: (j.models || []).map((m) => m.name) };
  } catch (err) {
    return { ok: false, failure_class: 'TRANSPORT_UNREACHABLE', error: String(err?.message ?? err) };
  }
}
