import { query, queryWithExpectedRefusal, transaction, type TransactionClient } from '@/lib/db/postgres';
import { r20LedgerErrorCode, sealR20DeletionLedger } from '@/lib/recovery/r20DeletionLedger';
import { takeRecoveryCaptureLock } from '@/lib/manuscript/source/workDeletionRecord';
import { deleteMessage, sendMessage } from '@/lib/team/ChannelService';
import { isTeamMember } from '@/lib/team/teamMembership';
import {
  colabMessageBody,
  validateAnswerInput,
  type ColabKind,
  type JourneyAnswer,
  type JourneyAnswerForFounder,
} from './journey';

/**
 * WRITERS-STUDIO-SEMANTIC-FIELD-01 — tester journey field (server).
 *
 * Every function takes the authenticated member id and acts only on that
 * member's own rows. The founder view is the single exception and is gated on
 * members.admin_role = 'founder' (founder ruling 2026-11-01: founder only for
 * the beta). Nothing here reads manuscripts, MAIA conversations or sessions.
 */

type Row = {
  id: string;
  member_id: string;
  prompt_key: string;
  choice: string | null;
  answer: string;
  supersedes: string | null;
  withdrawn_at: string | null;
  colab_message_id: string | null;
  colab_kind: ColabKind | null;
  colab_shared_at: string | null;
  colab_live: boolean | null;
  created_at: string;
  member_name?: string | null;
};

const SELECT_ROWS = `
  SELECT a.id, a.member_id, a.prompt_key, a.choice, a.answer, a.supersedes, a.withdrawn_at,
         a.colab_message_id, a.colab_kind, a.colab_shared_at, a.created_at,
         (tm.id IS NOT NULL AND tm.deleted_at IS NULL) AS colab_live
    FROM writer_studio_journey_answers a
    LEFT JOIN team_messages tm ON tm.id = a.colab_message_id`;

function toAnswer(row: Row): JourneyAnswer {
  return {
    id: row.id,
    promptKey: row.prompt_key,
    choice: row.choice,
    answer: row.answer,
    supersedes: row.supersedes,
    withdrawnAt: row.withdrawn_at,
    colabKind: row.colab_kind,
    colabSharedAt: row.colab_shared_at,
    colabStillShared: Boolean(row.colab_message_id && row.colab_live),
    createdAt: row.created_at,
  };
}

/** The writer's own answers, every version, oldest first. Nothing about anyone else. */
export async function listOwnJourney(memberId: string): Promise<JourneyAnswer[]> {
  const r = await query<Row>(`${SELECT_ROWS} WHERE a.member_id = $1 ORDER BY a.created_at ASC`, [memberId]);
  return r.rows.map(toAnswer);
}

export async function isFounder(memberId: string): Promise<boolean> {
  const r = await query<{ founder: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM members WHERE id = $1 AND admin_role = 'founder') AS founder`,
    [memberId],
  );
  return r.rows[0]?.founder === true;
}

/**
 * Founder view: each writer's current answer per question. Withdrawn answers and
 * superseded versions are excluded — a withdrawn answer leaves every report.
 */
export async function listCurrentForFounder(): Promise<JourneyAnswerForFounder[]> {
  const r = await query<Row>(
    `SELECT a.id, a.member_id, a.prompt_key, a.choice, a.answer, a.supersedes, a.withdrawn_at,
            a.colab_message_id, a.colab_kind, a.colab_shared_at, a.created_at,
            (tm.id IS NOT NULL AND tm.deleted_at IS NULL) AS colab_live,
            COALESCE(m.name, m.username) AS member_name
       FROM writer_studio_journey_answers a
       JOIN members m ON m.id = a.member_id
       LEFT JOIN team_messages tm ON tm.id = a.colab_message_id
      WHERE a.withdrawn_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM writer_studio_journey_answers s WHERE s.supersedes = a.id)
      ORDER BY a.prompt_key, a.created_at DESC`,
  );
  return r.rows.map((row) => ({ ...toAnswer(row), memberName: row.member_name || 'A writer' }));
}

export type AnswerResult =
  | { ok: true; answer: JourneyAnswer }
  | { ok: false; refusal: 'unknown_prompt' | 'bad_choice' | 'empty' | 'too_long' | 'not_found' | 'not_current' };

/** Answer a question, or revise an earlier answer (a new version; the old one is kept). */
export async function addJourneyAnswer(
  memberId: string,
  input: { promptKey: unknown; choice?: unknown; answer: unknown; supersedes?: unknown; manuscriptId?: unknown },
): Promise<AnswerResult> {
  const valid = validateAnswerInput(input);
  if (!valid.ok) return valid;

  let supersedes: string | null = null;
  if (typeof input.supersedes === 'string' && input.supersedes) {
    const prior = await query<{ prompt_key: string; withdrawn_at: string | null; superseded: boolean }>(
      `SELECT a.prompt_key, a.withdrawn_at,
              EXISTS (SELECT 1 FROM writer_studio_journey_answers s WHERE s.supersedes = a.id) AS superseded
         FROM writer_studio_journey_answers a
        WHERE a.id = $1 AND a.member_id = $2`,
      [input.supersedes, memberId],
    );
    const row = prior.rows[0];
    if (!row || row.prompt_key !== valid.promptKey) return { ok: false, refusal: 'not_found' };
    if (row.withdrawn_at || row.superseded) return { ok: false, refusal: 'not_current' };
    supersedes = input.supersedes;
  }

  let manuscriptId: string | null = null;
  if (typeof input.manuscriptId === 'string' && input.manuscriptId) {
    const owned = await query('SELECT 1 FROM member_manuscripts WHERE id = $1 AND member_id = $2', [input.manuscriptId, memberId]);
    if (owned.rows.length !== 1) return { ok: false, refusal: 'not_found' };
    manuscriptId = input.manuscriptId;
  }

  // Two revisions of the same version racing: the unique index admits one; the
  // other is the ordinary "no longer current" refusal, not a server error.
  const inserted = await queryWithExpectedRefusal<{ id: string }>(
    `INSERT INTO writer_studio_journey_answers (member_id, prompt_key, choice, answer, manuscript_id, supersedes)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [memberId, valid.promptKey, valid.choice, valid.answer, manuscriptId, supersedes],
    { fragment: 'writer_studio_journey_answers_supersedes_once', why: 'concurrent revision of the same version' },
  );
  if (inserted.refused) return { ok: false, refusal: 'not_current' };
  const r = await query<Row>(`${SELECT_ROWS} WHERE a.id = $1`, [inserted.result.rows[0]!.id]);
  return { ok: true, answer: toAnswer(r.rows[0]!) };
}

