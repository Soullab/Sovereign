/**
 * Restore-durable Sanctuary purge (R20, #1793).
 *
 * A Sanctuary purge removes everything a session left in MAIA's accessible
 * memory for the member who owns it: conversation turns and what was derived
 * from them (MAIA turn log, agent runs, session summary rows, episodic and
 * developmental memories with their embeddings). Deleting is not enough: a
 * backup taken before the purge still holds them. R20: "Deletion is not
 * complete if restoration can silently resurrect what sovereignty required the
 * system to forget."
 *
 * Three properties, each pinned by tests and the rehearsal:
 *
 * 1. OWNER-SCOPED. Session ids are not globally unique across members, so every
 *    delete is limited to the owning member, and a session owned by someone
 *    else is refused. Restore records are per-row tombstones of exactly the
 *    rows deleted, never session-wide scopes, so a restore can never remove
 *    another member's rows that share the session id.
 *
 * 2. WRITE-AHEAD SEAL. The deletion record (manifest + tombstones) is written
 *    in the purge transaction AND sealed into the existing independent R20
 *    ledger inside that same transaction, as its LAST statement before commit.
 *    If the seal fails, the purge rolls back: there is no "seal owed" state to
 *    restore through. If anything fails AFTER the seal (the commit itself), the
 *    ledger has marked what it added as pending on that transaction; the next
 *    seal sees the transaction aborted and drops those records, so later
 *    purges are not blocked and a restore never acts on deletions that did not
 *    happen. Callers confirm right after commit (confirmSanctuaryPurgeSeal).
 *
 * 3. CONTENT-FREE. The record holds a fixed actor label, table names and row
 *    ids. Never content, never the member id, never a count. Nothing is written
 *    when nothing was purged.
 *
 * Consistency between live and restore: every row the purge removes is
 * deleted (not cleared) and tombstoned, so a restore yields the same absence.
 * The `maia_sessions` row itself is the session's lifecycle record and stays
 * live; its content fields are cleared in place and recorded as a re-apply
 * record (object_kind `maia_sessions:content_cleared`, object_id = session id).
 * The governed restore re-applies that clear after every restore. The kind
 * names no table, so the row sweep and the insert refusal never act on it.
 */

import { sealR20DeletionLedger, r20LedgerErrorCode } from './r20DeletionLedger';
import type { TransactionClient } from '@/lib/db/postgres';
import { FOREIGN_TURNS_IN_SESSION_SQL } from './sessionOwnership';

export interface SanctuaryPurgeQueryable {
  query: (sql: string, params?: any[]) => Promise<{ rows: any[]; rowCount?: number | null }>;
}

/** Tables whose purged rows are tombstoned by id (each has a non-reused id after #1793 sequence advance). */
export const SANCTUARY_TOMBSTONED_TABLES = [
  'conversation_turns',
  'maia_turns',
  'agent_runs',
  'member_sessions',
  'episodic_memories',
  'developmental_memories',
] as const;
// Not included: conversation_insights.session_id references user_session_patterns,
// not a MAIA session, so it cannot be attributed to a Sanctuary session by id.

/** Back-compat name. */
export const SANCTUARY_PURGE_TABLES = SANCTUARY_TOMBSTONED_TABLES;

/** Re-apply record: the restore clears this session's content fields again. */
export const SANCTUARY_SESSION_CONTENT_CLEARED = 'maia_sessions:content_cleared';

export const SANCTUARY_PURGE_AUTHORIZED_BY = 'member:sanctuary_close';
export const SANCTUARY_PURGE_NOTE =
  'Sanctuary session purge. Owner-scoped per-row tombstones; content-free.';

type TurnLogScope = 'none' | 'all' | 'own_words';

export class SanctuaryPurgeRefused extends Error {
  constructor(readonly code: 'SESSION_REQUIRED' | 'MEMBER_REQUIRED' | 'NOT_OWNER') {
    super(code);
    this.name = 'SanctuaryPurgeRefused';
  }
}

async function tableExists(tx: SanctuaryPurgeQueryable, table: string): Promise<boolean> {
  const r = await tx.query(`SELECT to_regclass($1) IS NOT NULL AS present`, [`public.${table}`]);
  return r.rows[0]?.present === true;
}

/** 'session': the member's own session (full purge). 'own_words': only the member's own rows. */
export type SanctuaryPurgeScope = 'session' | 'own_words';

export type SanctuaryPurgeResult = Readonly<{
  /** Conversation turns deleted (the number callers have always reported). */
  turns: number;
  /** Whether a deletion record was written (false when there was nothing to purge). */
  recorded: boolean;
}>;

/**
 * Delete the owner's content for a session and record the restore refusal.
 * Must run inside a transaction. Does NOT seal; see purgeAndSealSanctuarySession.
 */
