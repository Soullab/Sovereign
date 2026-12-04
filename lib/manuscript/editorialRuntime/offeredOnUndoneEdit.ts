/**
 * WAS THIS PROPOSAL OFFERED ON AN ACCEPTED EDIT THE WRITER HAS SINCE UNDONE?
 *
 * Walk 2026-12-03 (#1800 comment 7395748757, item 3; reproduced at 39cafe21d9). The writer used proposal A, asked
 * again, and MAIA offered B against A's wording, as the founder ruling of 2026-12-02 allows. The writer then undid A.
 * B's card was redrawn against the restored original, so a card offered as one change now read as two and carried A's
 * changes back in (in the walk, a sentence deletion the writer had just undone), with nothing saying its meaning had
 * moved. The card's arithmetic was true; what was missing was the fact that it was offered on wording no longer there.
 *
 * Nothing recorded which wording a proposal was offered against, so it is derived here from records that exist: when
 * the proposal was authored, and when each accepted edit of the same conversation was accepted and undone. All three
 * are the database's own `now()`.
 *
 * THE RULE. The edit a proposal was offered on is the accepted edit that stood when it was authored: accepted before
 * it, not yet undone then, the most recently accepted of those. The proposal is marked when that edit has since been
 * undone AND the wording that stands now is not that edit's wording (the writer may have used the same wording again,
 * in which case the proposal means what it meant).
 *
 * ⛔ A MARK, NOT A REFUSAL. "Use it" stays the writer's act and the card still shows exactly what it would change. The
 * mark makes the change of meaning visible. Withholding "Use it" here would be a further rule, not made in this change.
 * ⛔ Not marked: a proposal offered on the original wording, whatever was accepted later. That mirror case is open.
 * ⛔ Times order a proposal against Apply and Undo only. They never order versions; succession does (`supersedes`).
 *
 * Pure: no database, no clock of its own.
 */
export interface AcceptedEditAt {
  readonly wording: string;
  readonly acceptedAt: number;
  readonly undoneAt: number | null;
}

/** The accepted edit that stood at `at`, or null when the writer's original wording did. */
export function acceptedEditStandingAt(edits: readonly AcceptedEditAt[], at: number): AcceptedEditAt | null {
  let found: AcceptedEditAt | null = null;
  for (const edit of edits) {
    if (!Number.isFinite(edit.acceptedAt) || edit.acceptedAt >= at) continue;
    if (edit.undoneAt !== null && edit.undoneAt <= at) continue;
    if (found === null || edit.acceptedAt > found.acceptedAt) found = edit;
  }
  return found;
}

export function offeredOnUndoneEdit(
  authoredAt: number, edits: readonly AcceptedEditAt[], standingWordingNow: string | null,
): boolean {
  if (!Number.isFinite(authoredAt)) return false;
  const base = acceptedEditStandingAt(edits, authoredAt);
  if (base === null || base.undoneAt === null) return false;
  return standingWordingNow !== base.wording;
}