/** Re-apply record kind (R20, #1793 W7). It names no table, so the restore's row
 *  sweep and the tombstone insert refusal both skip it; the governed restore
 *  re-applies the withdrawal instead (scripts/restore-governed.sh). */
export const JOURNEY_ANSWER_WITHDRAWN = 'writer_studio_journey_answers:withdrawn';
const JOURNEY_WITHDRAWAL_NOTE = 'Writer journey answer withdrawn by verified member request';
const COLAB_WITHDRAWN_REASON = 'withdrawn by its author from the beta journey';

/**
 * Withdraw the writer's answer to a question: every version of it leaves every
 * report (otherwise an earlier version would resurface as current). A copy
 * shared to Co-Lab is removed there too, as the author's own soft delete.
 *
 * R20 (#1793 W7): the withdrawal, the Co-Lab soft delete and the re-apply record
 * commit together, so a governed restore of an older backup withdraws the answer
 * and hides its Co-Lab copy again. The recovery ledger is sealed write-ahead as
 * the LAST statement of that transaction, as the Sanctuary purge does: if the
 * seal cannot be written, nothing is withdrawn and the call fails (fail closed),
 * so a withdrawal is never committed without the record a restore needs. The
 * seal is confirmed after commit; a missed confirmation is settled by the next
 * seal, and a governed restore refuses until then.
 */
export async function withdrawJourneyAnswer(
  memberId: string,
  answerId: string,
  seal: (tx?: TransactionClient) => Promise<unknown> = (tx) => sealR20DeletionLedger(undefined, tx),
): Promise<{ ok: true; withdrawn: number } | { ok: false; refusal: 'not_found' }> {
  const target = await query<{ prompt_key: string }>(
    'SELECT prompt_key FROM writer_studio_journey_answers WHERE id = $1 AND member_id = $2',
    [answerId, memberId],
  );
  const promptKey = target.rows[0]?.prompt_key;
  if (!promptKey) return { ok: false, refusal: 'not_found' };

  const result = await transaction(async (tx) => {
    await takeRecoveryCaptureLock(tx);
    const versions = await tx.query<{ id: string; colab_message_id: string | null }>(
      `SELECT id, colab_message_id FROM writer_studio_journey_answers
        WHERE member_id = $1 AND prompt_key = $2
        FOR UPDATE`,
      [memberId, promptKey],
    );
    const updated = await tx.query(
      `UPDATE writer_studio_journey_answers SET withdrawn_at = now()
        WHERE member_id = $1 AND prompt_key = $2 AND withdrawn_at IS NULL`,
      [memberId, promptKey],
    );
    const messageIds = versions.rows.map((v) => v.colab_message_id).filter((id): id is string => !!id);
    const hidden = messageIds.length === 0 ? { rowCount: 0 } : await tx.query(
      `UPDATE team_messages
          SET deleted_at = NOW(), deleted_by = $2, deleted_reason = $3
        WHERE id = ANY($1::uuid[]) AND sender_id = $2 AND deleted_at IS NULL`,
      [messageIds, memberId, COLAB_WITHDRAWN_REASON],
    );
    const changed = (updated.rowCount ?? 0) + (hidden.rowCount ?? 0);
    if (changed > 0) {
      const manifest = await tx.query<{ id: string }>(
        `INSERT INTO deletion_manifests (reason_class, authorized_by, executed_at, note)
         VALUES ('member_deletion', 'verified-member-self-service', now(), $1)
         RETURNING id`,
        [JOURNEY_WITHDRAWAL_NOTE],
      );
      const manifestId = manifest.rows[0]?.id;
      if (!manifestId) throw new Error('r20_manifest_not_created');
      await tx.query(
        `INSERT INTO provenance_tombstones (manifest_id, object_kind, object_id)
         SELECT $1::uuid, $2, v FROM unnest($3::text[]) AS v
         ON CONFLICT (object_kind, object_id) DO NOTHING`,
        [manifestId, JOURNEY_ANSWER_WITHDRAWN, versions.rows.map((v) => v.id)],
      );
      // Write-ahead seal: the LAST statement before commit. A failure rolls the withdrawal back.
      await seal(tx);
    }
    return { withdrawn: updated.rowCount ?? 0, recorded: changed > 0 };
  });

  if (result.recorded) {
    try {
      await seal();
    } catch (error) {
      // The withdrawal and its seal committed; only the confirmation is outstanding.
      console.error('[writers-studio/journey] R20 seal confirmation pending', { code: r20LedgerErrorCode(error) });
    }
  }
  return { ok: true, withdrawn: result.withdrawn };
}