export async function purgeSanctuarySession(
  tx: SanctuaryPurgeQueryable,
  sessionId: string,
  memberId: string,
  scope: SanctuaryPurgeScope = 'session',
): Promise<SanctuaryPurgeResult> {
  if (typeof sessionId !== 'string' || sessionId.length === 0) throw new SanctuaryPurgeRefused('SESSION_REQUIRED');
  if (typeof memberId !== 'string' || memberId.length === 0) throw new SanctuaryPurgeRefused('MEMBER_REQUIRED');

  // 'own_words': the session is not the member's, but a member may always erase
  // their own words in it. Only the member's own rows are purged (steps 1, 3-5),
  // recorded and sealed exactly like a full purge so a restore cannot bring them
  // back. The turn log and the session row are never touched in this scope.
  if (scope === 'own_words') return purgeRows(tx, sessionId, memberId, false, 'none');

  // Ownership: a session that belongs to another member, or to nobody, is never
  // purged (nobody can authorize destroying an unowned session; the scribe
  // end-session route refuses the same case). With no session row at all, the
  // owner-scoped deletes below still touch only the member's own rows.
  let sessionOwned = false;
  if (await tableExists(tx, 'maia_sessions')) {
    const owner = await tx.query(`SELECT member_id FROM maia_sessions WHERE id = $1 FOR UPDATE`, [sessionId]);
    if (owner.rows.length > 0) {
      const ownerId = owner.rows[0]?.member_id ?? null;
      if (ownerId === null || String(ownerId) !== memberId) throw new SanctuaryPurgeRefused('NOT_OWNER');
      sessionOwned = true;
    }
  }

  // Defence in depth (#1793, verification 4): the MAIA turn log has no member
  // column, so owning the session row is not enough evidence that the log is
  // the member's (ownership could have been acquired by a path outside this
  // module). The log is purged only when the member also has conversation
  // turns of their own in this session. Otherwise, if a log exists, the whole
  // purge refuses before any write: nothing is deleted on that evidence alone.
  //
  // Member isolation (#1793 F1): another member's turns in the session do not
  // block the close, and their words are not deleted by it. With no other
  // member present the whole log is the owner's and is purged. With another
  // member present, only the log rows that carry the member's own words (the
  // same user text the member's own turns hold; both are written from one
  // input) are purged, and the rest of the log stays.
  let purgeTurnLog: TurnLogScope = 'none';
  if (sessionOwned && (await tableExists(tx, 'maia_turns'))) {
    const ev = await tx.query(
      `SELECT EXISTS (SELECT 1 FROM maia_turns WHERE session_id = $1) AS has_log,
              EXISTS (SELECT 1 FROM conversation_turns WHERE session_id = $1 AND user_id::text = $2) AS has_own,
              ${FOREIGN_TURNS_IN_SESSION_SQL} AS has_foreign`,
      [sessionId, memberId],
    );
    const e = ev.rows[0] ?? {};
    if (e.has_log === true) {
      if (e.has_own !== true) throw new SanctuaryPurgeRefused('NOT_OWNER');
      purgeTurnLog = e.has_foreign === true ? 'own_words' : 'all';
    }
  }

  return purgeRows(tx, sessionId, memberId, sessionOwned, purgeTurnLog);
}

