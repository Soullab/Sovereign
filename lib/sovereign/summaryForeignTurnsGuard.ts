/**
 * Summary foreign-turns guard (#1819 / R20 #1793).
 *
 * A session summary is built from EVERY conversation turn under the session id
 * and stored on the session (then bridged into the owner's episodic memory).
 * If the id also holds another member's turns, that summary would carry the
 * other member's words into the owner's memory. So no summary is generated
 * for a session that holds turns of anyone other than its owner.
 *
 * Applied twice:
 *  - the stale-session sweeper never selects such a session (STALE_SESSION_CANDIDATES_SQL);
 *  - the summary worker re-checks every job before generating, whatever
 *    enqueued it (finalize, scribe end-session, sweeper, a stale re-queue).
 *
 * Same rule as #1793's FOREIGN_TURNS_IN_SESSION_SQL on the beta head.
 */

import { query } from '../db/postgres';

/**
 * Stale continuity sessions to close and enqueue. $1 = stale interval,
 * $2 = minimum turn count. Excludes any session holding a turn whose
 * user_id is not the session owner's.
 */
export const STALE_SESSION_CANDIDATES_SQL = `
    SELECT
      ms.id,
      ms.member_id,
      ms.last_activity_at::text,
      ms.mode,
      COUNT(ct.id)::text as turn_count
    FROM maia_sessions ms
    LEFT JOIN conversation_turns ct ON ct.session_id = ms.id
    WHERE ms.status = 'active'
      AND ms.member_id IS NOT NULL
      -- Sanctuary guard: mode must be NULL (unset) or explicitly 'continuity'.
      -- A != check silently excludes NULL rows in SQL — this is the safe version.
      AND (ms.mode IS NULL OR ms.mode = 'continuity')
      AND ms.last_activity_at < NOW() - $1::interval
      -- Foreign-turns guard: never summarize another member's words.
      AND NOT EXISTS (
        SELECT 1 FROM conversation_turns ft
         WHERE ft.session_id = ms.id
           AND ft.user_id::text IS DISTINCT FROM ms.member_id::text
      )
    GROUP BY ms.id, ms.member_id, ms.last_activity_at, ms.mode
    HAVING COUNT(ct.id) >= $2
    ORDER BY ms.last_activity_at ASC
    `;

/**
 * True when a summary job must NOT be generated: the session holds a turn
 * whose user_id is not the job's member (or, with no job member, not the
 * session owner's), or the job's member is not the session's recorded owner.
 * $1 = session id, $2 = job member id (may be NULL).
 */
export const SUMMARY_JOB_REFUSED_SQL = `
    SELECT (
      EXISTS (
        SELECT 1 FROM conversation_turns ct
         WHERE ct.session_id = $1
           AND ct.user_id::text IS DISTINCT FROM
               COALESCE($2::text, (SELECT member_id::text FROM maia_sessions WHERE id = $1))
      )
      OR EXISTS (
        SELECT 1 FROM maia_sessions
         WHERE id = $1
           AND $2::text IS NOT NULL
           AND member_id IS NOT NULL
           AND lower(member_id::text) <> lower($2::text)
      )
    ) AS refused`;

export async function summaryJobRefused(
  sessionId: string,
  memberId: string | null
): Promise<boolean> {
  const r = await query<{ refused: boolean }>(SUMMARY_JOB_REFUSED_SQL, [sessionId, memberId]);
  // Fail closed: an unreadable answer refuses the summary.
  return r.rows[0]?.refused !== false;
}
