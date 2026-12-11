/**
 * SESSION FINALIZER
 *
 * The connective tissue between client closing ritual and the memory pipeline.
 *
 * Called when a session ends (closing ritual complete, timer expiry, or inactivity).
 * Determines whether to purge (Sanctuary) or enqueue summary (Continuity).
 *
 * Sanctuary path:
 *   1. Delete all conversation_turns for this session (proof of deletion)
 *   2. Write member_sessions row with mode='sanctuary', summary=NULL
 *
 * Continuity path:
 *   1. Ensure maia_sessions row exists (self-healing if client didn't register)
 *   2. Create member_sessions row with mode='continuity', summary=NULL (pending)
 *   3. Enqueue a job in session_summary_queue for the worker to generate the summary
 *
 * The worker will later:
 *   - Load turns from conversation_turns (they still exist for continuity)
 *   - Generate a structured summary via the sovereign model
 *   - Write the summary to member_sessions.summary
 */

import { SanctuaryPurgeRefused } from '../recovery/sanctuaryPurge';
import { memberRef } from '../privacy/memberRef';
import { NO_FOREIGN_SESSION_EVIDENCE_SQL } from '../recovery/sessionOwnership';
import { query } from '@/lib/db/postgres';
import { TurnsStore } from '@/lib/memory/stores/TurnsStore';
import { SessionSummaryStore } from '@/lib/memory/stores/SessionSummaryStore';

export interface FinalizeSessionInput {
  memberId: string;
  sessionId: string;
  isSanctuary: boolean;
  endedAt?: string | null;
}

export interface FinalizeSessionResult {
  ok: boolean;
  sanctuary: boolean;
  turnsDeleted?: number;
  queued?: boolean;
  sessionCreated?: boolean;
}

/**
 * Ensure maia_sessions row exists (self-healing).
 * Called before any operation that has FK dependency on maia_sessions.
 * Idempotent: ON CONFLICT DO UPDATE just touches last_activity_at.
 */
async function ensureMaiaSessionExists(
  sessionId: string,
  memberId: string,
  mode: 'continuity' | 'sanctuary'
): Promise<boolean> {
  try {
    const result = await query(
      `
      INSERT INTO maia_sessions (id, member_id, mode, privacy_mode, status, started_at, last_activity_at)
      SELECT $1, $2, $3, $4, 'closing', NOW(), NOW()
       WHERE EXISTS (SELECT 1 FROM maia_sessions WHERE id = $1)
          OR ${NO_FOREIGN_SESSION_EVIDENCE_SQL}
      ON CONFLICT (id) DO UPDATE SET
        last_activity_at = NOW(),
        status = 'closing'
      WHERE maia_sessions.member_id = EXCLUDED.member_id
      RETURNING (xmax = 0) AS was_inserted
      `,
      [sessionId, memberId || null, mode, mode === 'sanctuary' ? 'sanctuary' : 'standard']
    );

    // R20 #1793: a session owned by another member is never touched, and an
    // owner-less session is never adopted into a Sanctuary purge (nobody can
    // authorize destroying it; scribe end-session refuses the same case). The
    // conditional upsert above changed nothing in that case: refuse here,
    // before any other write.
    // R20 #1793 (F1, verification 4): ownership is never adopted (an owner-less
    // row stays owner-less, in every mode), and no row is self-healed for an id
    // that already holds a MAIA turn log or another member's turns (see
    // lib/recovery/sessionOwnership.ts). Either way nothing was written: refuse.
    if (result.rows.length === 0) throw new SanctuaryPurgeRefused('NOT_OWNER');

    const wasInserted = result.rows[0]?.was_inserted === true;
    if (wasInserted) {
      console.log(`🔧 [SessionFinalizer] Self-healed: created maia_sessions row for ${memberRef(sessionId)}`);
    }
    return wasInserted;
  } catch (err) {
    // Table might not exist yet - let caller handle
    console.error('[SessionFinalizer] Failed to ensure session exists:', (err as { code?: string })?.code ?? (err as Error)?.name ?? 'unknown');
    throw err;
  }
}

/**
 * Mark session as completed in maia_sessions.
 * This closes the session lifecycle: active → closing → completed
 */
