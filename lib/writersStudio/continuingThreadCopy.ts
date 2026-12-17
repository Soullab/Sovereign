/**
 * The words on the "Relationship with MAIA" card in Write, while a continuing thread is chosen.
 *
 * Walk 2026-12-03 (#1800 comment 7395748757, item 8; seen again at 2cb949c82b): the card read "Continuing one relationship
 * across this Work", "Editorial acts can carry this relationship without merging distinct passages or Review findings" and
 * "2 carried acts". Those are the system's names for its own records. The writer is told the same facts in their words.
 *
 * ⛔ NO COUNT (review 2026-12-04). The number the card showed is every record in the thread: each time a passage
 * conversation was opened in it, each reply from MAIA, each Review question (lib/writers-studio/relationshipCustody.ts).
 * One passage conversation with six replies reads 7. Those records hold no words and are not removed when a conversation
 * is deleted, so "kept" would be untrue as well. No plain wording makes that number mean something to a writer, so the
 * card does not show it. The date the thread started is a fact the writer can use, and stays.
 * ⛔ A Review finding does not keep one conversation: each question about one is answered on its own, with no memory of
 * the last (app/api/writers-studio/review-discuss). The words say that and no more.
 *
 * Pure: no state, no reads.
 */
/* Short: the card's heading is a sentence and wraps, but a short one reads at a glance (walk 2026-12-04). */
export const CONTINUING_THREAD_HEADLINE = 'One continuing thread across this Work';

export const CONTINUING_THREAD_EXPLAINER =
  'Your work with MAIA here can join that thread. Each passage keeps its own conversation, and each question about a Review finding is answered on its own.';
