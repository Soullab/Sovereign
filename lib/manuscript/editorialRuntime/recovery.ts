import { transaction, query } from '@/lib/db/postgres';
import { saveSectionInTransaction } from '@/lib/manuscript/sections/saveSection';
import { splitStoredSection } from '@/lib/manuscript/sections/sectionProjection';
import { placedAfter, standsInPlace, uniqueIndex } from '@/lib/manuscript/placeAnchor';
import { newestApplicationOf, standingApplicationOf, type AcceptedApplication } from './standingApplication';

export interface ApplicationRecovery {
  authorizationId: string; versionId: string; resultingVersion: number;
  undone: boolean; canUndo: boolean;
  /** The standing wording is on the page once, where this edit put it. Absent when there is no snapshot to know by. */
  atItsPlace?: boolean;
  /**
   * `atItsPlace` is false for two different facts, and only this one is about the text AROUND the passage: the
   * standing wording is on the page exactly once, and the place check could not confirm it is where the edit put it
   * (the writer changed text on both sides of it; `placeAnchor.ts`). The passage itself may be untouched.
   * Absent when the wording is gone or appears more than once: then the passage, or the page, did change.
   *
   * Walk 2026-12-04 (#1800 comment 7426112830): with this state folded into "changed by hand", MAIA was told the
   * writer changed the passage (untrue) and the Studio opened a new conversation in place of the earlier one.
   * ⛔ It confirms nothing. "Use it" and Undo are judged exactly as before, and are refused here exactly as before.
   */
  placeUnconfirmed?: true;
  /**
   * The exact words this accepted edit replaced, from its own permission record (`expected_text`). Present only for an
   * edit that stands. For the card of the wording the writer used: what it changed is these words, not the page as it
   * reads now (which is the wording itself, so the card read "No change to your words"; walk 2026-12-03).
   */
  replacedText?: string;
}

/** One accepted edit of a conversation, with when it was accepted and, if it was, when it was undone. */
export interface AcceptedEditEvent {
  readonly wording: string;
  readonly acceptedAt: number;
  readonly undoneAt: number | null;
  readonly resultingVersion: number;
}

/**
 * A conversation's accepted edits, for `offeredOnUndoneEdit.ts`. Member-scoped in the statement. The times are the
 * database's own `now()` at Apply and at Undo, the same clock that stamps a proposal's `authored_at`.
 */
export async function readAcceptedEdits(memberId: string, threadId: string): Promise<AcceptedEditEvent[]> {
  const r = await query<{ formulation: string; accepted_at: Date; undone_at: Date | null; resulting_version: number | string }>(
    `SELECT v.formulation, a.accepted_at, r.undone_at, a.resulting_version
       FROM ask_threads t
       JOIN manuscript_revision_authorizations a
         ON a.proposal_chain_id = t.proposal_chain_id AND a.member_id = t.member_id
       JOIN proposal_versions v ON v.id = a.proposal_version_id AND v.chain_id = a.proposal_chain_id
       LEFT JOIN manuscript_application_recovery r ON r.authorization_id = a.id
      WHERE t.id = $1 AND t.member_id = $2 AND a.accepted_at IS NOT NULL`, [threadId, memberId]);
  return r.rows.map((row) => ({
    wording: row.formulation,
    acceptedAt: new Date(row.accepted_at).getTime(),
    undoneAt: row.undone_at === null ? null : new Date(row.undone_at).getTime(),
    resultingVersion: Number(row.resulting_version),
  }));
}

export interface UndoVersionState {
  currentVersion: number;
  resultingVersion: number;
  lastIdempotencyOp: string | null;
  lastIdempotencyResponse: unknown;
}

/**
 * Undo normally requires the draft to remain at the application version.
 * One exception is a single server checkpoint taken immediately afterwards so
 * Review can read the applied text. A checkpoint snapshots bytes but does not
 * author new wording. Any other version movement still refuses.
 */
