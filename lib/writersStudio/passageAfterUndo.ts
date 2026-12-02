/**
 * After Undo: where the conversation's own passage sits in the restored section.
 *
 * Production walk 2026-12-02 (#1800 comment 7349102053; cause in comment 7349141057): after Undo the Studio let go of the
 * held passage. The conversation stage stayed open, and with nothing held the next message was taken to be about the WHOLE
 * SECTION, so it went to a different conversation without a word to the writer.
 *
 * Undo puts the page back to the wording the conversation is about, so the passage can be held again: the same words, at
 * their place in the refreshed text. This function only finds that place. It decides nothing else.
 *
 * ⛔ EXACT AND UNIQUE, OR NOTHING. The passage must occur exactly once, byte for byte. Not found, or found more than once,
 * returns null and the caller holds nothing: a hold on the wrong occurrence would send MAIA's next reply to words the writer
 * did not choose. No normalization, no nearest match.
 * ⛔ A conversation about the whole section needs no hold (the section is already the default), so that returns null too.
 *
 * Offsets are Unicode code points, the unit the Studio's held passages use (`Pc3HeldPassage`).
 * Pure: no state, no reads.
 */
export function passagePlaceAfterUndo(
  restoredSectionBody: string,
  conversationPassage: string | null | undefined,
): { start: number; end: number } | null {
  if (!conversationPassage || conversationPassage === restoredSectionBody) return null;
  const first = restoredSectionBody.indexOf(conversationPassage);
  if (first < 0) return null;
  if (restoredSectionBody.indexOf(conversationPassage, first + 1) >= 0) return null;
  const start = Array.from(restoredSectionBody.slice(0, first)).length;
  return { start, end: start + Array.from(conversationPassage).length };
}
