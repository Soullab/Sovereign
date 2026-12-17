/**
 * Does this reading of a conversation hold the writer's own turn at the index the server said it kept, and does the
 * conversation show it IN FULL?
 *
 * Walk 2026-12-03 (#1800 comment 7395748757, item 2): after a refusal the writer's message stood in the conversation AND
 * in the box it was typed in. The box may be cleared only when the conversation on screen really holds those words.
 * ⛔ By the server's own turn index and speaker. Never by comparing text, and never for a turn the reading lacks.
 * ⛔ Not for a long message (review 2026-12-03): the conversation shows a long turn shortened, with no way to open it
 *    there, so the box is then the only place the writer can read or copy all of what they wrote.
 */
/** A writer's turn longer than this is shown shortened in the conversation (`EditorialDancePanel`). */
export const TURN_SHOWN_IN_FULL_LIMIT = 400;

export function wordsHeldInThread(
  thread: { readonly turns: readonly { readonly turnIndex: number; readonly speaker: string; readonly body: string }[] } | null | undefined,
  memberTurnIndex: number | null | undefined,
): boolean {
  if (!thread || typeof memberTurnIndex !== 'number' || !Number.isInteger(memberTurnIndex)) return false;
  return thread.turns.some((turn) => turn.turnIndex === memberTurnIndex && turn.speaker === 'author'
    && turn.body.length <= TURN_SHOWN_IN_FULL_LIMIT);
}
