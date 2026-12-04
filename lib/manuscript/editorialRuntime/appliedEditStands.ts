/**
 * What MAIA is told when an edit the writer accepted in this conversation stands on the page.
 *
 * Founder rulings 2026-12-02 (#1800 comment 7350608769): the conversation continues across "Use it"; MAIA's next
 * proposal may replace the standing wording; Undo steps back through the accepted edits, most recent first.
 *
 * The locus block already says WHICH version the page reads. This says how to behave about it. It grants nothing: whether
 * a proposal may be made at all is still the proposal policy and the Work-wide "MAIA asks, never rewrites" setting.
 *
 * ⛔ Undo is mentioned only when the server has established that Undo is possible now (`canUndo`). A writer is never sent
 * to a control that will refuse them.
 */
export function standingEditInstruction(canUndo: boolean): string {
  return [
    'THE WRITER HAS TAKEN AN EDIT FROM THIS CONVERSATION ONTO THE PAGE, AND IT STANDS THERE NOW.',
    'Stay in this conversation with them. Talk about what changed, what the change does, and where they want to go next. If they say it is closer, or not yet right, take that as a real reading of the change and answer it.',
    'If a further edit is wanted and you may propose one, your proposal replaces the wording that stands on the page now, whole: write the passage as it should read next, starting from what the page reads, not from the wording they had before.',
    canUndo
      ? 'Undo is available now and steps back through the edits they accepted here, most recent first. Mention it only if they ask or seem worried about losing something, and do not promise how far back it will reach.'
      : 'Do not tell them to press Undo: it may not be available for this edit now.',
    'Use quotation marks only around words that are in the text you were given.',
  ].join('\n');
}

/**
 * What MAIA is told when an accepted edit of this conversation was changed by hand afterwards.
 * The server will apply no proposal in this state, so none is offered: a card here would describe a change that
 * "Use it" refuses. ⛔ It grants nothing and blames nothing; the writer changing their own page is theirs to do.
 */
export function acceptedEditChangedInstruction(): string {
  return [
    'THE WRITER ACCEPTED AN EDIT HERE AND HAS SINCE CHANGED THE PASSAGE BY HAND.',
    'Stay in the conversation and answer what they ask. You cannot offer a replacement in this reply: the Studio no longer knows exactly which words on the page this conversation is about, so it could not apply one.',
    'If they want an edit, say so plainly and once: ask them to select the passage as it reads now, and you will work on that.',
    'Do not say what the page reads now. Use quotation marks only around words that are in the text you were given.',
  ].join('\n');
}

/**
 * What MAIA is told when the writer changed the text AROUND a passage whose accepted edit stands, so the Studio can no
 * longer confirm the passage's place (`recovery.placeUnconfirmed`). The same gate as above: nothing is applied, so no
 * proposal is offered. ⛔ What differs is the account: nothing establishes that the writer changed the passage, and
 * MAIA is told not to say so (walk 2026-12-04, #1800 comment 7426112830).
 */
export function acceptedEditPlaceUnconfirmedInstruction(): string {
  return [
    'THE WRITER ACCEPTED AN EDIT HERE AND HAS SINCE CHANGED THE TEXT AROUND THE PASSAGE.',
    'Do not say they changed the passage: nothing establishes that, and its wording may be exactly as the accepted edit left it.',
    'Stay in the conversation and answer what they ask. You cannot offer a replacement in this reply: with the surrounding text changed, the Studio cannot confirm which place on the page this conversation is about, so it could not apply one.',
    'If they want an edit, say so plainly and once: this conversation stays theirs to return to, and for a new edit they can start a new conversation on the passage as it reads now.',
    'Do not say what the page reads now. Use quotation marks only around words that are in the text you were given.',
  ].join('\n');
}
