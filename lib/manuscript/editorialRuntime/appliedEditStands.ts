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
