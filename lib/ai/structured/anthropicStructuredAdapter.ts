/**
 * AIN-STRUCTURED-INFERENCE-SEAM-01 — the Anthropic structured adapter.
 *
 * THE ONLY FILE IN THIS SEAM THAT MAY IMPORT `@anthropic-ai/sdk`, and the reason
 * the seam exists: so cognitive surfaces stop importing it one at a time. It is
 * listed under `approved` in the allowlist, which is the category the guard
 * reserves for "SovereignRouter-backed adapters".
 *
 * IT TRANSLATES; IT DOES NOT DECIDE. No model policy, no retry, no fallback, no
 * defaulting of anything the caller pinned. Every judgement lives in the router
 * or in the caller, and this file is the narrow place where a neutral request
 * becomes one vendor's wire format.
 *
 * ABSENT KEYS STAY ABSENT. `tools` and `tool_choice` are omitted entirely rather
 * than sent as `undefined`, because a request that carries a tools key is not
 * the same request as one that does not — and one of the two callers this seam
 * serves is defined by having no tool capability at all.
 */

import Anthropic from '@anthropic-ai/sdk';
import { StructuredDispatchError, type DispatchObservation } from './dispatch';

/**
 * ⭐ CLASSIFY WHAT THE WIRE DID — the one judgement this file is permitted, and
 * only because it is the only file that can see the vendor's error classes.
 *
 * ⛔ It classifies DELIVERY, not meaning. A 400 and a 200 are both
 * `response_observed`: the question is whether the request arrived, never
 * whether the answer was good.
 *
 * ⛔ ORDER IS LOAD-BEARING. `APIConnectionTimeoutError` extends
 * `APIConnectionError`, so it must be tested first — otherwise every timeout
 * would be misreported as "nothing arrived", which is precisely the lie the
 * third value exists to prevent.
 */
function classifyDispatch(err: unknown): DispatchObservation {
  try {
    /* A timeout is undetermined: the request may have arrived and the response
       been lost. ⛔ Never `no_response_observed`. */
    if (err instanceof Anthropic.APIConnectionTimeoutError) return 'unknown';
    /* ⭐ The server answered. That it answered with an error changes nothing
       about arrival — which is the only thing being asked here. */
    if (err instanceof Anthropic.APIError && typeof (err as { status?: unknown }).status === 'number') {
      return 'response_observed';
    }
    /* An APIConnectionError only establishes that the SDK got no usable
       HTTP response. A peer can accept the entire request and then reset the
       connection before replying. Absence of a response cannot prove that
       no writer text crossed the boundary. Preserve delivery uncertainty. */
    if (err instanceof Anthropic.APIConnectionError) return 'unknown';
    return 'unknown';
  } catch {
    /* ⛔ If the SDK's shape is not what we expect, the honest answer is that we
       do not know. Classification must never be the thing that throws. */
    return 'unknown';
  }
}
import { deriveModelAgreement } from './types';
import type { ProviderName } from '../types';
import type {
  StructuredBlock, StructuredProvider, StructuredRequest, StructuredResult,
} from './types';

/** The system prompt, split into text blocks at valid cache breaks, each block before a break marked cacheable. The
    blocks join back to exactly `system`; with no valid break it is the plain string, as before. */
export function anthropicSystem(system: string, breaks: readonly number[] | undefined): string | Array<Record<string, unknown>> {
  const at = (breaks ?? []).filter((b) => Number.isSafeInteger(b) && b > 0 && b < system.length);
  const ordered = at.filter((b, i) => i === 0 || b > at[i - 1]).slice(0, 2);
  if (ordered.length === 0 || ordered.length !== at.length) return system;
  const blocks: Array<Record<string, unknown>> = [];
  let from = 0;
  for (const b of ordered) {
    blocks.push({ type: 'text', text: system.slice(from, b), cache_control: { type: 'ephemeral' } });
    from = b;
  }
  blocks.push({ type: 'text', text: system.slice(from) });
  return blocks;
}

/** Founder ruling 2026-12-15 ("Yes, allow it"): a conversation re-sends its whole history every turn. When a request carries
    earlier turns, its last message is marked cacheable, so the next turn reads everything up to here from the cache. A
    single-message request is sent exactly as before. The words are unchanged; only the marker is added. */