async function purgeRows(
  tx: SanctuaryPurgeQueryable,
  sessionId: string,
  memberId: string,
  sessionOwned: boolean,
  purgeTurnLog: TurnLogScope,
): Promise<SanctuaryPurgeResult> {
  const tombstones: Array<{ kind: string; id: string }> = [];
  const take = (kind: string, rows: any[]) => { for (const r of rows) if (r?.id != null) tombstones.push({ kind, id: String(r.id) }); };

  // 2. MAIA turn log has no member column: only on the evidence checked above.
  //    Runs before step 1 removes the member's own turns, which 'own_words'
  //    matches against.
  if (purgeTurnLog === 'all') {
    const r = await tx.query(`DELETE FROM maia_turns WHERE session_id = $1 RETURNING id::text AS id`, [sessionId]);
    take('maia_turns', r.rows);
  } else if (purgeTurnLog === 'own_words') {
    const r = await tx.query(
      `DELETE FROM maia_turns mt
        WHERE mt.session_id = $1
          AND EXISTS (SELECT 1 FROM conversation_turns u
                       WHERE u.session_id = $1 AND u.user_id::text = $2
                         AND u.role = 'user' AND u.content = mt.user_text)
        RETURNING mt.id::text AS id`,
      [sessionId, memberId],
    );
    take('maia_turns', r.rows);
  }

  // 1. Conversation turns: the owner's rows only.
  const turns = await tx.query(
    `DELETE FROM conversation_turns WHERE session_id = $1 AND user_id = $2
     RETURNING id::text AS id, exchange_id::text AS exchange_id`,
    [sessionId, memberId],
  );
  take('conversation_turns', turns.rows);
  const turnIds = turns.rows.map((r) => r.id).filter(Boolean);
  const exchangeIds = [...new Set(turns.rows.map((r) => r.exchange_id).filter(Boolean))];

  // 3. Agent runs (input summaries and outputs) for the member in this session.
  if (await tableExists(tx, 'agent_runs')) {
    const r = await tx.query(
      `DELETE FROM agent_runs WHERE session_id = $1 AND user_id = $2 RETURNING id::text AS id`,
      [sessionId, memberId],
    );
    take('agent_runs', r.rows);
  }

  // 4. Session summary rows: deleted (not cleared), so live and restore agree.
  //    The finalizer writes a fresh content-free Sanctuary metadata row afterwards.
  if (await tableExists(tx, 'member_sessions')) {
    const r = await tx.query(
      `DELETE FROM member_sessions WHERE session_id = $1 AND member_id::text = $2 RETURNING id::text AS id`,
      [sessionId, memberId],
    );
    take('member_sessions', r.rows);
  }

  // 5. Derived memories (embeddings live in these rows), owner-scoped.
  if (await tableExists(tx, 'episodic_memories')) {
    const r = await tx.query(
      `DELETE FROM episodic_memories
        WHERE user_id = $3 AND (source_session_id = $1 OR source_turn_id = ANY($2::text[]))
        RETURNING id::text AS id`,
      [sessionId, turnIds, memberId],
    );
    take('episodic_memories', r.rows);
  }
  if (await tableExists(tx, 'developmental_memories')) {
    const r = await tx.query(
      `DELETE FROM developmental_memories
        WHERE user_id = $3 AND (source_ain_session_id = $1 OR source_exchange_id::text = ANY($2::text[]))
        RETURNING id::text AS id`,
      [sessionId, exchangeIds, memberId],
    );
    take('developmental_memories', r.rows);
  }

  // 6. The session lifecycle row stays; its content fields are cleared in place
  //    and recorded for the restore to re-apply (see header).
  if (sessionOwned) {
    await tx.query(
      `UPDATE maia_sessions SET conversation_history = NULL, summary = NULL, themes = NULL
        WHERE id = $1 AND member_id = $2
          AND (conversation_history IS NOT NULL OR summary IS NOT NULL OR themes IS NOT NULL)`,
      [sessionId, memberId],
    );
    tombstones.push({ kind: SANCTUARY_SESSION_CONTENT_CLEARED, id: sessionId });
  }

  if (tombstones.length === 0) return { turns: 0, recorded: false };

  const manifest = await tx.query(
    `INSERT INTO deletion_manifests (reason_class, authorized_by, executed_at, note)
     VALUES ('sanctuary_purge', $1, clock_timestamp(), $2)
     RETURNING id`,
    [SANCTUARY_PURGE_AUTHORIZED_BY, SANCTUARY_PURGE_NOTE],
  );
  const manifestId = manifest.rows[0]?.id;
  if (!manifestId) throw new Error('purgeSanctuarySession: manifest not recorded');

  for (const t of tombstones) {
    await tx.query(
      `INSERT INTO provenance_tombstones (manifest_id, object_kind, object_id)
       VALUES ($1, $2, $3) ON CONFLICT (object_kind, object_id) DO NOTHING`,
      [manifestId, t.kind, t.id],
    );
  }

  return { turns: turns.rows.length, recorded: true };
}

/**
 * Run after the purge transaction COMMITS: one ordinary seal confirms the
 * write-ahead seal (clears its pending mark). Best effort: if it fails, the
 * next seal or scripts/r20-ledger-reconcile.ts settles it, and a governed
 * restore refuses until then. Logs a bounded code only.
 */
export async function confirmSanctuaryPurgeSeal(
  seal: () => Promise<unknown> = () => sealR20DeletionLedger(),
): Promise<boolean> {
  try {
    await seal();
    return true;
  } catch (error) {
    console.error('[Sanctuary] R20 seal confirmation pending', { code: r20LedgerErrorCode(error) });
    return false;
  }
}

/**
 * The purge as callers use it: delete, record, and seal the independent R20
 * ledger, all inside `tx`. Any failure (including the seal) throws, so the
 * caller's transaction rolls back and nothing is purged without its record.
 * MUST be the caller's last work in `tx`: nothing may run between the seal
 * and the commit. After commit, call confirmSanctuaryPurgeSeal().
 */
export async function purgeAndSealSanctuarySession(
  tx: TransactionClient,
  sessionId: string,
  memberId: string,
  seal: (tx: TransactionClient) => Promise<unknown> = (t) => sealR20DeletionLedger(undefined, t),
  scope: SanctuaryPurgeScope = 'session',
): Promise<SanctuaryPurgeResult> {
  const result = await purgeSanctuarySession(tx, sessionId, memberId, scope);
  if (result.recorded) await seal(tx);
  return result;
}
