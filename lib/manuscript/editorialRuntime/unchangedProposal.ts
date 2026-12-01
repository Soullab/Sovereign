/**
 * THE UNCHANGED-PROPOSAL LAW (founder ruling 2026-12-01, #1800 comment 7326127161).
 *
 * ⭐⭐ WHAT THIS FILE REFUSES, STATED EXACTLY:
 *
 *   MAIA's `reply_with_proposal` candidate is BYTE-IDENTICAL to the passage this
 *   conversation is about (`invocation.locusText`, the chain's frozen expected text).
 *   A "proposal" that changes nothing is not an edit. Persisted, it renders as a card
 *   reading "No change to your words" under a reply that may describe a change, so the
 *   card contradicts MAIA (production re-walk 2026-12-01, #1800 comment 7321903496).
 *   The card diffs the same frozen text byte-exactly, so the law and the card agree.
 *
 * ⛔ NOT THIS FILE'S BUSINESS:
 *
 *   · a repeat of MAIA's own preceding proposal. That is EA-NOOP-ADJUSTMENT-01
 *     (`noopProposal.ts`), which compares against a predecessor version and is
 *     deliberately silent on a first proposal. This law compares against the passage
 *     and needs no predecessor, so it also covers the first proposal in a chain.
 *   · normalized equality (whitespace, case, punctuation). Exact bytes only, the same
 *     bound the no-op law's governing review set. A candidate that differs only in
 *     whitespace is not refused here; widening that is a separate ruling.
 *   · whether MAIA's reply truthfully describes the proposal. Nothing here reads `reply`.
 *   · whether the page still reads the passage. The CALLER (`turn.ts`) does not apply
 *     this law when the page is known to have moved on, because wording equal to the
 *     original is then a restoration. This function is told nothing about the page.
 *
 * ⛔⛔ REFUSES THE WHOLE TURN, like the no-op and scope laws: never downgraded to
 * `reply_only`, never repaired by keeping `reply` alone. MAIA's reply and proposal are
 * not persisted. The writer's own turn was already saved and the model call already made.
 *
 * Pure and total: no database, no model, no clock.
 */

/** ⛔ One reason, naming exactly the defect this law refuses. */
export type UnchangedProposalReason = 'unchanged_editorial_proposal';

export type UnchangedProposalVerdict =
  | { readonly isUnchanged: false }
  | {
      readonly isUnchanged: true;
      readonly reason: UnchangedProposalReason;
      /** Writer-facing. Says what happened and what to do; discloses no wording. */
      readonly detail: string;
    };

/* Says only what this law knows: the offered wording equals the passage the conversation is
   about. It does not say "as it stands on your page", which this law cannot see. */
export const UNCHANGED_PROPOSAL_DETAIL =
  'The wording MAIA offered is the same as the passage you are discussing, so it was not '
  + 'added as an edit. Nothing in your writing was changed. Ask her again, or tell her what '
  + 'you would like to be different.';

export function evaluateUnchangedProposal(
  locusText: string,
  candidateReplacementText: string,
): UnchangedProposalVerdict {
  if (candidateReplacementText !== locusText) return { isUnchanged: false };
  return { isUnchanged: true, reason: 'unchanged_editorial_proposal', detail: UNCHANGED_PROPOSAL_DETAIL };
}