export function anthropicMessages(messages: StructuredRequest['messages']): Array<{ role: string; content: unknown }> {
  const out: Array<{ role: string; content: unknown }> = messages.map((m) => ({ role: m.role, content: m.content }));
  if (out.length < 2) return out;
  const last = out[out.length - 1];
  if (typeof last.content === 'string') {
    if (last.content.length > 0) last.content = [{ type: 'text', text: last.content, cache_control: { type: 'ephemeral' } }];
  } else if (Array.isArray(last.content) && last.content.length > 0) {
    const blocks = last.content.map((b) => ({ ...(b as Record<string, unknown>) }));
    blocks[blocks.length - 1] = { ...blocks[blocks.length - 1], cache_control: { type: 'ephemeral' } };
    last.content = blocks;
  }
  return out;
}

/** Founder ruling 2026-12-15 ("Yes, make it default"): caching only on the caller's explicit opt-in, and never with noCache. */
function cacheAllowed(req: StructuredRequest): boolean {
  return req.providerCache === true && req.noCache !== true;
}

/** Exported for the equivalence tests: the exact params that go up the wire. */
export function toAnthropicParams(
  req: StructuredRequest,
): Record<string, unknown> {
  const params: Record<string, unknown> = {
    model: req.model,
    max_tokens: req.maxTokens,
    system: cacheAllowed(req) ? anthropicSystem(req.system, req.cacheBreaks) : req.system,
    messages: cacheAllowed(req) ? anthropicMessages(req.messages) : req.messages.map((m) => ({ role: m.role, content: m.content })),
  };
  if (req.tools !== undefined) {
    params.tools = req.tools.map((t) => ({
      name: t.name,
      ...(t.description !== undefined ? { description: t.description } : {}),
      input_schema: t.inputSchema,
      ...(t.schemaEnforcement === 'required' ? { strict: true } : {}),
    }));
  }
  if (req.toolChoice !== undefined) {
    params.tool_choice = req.toolChoice.type === 'tool'
      ? { type: 'tool', name: req.toolChoice.name }
      : { type: req.toolChoice.type };
  }
  return params;
}

function toBlocks(content: readonly unknown[]): StructuredBlock[] {
  const out: StructuredBlock[] = [];
  for (const b of content) {
    const block = b as { type?: string; text?: string; id?: string; name?: string; input?: unknown };
    if (block.type === 'text' && typeof block.text === 'string') {
      out.push({ type: 'text', text: block.text });
    } else if (block.type === 'tool_use') {
      /* PASSED THROUGH WHOLE, unvalidated. Whether the call is well-formed is
         the caller's contract to judge; an adapter that filtered malformed calls
         would be answering a question it was not asked and hiding the evidence
         the caller needs to refuse. */
      out.push({
        type: 'tool_use',
        id: String(block.id ?? ''),
        name: String(block.name ?? ''),
        input: block.input,
      });
    }
    /* Any other block type is dropped rather than guessed at. */
  }
  return out;
}

/** A complete provider response was observed, but its accounting fields are
 * not trustworthy enough to persist. Refuse with a locally minted, content-free
 * response-observed fact. Never stringify malformed values or invoke their
 * coercion hooks. */
function readProviderUsage(message: unknown): {
  inputTokens: number; outputTokens: number; cacheReadTokens?: number; cacheWriteTokens?: number;
} {
  let usage: unknown;
  let input: unknown;
  let output: unknown;
  try {
    usage = message !== null && typeof message === 'object'
      ? (message as { usage?: unknown }).usage
      : undefined;
    if (usage === null || typeof usage !== 'object') {
      throw new Error('invalid_usage_shape');
    }
    input = (usage as { input_tokens?: unknown }).input_tokens;
    output = (usage as { output_tokens?: unknown }).output_tokens;
  } catch {
    throw new StructuredDispatchError('response_observed', { status: 200 });
  }
  if (typeof input !== 'number' || !Number.isSafeInteger(input) || input < 0
    || typeof output !== 'number' || !Number.isSafeInteger(output) || output < 0) {
    throw new StructuredDispatchError('response_observed', { status: 200 });
  }
  /* With caching, input_tokens counts only the uncached part; the cached parts are reported beside it. Optional and
     tolerant: an absent or malformed cache field is treated as none, never as a refusal of the whole response. */
  const extra = (name: string): number => {
    try {
      const v = (usage as Record<string, unknown>)[name];
      return typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : 0;
    } catch { return 0; }
  };
  const read = extra('cache_read_input_tokens');
  const write = extra('cache_creation_input_tokens');
  return {
    inputTokens: input + read + write, outputTokens: output,
    ...(read > 0 ? { cacheReadTokens: read } : {}), ...(write > 0 ? { cacheWriteTokens: write } : {}),
  };
}

