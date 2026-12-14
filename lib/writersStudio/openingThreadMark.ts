/** Is this the conversation a Work began from? Read from the server's record of her turns, never from the request. */
export function isOpeningThread(thread: { turns: readonly { speaker: string; answerProvenance?: unknown }[] }): boolean {
  return thread.turns.some((t) => t.speaker === 'maia'
    && typeof (t.answerProvenance as { opening?: { livingWorkId?: unknown } } | null)?.opening?.livingWorkId === 'string');
}
