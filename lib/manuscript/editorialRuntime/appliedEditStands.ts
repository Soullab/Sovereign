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
 * What MAIA is told when an accepted edit's wording is on the page exactly once but the Studio can no longer confirm
 * it is the same PLACE, because the text around those words is not as it was (`recovery.placeUnconfirmed`). The same
 * gate as above: nothing is applied, so no proposal is offered.
 * ⛔ What differs is the account, and it asserts only what is established (walk and review 2026-12-04, #1800 comment
 * 7426112830): the usual cause is that the writer edited around an untouched passage, but the same reading results
 * when they rewrote the passage and the same words stand elsewhere. MAIA is told neither happened; she is told the
 * place is unconfirmed, and not to say the writer changed the passage.
 */
export function acceptedEditPlaceUnconfirmedInstruction(): string {
  return [
    'THE WRITER ACCEPTED AN EDIT HERE, AND THE STUDIO CAN NO LONGER CONFIRM THE PASSAGE\'S PLACE ON THE PAGE.',
    'The text around those words is not as it was when the edit was accepted. That is all that is established. Do not say they changed the passage: its wording may be exactly as the accepted edit left it. If they tell you what they changed, take their word for it.',
    'Stay in the conversation and answer what they ask. You cannot offer a replacement in this reply: without a confirmed place, the Studio could not apply one.',
    'If they want an edit, say so plainly and once: this conversation stays theirs to return to, and for a new edit they can start a new conversation on the passage as it reads now.',
    'Do not say what the page reads now. Use quotation marks only around words that are in the text you were given.',
  ].join('\n');
}