export type ShareResult =
  | { ok: true; answer: JourneyAnswer }
  | { ok: false; refusal: 'colab_not_open' | 'not_a_member' | 'not_found' | 'not_current' | 'already_shared' };

/** The configured Beta Co-Lab channel, or null. Fails closed when unset or not team-scoped. */
export async function journeyColabChannel(): Promise<{ channelId: string; teamId: string } | null> {
  const channelId = process.env.WRITERS_STUDIO_JOURNEY_COLAB_CHANNEL_ID?.trim();
  if (!channelId) return null;
  const r = await query<{ team_id: string | null; archived_at: string | null }>(
    'SELECT team_id, archived_at FROM team_channels WHERE id = $1',
    [channelId],
  );
  const row = r.rows[0];
  if (!row?.team_id || row.archived_at) return null;
  return { channelId, teamId: row.team_id };
}

/** Is sharing available to this writer right now? (Configured channel + membership of its Co-Lab.) */
export async function colabShareAvailability(memberId: string): Promise<'open' | 'colab_not_open' | 'not_a_member'> {
  const colab = await journeyColabChannel();
  if (!colab) return 'colab_not_open';
  return (await isTeamMember(colab.teamId, memberId)) ? 'open' : 'not_a_member';
}

/**
 * Share the writer's current answer to the Beta Co-Lab, under their name, as the
 * kind they chose. This is the only path by which journey words reach Co-Lab.
 */
export async function shareJourneyAnswer(memberId: string, answerId: string, kind: ColabKind): Promise<ShareResult> {
  const colab = await journeyColabChannel();
  if (!colab) return { ok: false, refusal: 'colab_not_open' };
  if (!(await isTeamMember(colab.teamId, memberId))) return { ok: false, refusal: 'not_a_member' };

  const r = await query<{
    prompt_key: string; answer: string; withdrawn_at: string | null;
    colab_message_id: string | null; superseded: boolean;
  }>(
    `SELECT a.prompt_key, a.answer, a.withdrawn_at, a.colab_message_id,
            EXISTS (SELECT 1 FROM writer_studio_journey_answers s WHERE s.supersedes = a.id) AS superseded
       FROM writer_studio_journey_answers a
      WHERE a.id = $1 AND a.member_id = $2`,
    [answerId, memberId],
  );
  const row = r.rows[0];
  if (!row) return { ok: false, refusal: 'not_found' };
  if (row.withdrawn_at || row.superseded) return { ok: false, refusal: 'not_current' };
  if (row.colab_message_id) return { ok: false, refusal: 'already_shared' };

  const message = await sendMessage(
    colab.channelId,
    memberId,
    colabMessageBody(kind, row.prompt_key, row.answer),
    undefined,
    kind === 'question' ? 'question' : 'build',
  );
  // Record the share only if this answer is still unshared and current. A double
  // submit (or a withdrawal in between) records nothing here, so the copy just
  // posted is removed again: no Co-Lab message may exist that the answer does not own.
  const recorded = await query(
    `UPDATE writer_studio_journey_answers
        SET colab_message_id = $3, colab_kind = $4, colab_shared_at = now()
      WHERE id = $1 AND member_id = $2 AND colab_message_id IS NULL AND withdrawn_at IS NULL`,
    [answerId, memberId, message.id, kind],
  ).catch(async (error) => {
    await deleteMessage(colab.channelId, message.id, memberId, 'beta journey share was not recorded');
    throw error;
  });
  if ((recorded.rowCount ?? 0) !== 1) {
    await deleteMessage(colab.channelId, message.id, memberId, 'beta journey answer was already shared or withdrawn');
    return { ok: false, refusal: 'already_shared' };
  }
  const after = await query<Row>(`${SELECT_ROWS} WHERE a.id = $1`, [answerId]);
  return { ok: true, answer: toAnswer(after.rows[0]!) };
}