export function undoBaseVersion(state: UndoVersionState): number | null {
  if (state.currentVersion === state.resultingVersion) return state.currentVersion;
  if (state.currentVersion !== state.resultingVersion + 1) return null;
  if (state.lastIdempotencyOp !== 'save') return null;
  const response = state.lastIdempotencyResponse;
  if (!response || typeof response !== 'object' || Array.isArray(response)) return null;
  const record = response as Record<string, unknown>;
  if (record.checkpointed !== true || Number(record.revisionId) !== state.currentVersion) return null;
  return state.currentVersion;
}

/**
 * The conversation's application as its reader should see it.
 *
 * Founder ruling 2026-12-02: Undo steps back through a conversation's accepted edits, most recent first. So this returns
 * the application that STANDS (the newest not undone; `standingApplication.ts`), with whether it can be undone now. After
 * a second edit is undone, the first is what stands and is offered for Undo in its turn. When nothing stands it returns
 * the newest application, undone, as before. With at most one accepted edit this is exactly the earlier behaviour.
 */
export async function readApplicationRecovery(
  memberId: string, threadId: string,
  /** Internal: receives the standing wording when, and only when, it was read and found in place. */
  wordingOut?: { wording: string | null },
): Promise<ApplicationRecovery | null> {
  const result = await query<{
    id: string; proposal_version_id: string; resulting_version: number; expected_text: string;
    undone_at: Date | null; undone_to_version: number | null; current_version: number; has_snapshot: boolean;
    last_idempotency_op: string | null; last_idempotency_response: unknown;
  }>(`SELECT a.id, a.proposal_version_id, a.resulting_version, a.expected_text, r.undone_at, r.resulting_version AS undone_to_version,
      d.version AS current_version, d.last_idempotency_op, d.last_idempotency_response,
      (r.authorization_id IS NOT NULL) AS has_snapshot
    FROM ask_threads t JOIN manuscript_revision_authorizations a
      ON a.proposal_chain_id = t.proposal_chain_id AND a.member_id = t.member_id
    JOIN manuscript_working_drafts d ON d.id = a.draft_id AND d.member_id = a.member_id
    LEFT JOIN manuscript_application_recovery r ON r.authorization_id = a.id
    WHERE t.id = $1 AND t.member_id = $2 AND a.accepted_at IS NOT NULL
    ORDER BY a.resulting_version DESC`, [threadId, memberId]);
  const first = result.rows[0];
  if (!first) return null;
  const applications: AcceptedApplication[] = result.rows.map((row) => ({
    authorizationId: row.id, versionId: row.proposal_version_id,
    resultingVersion: Number(row.resulting_version), hasSnapshot: row.has_snapshot,
    undone: row.undone_at !== null,
    undoneToVersion: row.undone_to_version === null ? null : Number(row.undone_to_version),
  }));
  const standing = standingApplicationOf(applications);
  if (!standing) {
    const newest = newestApplicationOf(applications)!;
    return { authorizationId: newest.authorizationId, versionId: newest.versionId,
      resultingVersion: newest.resultingVersion, undone: newest.undone, canUndo: false };
  }
  const base = undoBaseVersion({
    currentVersion: Number(first.current_version),
    resultingVersion: standing.settledAtVersion,
    lastIdempotencyOp: first.last_idempotency_op,
    lastIdempotencyResponse: first.last_idempotency_response,
  });
  /* ⭐ Undo is offered only when Undo would be admitted (review 2026-12-02): `undoApplication` also requires the
     section to read exactly what this edit left (`after_body`). ⭐ And the standing wording counts as the passage only
     where this edit put it (founder 2026-12-03; `placeAnchor.ts`): the same words standing once somewhere else in the
     section are not the passage. ⛔ A read, not a lock: Undo and Apply themselves are still the judges.
     ⛔ No snapshot (an application older than snapshots): the place is not known, and is reported as not known. */
  const replaced = result.rows.find((row) => row.id === standing.application.authorizationId)?.expected_text;
  let bodyStands = false;
  let atItsPlace: boolean | undefined;
  let placeUnconfirmed = false;
  if (standing.application.hasSnapshot) {
    const page = await query<{
      after_body: string; before_body: string; replaced: string; formulation: string; text: string; heading: string | null;
    }>(
      `SELECT r.after_body, r.before_body, a.expected_text AS replaced, v.formulation, s.text, ms.heading
         FROM manuscript_revision_authorizations a
         JOIN manuscript_application_recovery r ON r.authorization_id = a.id
         JOIN proposal_versions v ON v.id = a.proposal_version_id AND v.chain_id = a.proposal_chain_id
         JOIN manuscript_draft_sections s ON s.id = a.target_section_id AND s.draft_id = a.draft_id
         LEFT JOIN manuscript_sections ms ON ms.id = s.source_section_id
        WHERE a.id = $1 AND a.member_id = $2`, [standing.application.authorizationId, memberId]);
    const row = page.rows[0];
    const split = row ? splitStoredSection(row.text, row.heading) : null;
    bodyStands = Boolean(base !== null && row && split && split.body === row.after_body);
    const placed = row ? placedAfter(row.before_body, row.replaced, row.formulation) : null;
    atItsPlace = Boolean(row && split && placed && standsInPlace(split.body, row.formulation, placed));
    /* ⛔ Only when the snapshot could place the passage (`placed`): with no known place there is nothing to compare,
       and "the text around it is not as it was" would be a claim with nothing behind it (review 2026-12-04). */
    placeUnconfirmed = Boolean(!atItsPlace && row && split && placed && row.formulation.length > 0
      && uniqueIndex(split.body, row.formulation) !== null);
    if ((atItsPlace || placeUnconfirmed) && row && wordingOut) wordingOut.wording = row.formulation;
  }
  return { authorizationId: standing.application.authorizationId, versionId: standing.application.versionId,
    resultingVersion: standing.application.resultingVersion, undone: false,
    canUndo: bodyStands, ...(atItsPlace === undefined ? {} : { atItsPlace }),
    ...(placeUnconfirmed ? { placeUnconfirmed: true as const } : {}),
    ...(typeof replaced === 'string' ? { replacedText: replaced } : {}) };
}
/**
 * The wording a conversation's standing accepted edit put on the page, when the server has read the page and found it
 * there, once, where the edit put it. Null in every other case, including "not known" (no snapshot).
 *
 * For OFFERING A CONVERSATION BACK (founder 2026-12-03: "Yes, offer it back"): after an accepted edit, the passage's
 * words are no longer the ones the conversation opened on, so a writer who selects the passage as it now reads was
 * matched to nothing and given a new conversation. This is what such a selection is compared with.
 * ⛔ It names nothing and binds nothing. The surface still verifies the conversation through its own bound read.
 */
