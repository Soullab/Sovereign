/**
 * The words on the "Relationship with MAIA" card in Write, while a continuing thread is chosen.
 *
 * Walk 2026-12-03 (#1800 comment 7395748757, item 8; seen again at 2cb949c82b): the card read "Continuing one relationship
 * across this Work", "Editorial acts can carry this relationship without merging distinct passages or Review findings" and
 * "2 carried acts". Those are the system's names for its own records. The writer is told the same facts in their words.
 *
 * What the number counts (lib/writers-studio/relationshipCustody.ts): every record kept in the thread, which is each time a
 * passage conversation was opened in it, each reply from MAIA in it, and each Review discussion. So it is not a count of
 * conversations and not a count of messages, and the words claim neither.
 *
 * Pure: no state, no reads.
 */
/* Short: the card's heading is one line and is cut off with an ellipsis beyond the panel's width (walk 2026-12-04). */
export const CONTINUING_THREAD_HEADLINE = 'One continuing thread across this Work';

export const CONTINUING_THREAD_EXPLAINER =
  'Your work with MAIA here can join that thread. Each passage and each Review finding still keeps its own conversation.';

export function continuingThreadKept(count: number): string {
  const n = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  if (n === 0) return 'nothing kept in it yet';
  return n === 1 ? '1 piece of work with MAIA kept in it' : `${n} pieces of work with MAIA kept in it`;
}
