/**
 * When the writer has taken MAIA's wording onto the page and it stands there now.
 *
 * Founder direction 2026-12-02: the conversation continues across an accepted edit. The writer can say, straight after
 * "Use it", "That's closer to what I mean. Let's explore it further", and MAIA must know exactly what they mean.
 * `assembly.ts` establishes the fact (the page no longer reads the original; one of this chain's own applied, not-undone
 * versions stands on it exactly once) and the locus block tells MAIA which wording is which.
 *
 * ⛔ WHAT SHE MAY NOT DO YET, AND WHY IT IS SAID TO HER: a proposal on this chain replaces the chain's ORIGINAL wording
 * (`revisionAuthorization/store.ts` locates the frozen expected text). That wording is no longer on the page, so a second
 * "Use it" would be refused as "work moved". Until an edit permission can be bound to the standing wording (a ruling the
 * founder has not made), a further proposal here would be a card that cannot be used. So while an applied edit stands,
 * this turn is reply-only, and MAIA tells the writer the two real ways to change the wording again. Honest, not final.
 */
export function appliedEditStandsInstruction(): string {
  return [
    'THE WRITER HAS TAKEN YOUR WORDING ONTO THE PAGE, AND IT STANDS THERE NOW.',
    'Stay in this conversation with them. Talk about what changed, what the change does, and where they want to go next. If they say it is closer, or not yet right, take that as a real reading of the change and answer it.',
    'You cannot offer a new proposal in this reply: the Studio can apply one of your edits to this passage at a time, and one is applied.',
    'If they want the wording changed again, say so plainly and once: they can change the words themselves on the page, or press Undo to return to their original wording and ask you for another edit. Never suggest a further edit is on its way.',
    'Describe any further change in plain words. Use quotation marks only around words that are in the text you were given.',
  ].join('\n');
}