/* ⚠ MODULE SCOPE, DELIBERATELY. `executeOnce` is a sibling of the factory, not
   a closure inside it, so the provenance block cannot read a binding held in the
   factory. Hoisting one constant is the honest fix; re-nesting the function to
   recover the closure would undo the wrapping that `execute` depends on. */
const provider: ProviderName = 'anthropic';

export interface AnthropicStructuredOptions {
  /** Injected in tests. Never constructed lazily behind the caller's back. */
  client?: Anthropic;
}

export function anthropicStructuredProvider(
  opts: AnthropicStructuredOptions = {},
): StructuredProvider {
  return {
    name: provider,
    async execute(req: StructuredRequest): Promise<StructuredResult> {
      /* ⭐ THE WHOLE BODY IS WRAPPED, deliberately. The client constructor is
         inside: a missing key throws there, BEFORE `toAnthropicParams` builds a
         body, so nothing left the process — and that is a fact the receipt is
         entitled to. ⛔ Wrapping only the network call would lose it. */
      try {
        return await executeOnce(opts, req);
      } catch (err) {
        /* A response-validation refusal is already a locally minted delivery
           observation. Re-wrapping it would erase response_observed and turn a
           confirmed HTTP response into an ambiguous failure. */
        if (err instanceof StructuredDispatchError) throw err;
        /* ⛔ RE-THROWN, NOT SWALLOWED. The router still decides what a failure
           means; this adds one fact and changes no control flow. */
        throw new StructuredDispatchError(classifyDispatch(err), err);
      }
    },
  };
}

async function executeOnce(
  opts: AnthropicStructuredOptions, req: StructuredRequest,
): Promise<StructuredResult> {
  const client = opts.client ?? new Anthropic();
  const params = toAnthropicParams(req);
  // Class A draft only: zero SDK retry fan-out on this one structured request.
  // Per-request options must override even an injected SDK client's defaults.
  const singleAttemptOptions = { maxRetries: 0 } as const;
  const t0 = Date.now();

  /* THE REQUIREMENT IS NEUTRAL; THE MECHANISM IS THIS ADAPTER'S CHOICE.
     The caller asks that a long completion not be cut off. For Anthropic
     today that means streaming and taking the final message — a different
     provider may honour the same requirement by long-polling a job or by
     simply not having the timeout. Consumed whole either way, so the
     neutral result is identical. */
  const message = req.execution?.completion === 'long-running'
    ? await (client.messages.stream(params as never, singleAttemptOptions)).finalMessage()
    : await client.messages.create(params as never, singleAttemptOptions) as Anthropic.Message;

  return {
    content: toBlocks(message.content as readonly unknown[]),
    stopReason: (message.stop_reason as string | null) ?? null,
    usage: readProviderUsage(message),
    provenance: {
      provider,
      /* THE MODEL REQUESTED AND SENT. Taken from the request that went up the
         wire, so this fact can never drift from what was asked for — and it
         is deliberately NOT the answer to "what actually replied". */
      model: req.model,
      /* WHAT THE PROVIDER SAYS ANSWERED — read from the RESPONSE, from the
         same message object already read for content, stop_reason and usage.
         No second request, no retry.

         ⛔ Never `req.model`. Populating this from the request would recreate
         the original defect under a second field name, and the check built on
         it would again reduce to `requested === requested`. */
      reportedModel: typeof message.model === 'string' && message.model.length > 0
        ? message.model
        : null,
      modelAgreement: deriveModelAgreement(
        req.model,
        typeof message.model === 'string' && message.model.length > 0 ? message.model : null,
      ),
      latencyMs: Date.now() - t0,
    },
  };
}
