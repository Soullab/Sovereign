/**
 * The structured seam, as Writer's Studio readers call it: the seam's own `runStructured`, UNCHANGED, followed by a
 * usage report to the shadow MAIA meter (./maiaMeter.ts).
 *
 * Same one argument, same outcome, same refusals: this adds no mode, provider or model choice, and returns exactly what
 * the seam returned. The report happens after the outcome exists, carries only token counts and the pinned model, and
 * is a no-op unless the request is inside a metered Writer route with the meter in 'shadow'.
 */
import { runStructured as seamRunStructured } from '@/lib/ai/structured/router';
import type { StructuredOutcome, StructuredRequest } from '@/lib/ai/structured/types';
import { maiaMeterSanctuaryNotRuledOut, reportMaiaUsage } from './maiaMeter';

export async function runStructured(request: StructuredRequest): Promise<StructuredOutcome> {
  /* Founder ruling 2026-12-15 ("Yes, skip caching"): a turn that may be Sanctuary goes with no provider cache. The callers
     that know their posture say so themselves (askReader, the editorial turn); inside a metered route, a turn the route has
     not ruled out as Sanctuary is treated the same way. Nothing else about the request changes. */
  const req: StructuredRequest = request.noCache === true || maiaMeterSanctuaryNotRuledOut() ? { ...request, noCache: true } : request;
  const outcome = await seamRunStructured(req);
  try {
    const usage = outcome.ok ? outcome.result?.usage : undefined;
    if (usage) reportMaiaUsage({ inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, model: req.model });
    /* Counts only: how much of this turn's input came from, or went into, the prompt cache. */
    if (usage && (usage.cacheReadTokens || usage.cacheWriteTokens)) {
      console.info('[WS-CACHE]', { model: req.model, input: usage.inputTokens, cacheRead: usage.cacheReadTokens ?? 0, cacheWrite: usage.cacheWriteTokens ?? 0 });
    }
  } catch {
    // Reporting can never change or break the outcome.
  }
  return outcome;
}
