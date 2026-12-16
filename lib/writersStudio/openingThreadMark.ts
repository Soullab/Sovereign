/** Is this the conversation a Work began from? Read from the server's record of her turns, never from the request. */
/** A MAIA turn said in the New Work conversation, before the Work had any writing: she read none of it for this answer. */
export function isOpeningTurn(turn: { speaker: string; answerProvenance?: unknown }): boolean {
  return turn.speaker === 'maia'
    && typeof (turn.answerProvenance as { opening?: { livingWorkId?: unknown } } | null)?.opening?.livingWorkId === 'string';
}

export function isOpeningThread(thread: { turns: readonly { speaker: string; answerProvenance?: unknown }[] }): boolean {
  return thread.turns.some((t) => t.speaker === 'maia'
    && typeof (t.answerProvenance as { opening?: { livingWorkId?: unknown } } | null)?.opening?.livingWorkId === 'string');
}
