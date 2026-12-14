/**
 * WS-WORK-CONTINUITY · A2 (editorial turn) — mechanical quote fidelity for the passage desk.
 *
 * Same law as the Work conversation: a long quoted span in MAIA's REPLY must occur in text she was actually
 * given for this turn (everything in the request, which includes the passage, the author's sample and the
 * writer's own words) or in her own proposal in the same response. ⛔ Existence of the quote only; not the truth
 * of her claim about it. ⛔ The whole turn is refused, never repaired (this lane's convention): nothing of hers is
 * kept and nothing is written.
 */
import { checkQuoteFidelity, CORRECTION_NOTE } from '@/lib/manuscript/ask/quoteFidelity';
import type { StructuredRequest } from '@/lib/ai/structured/types';

export interface QuotableOutcome {
  readonly kind: string;
  readonly reply: string;
  readonly proposal?: { readonly replacementText: string; readonly rationale?: string };
  readonly direction?: { readonly instruction: string };
}

export const QUOTE_NOT_IN_TEXT_DETAIL =
  'MAIA’s answer didn’t match your page closely enough, so it isn’t shown. Your words are just as you left them. '
  + 'Ask her again, or put it another way.';

/** The same refusal, read on a Work set to "MAIA asks, never rewrites" (live walk 2026-11-15): there, the quote that
 *  was stopped is almost always wording MAIA should not have offered, so the writer is told why, kindly, and what
 *  to ask instead. Client copy only; the server code is unchanged. */
export const QUOTE_HELD_FOR_QUESTIONS_ONLY_DETAIL =
  'MAIA held back wording: this Work keeps every sentence yours, so she won’t write one, not even as an example. '
  + 'Ask her what to notice in the moment, or what a reader might want to know, and the next sentence can come from you.';

/** What she is told before her one second attempt (P0 2026-12-14). The usual miss is a contrast, "you don't write '…'": wording she made up
 *  to show what the writer did NOT do, which quotation marks turn into a claim about the page. */
export function quoteCorrection(ungrounded: readonly string[]): string {
  return CORRECTION_NOTE.replace('QUOTES', () => ungrounded.map((q) => `"${q}"`).join(' ; '))
    + ' If you want to contrast the line with a phrasing the writer did not use, describe that phrasing without quotation marks. '
    + 'Do not mention this correction or an earlier draft.';
}

/** Flatten structured message content to the TEXT it carries, so escaped newlines and quotes cannot make a faithful quote unmatchable. */
const contentOf = (c: unknown): string => {
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map(contentOf).join('\n');
  if (c && typeof c === 'object') {
    const o = c as Record<string, unknown>;
    if (typeof o.text === 'string') return o.text;
    if (typeof o.content === 'string' || Array.isArray(o.content)) return contentOf(o.content);
    return Object.values(o).map(contentOf).join('\n');
  }
  return c === null || c === undefined ? '' : String(c);
};

export function judgeEditorialQuotes(request: StructuredRequest, outcome: QuotableOutcome): { ok: boolean; ungrounded: readonly string[] } {
  const sources = [
    request.system,
    ...request.messages.map((m) => contentOf((m as { content?: unknown }).content)),
    outcome.proposal?.replacementText ?? '',
    outcome.proposal?.rationale ?? '',
    outcome.direction?.instruction ?? '',
  ];
  return checkQuoteFidelity(outcome.reply, sources);
}
