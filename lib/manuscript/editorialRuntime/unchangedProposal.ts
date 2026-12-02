/**
 * THE UNCHANGED-PROPOSAL LAW (founder rulings 2026-12-01, #1800 comment 7326127161, and 2026-12-02).
 *
 * ⭐⭐ WHAT THIS FILE DECIDES, STATED EXACTLY:
 *
 *   MAIA's `reply_with_proposal` candidate is BYTE-IDENTICAL to the passage this
 *   conversation is about (`invocation.locusText`, the chain's frozen expected text).
 *   A "proposal" that changes nothing is not an edit. Persisted, it renders as a card
 *   reading "No change to your words" under a reply that may describe a change, so the
 *   card contradicts MAIA (production re-walk 2026-12-01, #1800 comment 7321903496).
 *   The card diffs the same frozen text byte-exactly, so the law and the card agree.
 *
 * ⭐ WHAT THE CALLER (`turn.ts`) DOES WITH A POSITIVE VERDICT: withholds the proposal,
 * KEEPS MAIA's reply as a reply, and appends `note` to the stored turn, so the reply
 * never stands alone describing an edit that was not added: not after a reload, not on
 * another surface, and not in the history MAIA is given on her next turn. Founder, 2026-12-02: reject the
 * invalid editorial operation, preserve the conversation. (The first form of this law,
 * one day earlier, refused the whole turn and lost the reply; that is superseded.)
 *
 * ⛔ NOT THIS FILE'S BUSINESS:
 *
 *   · a repeat of MAIA's own preceding proposal. That is EA-NOOP-ADJUSTMENT-01
 *     (`noopProposal.ts`), which compares against a predecessor version, is silent on a
 *     first proposal, and still refuses the whole turn. Nothing here changes it.
 *   · normalized equality (whitespace, case, punctuation). Exact bytes only, the same
 *     bound the no-op law's governing review set. A candidate that differs only in
 *     whitespace still becomes a card; widening that is a separate ruling.
 *   · whether MAIA's reply truthfully describes the proposal. Nothing here reads `reply`.
 *   · whether the page still reads the passage. The verdict is the same either way,
 *     because the card is drawn against the same frozen text.
 *
 * Pure and total: no database, no model, no clock.
 */

export type UnchangedProposalVerdict =
  | { readonly isUnchanged: false }
  | {
      readonly isUnchanged: true;
      /** Appended to MAIA's stored reply. Marked as the Studio's words, not hers; discloses no wording. */
      readonly note: string;
    };

/* Says only what this law knows: the offered wording equals the passage the conversation is
   about. It does not say "as it stands on your page", which this law cannot see. */
export const UNCHANGED_PROPOSAL_NOTE =
  '(Studio note: no edit was added here. The wording offered as an edit was the same as the '
  + 'passage being discussed, so nothing in the writing was changed.)';

export function evaluateUnchangedProposal(
  locusText: string,
  candidateReplacementText: string,
): UnchangedProposalVerdict {
  if (candidateReplacementText !== locusText) return { isUnchanged: false };
  return { isUnchanged: true, note: UNCHANGED_PROPOSAL_NOTE };
}