async function markSessionCompleted(
  sessionId: string,
  memberId: string,
  endedAt: string | null
): Promise<void> {
  try {
    await query(
      `
      UPDATE maia_sessions
      SET status = 'completed',
          ended_at = $2,
          completed_at = $2
      WHERE id = $1 AND member_id::text = $3
      `,
      [sessionId, endedAt ? new Date(endedAt) : new Date(), memberId]
    );
    console.log(`✅ [SessionFinalizer] Session ${memberRef(sessionId)} marked as completed`);
  } catch (err) {
    // Non-fatal - session is still finalized even if we can't update status
    console.warn(`⚠️ [SessionFinalizer] Could not mark session ${memberRef(sessionId)} as completed:`, (err as { code?: string })?.code ?? (err as Error)?.name ?? 'unknown');
  }
}

export async function finalizeSession(
  input: FinalizeSessionInput
): Promise<FinalizeSessionResult> {
  const { memberId, sessionId, isSanctuary, endedAt = null } = input;

  // Self-healing: ensure maia_sessions row exists before FK operations
  const mode = isSanctuary ? 'sanctuary' : 'continuity';
  let sessionCreated = false;

  try {
    sessionCreated = await ensureMaiaSessionExists(sessionId, memberId, mode);
  } catch (err) {
    if (err instanceof SanctuaryPurgeRefused) throw err;
    // If maia_sessions table doesn't exist, continue anyway
    // The member_sessions write will still work
    console.warn('[SessionFinalizer] Could not ensure maia_session (table may not exist)');
  }

  if (isSanctuary) {
    // ═══════════════════════════════════════════════
    // SANCTUARY PATH: Purge turns, store metadata only
    // ═══════════════════════════════════════════════

    // 1. Owner-scoped, restore-durable purge (R20, #1793): this member's rows
    // only, never another member's. Throws (and purges nothing) if the deletion
    // record cannot be sealed or the session is not this member's.
    const turnsDeleted = await TurnsStore.deleteBySessionId(sessionId, memberId);

    console.log(
      `🛡️ [SessionFinalizer] Sanctuary purge: ${turnsDeleted} turns deleted for session ${memberRef(sessionId)}`
    );

    // 2. Store metadata row (summary forced to null by SessionSummaryStore)
    await SessionSummaryStore.writeSessionRecord({
      memberId,
      sessionId,
      isSanctuary: true,
      endedAt,
      summaryText: null,
    });

    // 3. Close the session lifecycle: closing → completed
    await markSessionCompleted(sessionId, memberId, endedAt);

    return { ok: true, sanctuary: true, turnsDeleted, sessionCreated };
  }

  // ═══════════════════════════════════════════════
  // CONTINUITY PATH: Create record + enqueue summary job
  // ═══════════════════════════════════════════════

  // 1. Create member_sessions row (summary null, pending worker)
  await SessionSummaryStore.writeSessionRecord({
    memberId,
    sessionId,
    isSanctuary: false,
    endedAt,
    summaryText: null,
  });

  // 2. Enqueue summary generation job (if queue table exists)
  // Guard: only enqueue if session has ≥2 turns — prevents "done but empty" jobs.
  // The sweeper will capture the session later if it becomes summarizable.
  let queued = false;
  try {
    const turnCountResult = await query<{ turn_count: string }>(
      `SELECT COUNT(*) AS turn_count FROM conversation_turns WHERE session_id = $1 AND user_id = $2`,
      [sessionId, memberId]
    );
    const turnCount = parseInt(turnCountResult.rows[0]?.turn_count ?? '0', 10);

    if (turnCount < 2) {
      console.log(
        `[SessionFinalizer] SKIP_ENQUEUE_TOO_FEW_TURNS: ${memberRef(sessionId)} has ${turnCount} turn(s) — sweeper will handle`
      );
    } else {
      await query(
        `
        INSERT INTO session_summary_queue (member_id, session_id, mode_used, ended_at)
        VALUES ($1, $2, 'continuity', $3)
        ON CONFLICT (session_id) DO NOTHING
        `,
        [memberId, sessionId, endedAt ? new Date(endedAt) : new Date()]
      );
      queued = true;
      console.log(
        `📝 [SessionFinalizer] Continuity session ${memberRef(sessionId)} finalized, summary job queued (${turnCount} turns)`
      );
    }
  } catch (queueErr) {
    // Queue table might not exist yet or FK constraint failed
    // Session is still finalized, just won't get auto-summary
    console.warn(
      `⚠️ [SessionFinalizer] Could not queue summary job for ${memberRef(sessionId)}:`,
      (queueErr as { code?: string })?.code ?? (queueErr as Error)?.name ?? 'unknown'
    );
  }

  // 3. Close the session lifecycle: closing → completed
  await markSessionCompleted(sessionId, memberId, endedAt);

  return { ok: true, sanctuary: false, queued, sessionCreated };
}
