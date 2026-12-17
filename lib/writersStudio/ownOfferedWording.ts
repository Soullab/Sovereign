/**
 * The wording the writer themself offered for the held passage, in quotes (walk A, 2026-12-17: the writer offered
 * "The harbour stirred, …", said "Use that", and nothing could be placed because no version existed).
 *
 * ⛔ This only FINDS the writer's own words. Nothing is saved or placed here; the writer's own "Use that" does that,
 * through the same act as "Use my version", with Undo.
 */

const QUOTED = /[“"]([^“”"]{8,})[”"]/g;
const words = (s: string): string[] => s.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}’']+/gu) ?? [];

/** The last quoted wording in `message` that is a rewrite of `held`: at least 3 words, at least half of them the
 *  passage's own words, and not the passage unchanged. Otherwise null (a quote of someone else's line is not it). */
export function offeredWordingFor(message: string, held: string): string | null {
  const heldWords = new Set(words(held));
  const heldTrim = held.trim();
  let found: string | null = null;
  for (const m of message.matchAll(QUOTED)) {
    const quote = m[1].trim();
    const qw = words(quote);
    if (qw.length < 3 || quote === heldTrim) continue;
    const shared = qw.filter((w) => heldWords.has(w)).length;
    if (shared / qw.length >= 0.5) found = quote;
  }
  return found;
}

type Turn = { speaker: 'author' | 'maia'; body: string; adjunct?: { kind: string; id: string } | null };

/** The writer's most recent offered wording for `held`, unless MAIA has offered a version since (then that version is
 *  "that", and the existing route places or asks). */
export function latestOwnOfferedWording(turns: readonly Turn[], held: string): string | null {
  for (let i = turns.length - 1; i >= 0; i--) {
    const t = turns[i];
    if (t.speaker === 'maia' && t.adjunct?.kind === 'version') return null;
    if (t.speaker === 'author') {
      const own = offeredWordingFor(t.body, held);
      if (own) return own;
    }
  }
  return null;
}
