/**
 * ⭐ WHOSE WORDS THE CHANGE IS — founder ruling 2026-12-17 ("Yes, exempt it").
 *
 * The scope law (`judgeProposalScope`) exists so that MAIA cannot arrive with the writer's words already
 * rewritten. When the words that would replace the passage are the WRITER'S OWN, offered in their own message
 * ("I would say, '…'"), that protection is answering a question nobody asked: nothing of MAIA's is being put in
 * place of the writer's words. The Light refusal then only withheld the writer's own sentence from them.
 *
 * ⛔ THIS IS PROVENANCE, NOT TRUST. It is true only when every word the replacement CHANGES appears, in order and
 * contiguously, in the writer's own durable message for this turn. A proposal that also changes anything MAIA
 * wrote does not qualify, and the full law judges it as before.
 *
 * ⛔ WHAT IT NEVER EXEMPTS: the separate paragraph-removal permission (decided first, in `judgeProposalScope`),
 * the writer's right to decide (nothing is applied without them), and the voice MEASUREMENT (still taken and
 * disclosed). It lifts only the SIZE refusals, and only for the writer's verbatim words.
 *
 * Pure and total. No model, no read, no storage.
 */

/** Fewer than this is a tweak, which Light already permits; it is also too short to prove authorship. */
export const WRITERS_OWN_MIN_WORDS = 3;

const norm = (w: string): string =>
  w.toLowerCase().replace(/[‘’“”]/g, "'").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

const tokens = (text: string): string[] =>
  (text.match(/\S+/g) ?? []).map(norm).filter((t) => t.length > 0);

export function replacementIsWritersOwnWords(
  locusText: string,
  replacementText: string,
  writersMessage: string,
): boolean {
  const before = tokens(locusText);
  const after = tokens(replacementText);
  let prefix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) prefix += 1;
  let suffix = 0;
  while (
    suffix < before.length - prefix && suffix < after.length - prefix
    && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) suffix += 1;
  const changed = after.slice(prefix, after.length - suffix);
  if (changed.length < WRITERS_OWN_MIN_WORDS) return false;
  const said = tokens(writersMessage);
  for (let start = 0; start + changed.length <= said.length; start += 1) {
    let i = 0;
    while (i < changed.length && said[start + i] === changed[i]) i += 1;
    if (i === changed.length) return true;
  }
  return false;
}