export async function standingWordingInPlace(memberId: string, threadId: string): Promise<string | null> {
  const out: { wording: string | null } = { wording: null };
  const recovery = await readApplicationRecovery(memberId, threadId, out);
  if (!recovery || recovery.undone || recovery.atItsPlace !== true) return null;
  return out.wording !== null && out.wording.length > 0 ? out.wording : null;
}
/**
 * The wording a conversation is OFFERED BACK for, beside its original passage: its standing accepted edit's wording
 * when the page reads it exactly once, whether the server confirmed its place (`atItsPlace`) or could not because the
 * text around it changed (`placeUnconfirmed`). Null in every other case.
 *
 * ⛔ Offering back only. A conversation offered back with its place unconfirmed can be read and talked in; the server
 * still applies nothing there. ⛔ It names nothing and binds nothing: the surface verifies through its own bound read.
 * ⚠️ In the case the place check guards against (the passage rewritten and identical words typed elsewhere), this
 * offers the conversation on those other words. Nothing can be applied there, so no text can change.
 */
export async function standingWordingForOfferingBack(memberId: string, threadId: string): Promise<string | null> {
  const out: { wording: string | null } = { wording: null };
  const recovery = await readApplicationRecovery(memberId, threadId, out);
  if (!recovery || recovery.undone) return null;
  if (recovery.atItsPlace !== true && recovery.placeUnconfirmed !== true) return null;
  return out.wording !== null && out.wording.length > 0 ? out.wording : null;
}
export type RecoveryOutcome =
  | { kind: 'undone'; resultingVersion: number }
  | { kind: 'refused'; reason: 'unknown_application' | 'already_undone' | 'work_moved' | 'section_unreadable' | 'write_refused' };
/** The gesture supplies only a receipt id; all text and location come from server custody.
 * Lock order matches application: authorization, then draft. The section writer,
 * receipt and reversal are one transaction. Later authored writes cause refusal;
 * one immediate server checkpoint for Review does not masquerade as new writing.
 */
export async function undoApplication(memberId: string, authorizationId: string): Promise<RecoveryOutcome> {
  return transaction(async tx => {
    const result = await tx.query<{
      id: string; proposal_chain_id: string; work_id: string; draft_id: string; target_section_id: string; resulting_version: number;
      before_body: string; after_body: string; undone_at: Date | null;
    }>(`SELECT a.id, a.proposal_chain_id, a.work_id, a.draft_id, a.target_section_id, a.resulting_version,
        r.before_body, r.after_body, r.undone_at
      FROM manuscript_revision_authorizations a
      JOIN manuscript_application_recovery r ON r.authorization_id = a.id
      WHERE a.id = $1 AND a.member_id = $2 AND a.accepted_at IS NOT NULL
      FOR UPDATE OF a, r`, [authorizationId, memberId]);
    const a = result.rows[0];
    if (!a) return { kind: 'refused', reason: 'unknown_application' };
    if (a.undone_at) return { kind: 'refused', reason: 'already_undone' };
    /* ⭐ MOST RECENT FIRST (founder ruling 2026-12-02). An edit may be undone only when every edit this conversation
       accepted after it has already been undone. Then the draft should be where the newest of those undos left it,
       not at this edit's own version. ⛔ A newer accepted edit that still stands refuses this one outright: undoing
       underneath it would restore a body that no longer exists. The body check below is still the final word. */
    const later = await tx.query<{ undone_at: Date | null; undone_to_version: number | null }>(
      `SELECT r2.undone_at, r2.resulting_version AS undone_to_version
         FROM manuscript_revision_authorizations a2
         LEFT JOIN manuscript_application_recovery r2 ON r2.authorization_id = a2.id
        WHERE a2.proposal_chain_id = $1 AND a2.member_id = $2 AND a2.accepted_at IS NOT NULL
          AND a2.resulting_version > $3`, [a.proposal_chain_id, memberId, a.resulting_version]);
    if (later.rows.some((row) => row.undone_at === null || row.undone_to_version === null)) {
      return { kind: 'refused', reason: 'work_moved' };
    }
    const settledAtVersion = later.rows.reduce(
      (newest, row) => Math.max(newest, Number(row.undone_to_version)), Number(a.resulting_version));
    const draft = await tx.query<{
      version: number; last_idempotency_op: string | null; last_idempotency_response: unknown;
    }>(
      `SELECT version, last_idempotency_op, last_idempotency_response
         FROM manuscript_working_drafts
        WHERE id = $1 AND member_id = $2 FOR UPDATE`, [a.draft_id, memberId]);
    const current = draft.rows[0];
    const baseVersion = current ? undoBaseVersion({
      currentVersion: Number(current.version),
      resultingVersion: settledAtVersion,
      lastIdempotencyOp: current.last_idempotency_op,
      lastIdempotencyResponse: current.last_idempotency_response,
    }) : null;
    if (baseVersion === null) return { kind: 'refused', reason: 'work_moved' };
    const section = await tx.query<{ text: string; heading: string | null }>(
      `SELECT s.text, ms.heading FROM manuscript_draft_sections s
       LEFT JOIN manuscript_sections ms ON ms.id = s.source_section_id
       WHERE s.id = $1 AND s.draft_id = $2`, [a.target_section_id, a.draft_id]);
    const row = section.rows[0];
    const split = row && splitStoredSection(row.text, row.heading);
    if (!split) return { kind: 'refused', reason: 'section_unreadable' };
    if (split.body !== a.after_body) return { kind: 'refused', reason: 'work_moved' };
    const saved = await saveSectionInTransaction(
      tx, a.work_id, memberId, a.target_section_id, a.before_body, baseVersion,
    );
    if (saved.status !== 'saved' || saved.version === undefined) return { kind: 'refused', reason: 'write_refused' };
    await tx.query('UPDATE manuscript_application_recovery SET undone_at = now(), resulting_version = $2 WHERE authorization_id = $1', [a.id, saved.version]);
    return { kind: 'undone', resultingVersion: saved.version };
  });
}
