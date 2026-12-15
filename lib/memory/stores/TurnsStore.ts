/**
 * Turns Store
 *
 * Stores and retrieves conversation turns for session recall.
 * This provides the "what did we just talk about" continuity.
 */

import { query, transaction } from '../../db/postgres';
import { isRecallPermitted } from '../memoryConsent';
import { purgeAndSealSanctuarySession, confirmSanctuaryPurgeSeal } from '../../recovery/sanctuaryPurge';
import { TurnPosture, contentWritable } from '../../sanctuary/turnPosture';
import { Provenance } from '../../provenance/provenance';
import { LimitsEnforcer } from '../../limits/LimitsEnforcer';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * USAGE COUNT AT SAVE (founder ruling 2026-11-30, follows MKT-D5).
 *
 * A member's turn is counted toward `usage_daily.text_turns` at the moment it
 * becomes durable here, so every surface that saves turns is counted once.
 * Counted only when a member utterance row was actually inserted: an idempotent
 * replay (ON CONFLICT DO NOTHING) inserts nothing and is not counted again.
 * Sanctuary turns are never saved, so they are never counted.
 * No content is passed; tokens are not tracked per member (cost is measured
 * from aggregate provider spend). recordUsage swallows its own errors, so a
 * counting failure never blocks persistence.
 */
async function countMemberTurn(userId: string): Promise<void> {
  const identity = UUID_RE.test(userId)
    ? { memberId: userId }
    : userId.startsWith('anon:')
      ? { anonId: userId }
      : null;
  if (!identity) return;
  await LimitsEnforcer.recordUsage({ ...identity, tier: 'free', resource: 'text' });
}

/**
 * S5: mint turn provenance server-side, at the store, from the boundary-
 * resolved TurnPosture. The DB mint gate (s5_require_minted_provenance)
 * refuses any conversation_turns INSERT that lacks this — no layer trusts a
 * caller. Returns null (refusing the write) if minting fails.
 */
function mintTurnProvenance(
  posture: TurnPosture,
  role: 'user' | 'assistant',
  turnId: string,
  sessionId: string | null | undefined
): Provenance | null {
  return Provenance.mint(
    posture,
    {
      createdBy: role === 'user' ? 'member' : 'maia',
      generatedBy: role === 'user' ? 'member-utterance' : 'synthesis',
      sourceContainer: 'personal',
      source: { type: 'turn', turnId, sessionId: sessionId ?? null },
    },
    'TurnsStore'
  );
}

export interface TurnMeta {
  kind?: 'normal' | 'translation';
  parentTurnId?: string;       // Matches DB column; used for threading in meta if needed
  parentLocalId?: string;      // Client-side ID when parent not yet persisted
  toSystem?: string;
  fromSystem?: string;
  lens?: string;
  style?: string;
  [key: string]: unknown;
}

export interface ConversationTurn {
  id?: string;
  userId: string;
  sessionId?: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  meta?: TurnMeta;
  parentTurnId?: string;
}

export const TurnsStore = {
  /**
   * Get recent turns for a user (most recent N, returned in chronological order)
   */
  async getRecentTurns(
    userId: string,
    limit: number = 12
  ): Promise<Array<{ role: 'user' | 'assistant'; content: string; createdAt: string }>> {
    // MEMORY-CONSENT (founder ruling 2026-12-14): these are the member's turns across sessions, read only to
    // carry prior exchanges into a prompt. With the memory switch off, none are read.
    if (!(await isRecallPermitted(userId))) return [];
    const result = await query<{ role: 'user' | 'assistant'; content: string; createdAt: string }>(
      `
      SELECT
        role,
        content,
        created_at as "createdAt"
      FROM conversation_turns
      WHERE user_id = $1
      ORDER BY created_at DESC, seq DESC
      LIMIT $2
      `,
      [userId, limit]
    );

    // Return in chronological order (oldest first) for natural prompt flow
    return (result.rows ?? []).reverse();
  },

  /**
   * Get turns for a specific session
   */
  async getSessionTurns(
    sessionId: string,
    userId?: string
  ): Promise<Array<{ role: 'user' | 'assistant'; content: string; createdAt: string }>> {
    // MEMBER ISOLATION (2026-12-14): when the caller names the member, the session's
    // turns are read ONLY if they are that member's. A session id is client-chosen on
    // the chat routes; without this bound a foreign session id would return another
    // member's conversation into this member's prompt.
    const result = await query<{ role: 'user' | 'assistant'; content: string; createdAt: string }>(
      `
      SELECT
        role,
        content,
        created_at as "createdAt"
      FROM conversation_turns
      WHERE session_id = $1${userId ? ' AND user_id = $2' : ''}
      ORDER BY created_at ASC, seq ASC
      `,
      userId ? [sessionId, userId] : [sessionId]
    );

    return result.rows ?? [];
  },

  /**
   * Store a new turn
   *
   * SANCTUARY (S1, boundary-enforced): posture REQUIRED; sanctuary or
   * missing/forged posture refuses the write (fail closed, metadata-only log).
   */
  async addTurn(posture: TurnPosture, turn: Omit<ConversationTurn, 'id' | 'createdAt'>): Promise<string | null> {
    if (!contentWritable(posture, 'TurnsStore.addTurn', turn.sessionId)) {
      return null;
    }
    // globalThis.crypto works in both Node and Edge bundles (node:crypto does not).
    const turnRef = globalThis.crypto.randomUUID();
    const provenance = mintTurnProvenance(posture, turn.role, turnRef, turn.sessionId);
    if (!provenance) {
      return null; // mint refused — no durable object without provenance (S5)
    }
    // Note: meta and parent_turn_id are not in the production schema — omitted
    const result = await query<{ id: string }>(
      `
      INSERT INTO conversation_turns (user_id, session_id, role, content, posture_at_creation, provenance)
      VALUES ($1, $2, $3, $4, 'normal', $5::jsonb)
      RETURNING id
      `,
      [
        turn.userId,
        turn.sessionId ?? null,
        turn.role,
        turn.content,
        JSON.stringify(provenance.toJson()),
      ]
    );
    const id = result.rows[0]?.id ?? null;
    if (id && turn.role === 'user') await countMemberTurn(turn.userId);
    return id;
  },

  /**
   * Store a translation turn (assistant response with translation metadata)
   *
   * parentTurnId: Valid UUID FK to parent turn (used for DB threading)
   * parentLocalId: Client-side ID when parent not yet persisted (stored in meta only)
   */
  async addTranslation(posture: TurnPosture, opts: {
    userId: string;
    sessionId?: string;
    content: string;
    parentTurnId?: string;     // Valid UUID for FK column
    parentLocalId?: string;    // Non-UUID client ID → stored in meta
    toSystem: string;
    fromSystem?: string;
    lens?: string;
    style?: string;
  }): Promise<string | null> {
    const meta: TurnMeta = {
      kind: 'translation',
      toSystem: opts.toSystem,
      fromSystem: opts.fromSystem ?? 'auto',
      lens: opts.lens ?? 'member-default',
      style: opts.style ?? 'meaning',
      // Store local ID in meta if parent wasn't a valid UUID
      ...(opts.parentLocalId ? { parentLocalId: opts.parentLocalId } : {}),
    };

    return this.addTurn(posture, {
      userId: opts.userId,
      sessionId: opts.sessionId,
      role: 'assistant',
      content: opts.content,
      meta,
      parentTurnId: opts.parentTurnId, // Only set if valid UUID
    });
  },

  /**
   * Store ONE turn of an exchange, idempotently, at an explicit seq.
   *
   * DURABLE TURN ACCEPTANCE (F1, audit 2026-08-10): the member's utterance must
   * become durable when the system ACCEPTS it, not when the browser later
   * reports a completed pair. `addExchange` can only write once both halves
   * exist, so a member turn whose generation never completed — or whose client
   * unloaded first — was never recorded at all. This writer lets the serving
   * boundary persist each half at the moment it genuinely exists:
   *   seq 0 = member utterance, durable at acceptance (before generation)
   *   seq 1 = MAIA response, durable only once it actually exists
   *
   * Idempotent on (exchange_id, seq): a retry, a re-render, or a later
   * client-side pair write carrying the SAME exchangeId is dropped by
   * ON CONFLICT DO NOTHING rather than duplicated.
   *
   * SANCTUARY (S1) and provenance (S5) are enforced exactly as in addExchange —
   * this is a narrower write, not a weaker one.
   */
  async addExchangeTurn(
    posture: TurnPosture,
    opts: {
      userId: string;
      sessionId?: string;
      role: 'user' | 'assistant';
      content: string;
      exchangeId: string;
    }
  ): Promise<boolean> {
    if (!contentWritable(posture, `TurnsStore.addExchangeTurn:${opts.role}`, opts.sessionId)) {
      return false;
    }
    const provenance = mintTurnProvenance(posture, opts.role, opts.exchangeId, opts.sessionId);
    if (!provenance) {
      return false; // mint refused — no durable object without provenance (S5)
    }
    const seq = opts.role === 'user' ? 0 : 1;
    const inserted = await query(
      `INSERT INTO conversation_turns (user_id, session_id, role, content, exchange_id, seq, created_at, posture_at_creation, provenance)
       VALUES ($1, $2, $3, $4, $5, $6, clock_timestamp(), 'normal', $7::jsonb)
       ON CONFLICT (exchange_id, seq) WHERE exchange_id IS NOT NULL DO NOTHING`,
      [
        opts.userId,
        opts.sessionId ?? null,
        opts.role,
        opts.content,
        opts.exchangeId,
        seq,
        JSON.stringify(provenance.toJson()),
      ]
    );
    if (opts.role === 'user' && inserted.rowCount === 1) await countMemberTurn(opts.userId);
    return true;
  },

  /**
   * Store a user message and assistant response pair.
   *
   * SANCTUARY (S1, boundary-enforced): `posture` is REQUIRED and must be a
   * TurnPosture resolved at the serving boundary. Sanctuary posture — or a
   * missing/forged posture (fail closed) — refuses the write here at the
   * store, regardless of caller behavior. The refusal log carries metadata
   * only. See lib/sanctuary/turnPosture.ts and incident SANC-20260614-01.
   *
   * Uses two sequential INSERTs so created_at timestamps differ by at least
   * one clock tick — guarantees user < assistant ordering when sorted by
   * (created_at ASC, seq ASC).
   *
   * exchangeId: supply the same UUID to make the write idempotent on retry.
   * ON CONFLICT DO NOTHING drops a duplicate silently when exchange_id is set.
   * Omitting exchangeId falls back to the original non-idempotent behaviour.
   */
  async addExchange(
    posture: TurnPosture,
    userId: string,
    sessionId: string | undefined,
    userMessage: string,
    assistantResponse: string,
    exchangeId?: string
  ): Promise<void> {
    if (!contentWritable(posture, 'TurnsStore.addExchange', sessionId)) {
      return;
    }
    if (!exchangeId) {
      console.warn('[TurnsStore] addExchange called without exchangeId — turns will not be idempotent');
    }
    const eid = exchangeId ?? null;
    // S5: provenance minted here, per turn, from the boundary-resolved posture.
    // The exchange id (or a per-call reference) is the typed source's turnId.
    const turnRef = exchangeId ?? globalThis.crypto.randomUUID();
    const userProvenance = mintTurnProvenance(posture, 'user', turnRef, sessionId);
    const assistantProvenance = mintTurnProvenance(posture, 'assistant', turnRef, sessionId);
    if (!userProvenance || !assistantProvenance) {
      return; // mint refused — no durable object without provenance (S5)
    }
    // User turn first (seq=0) — use clock_timestamp() so each INSERT gets its
    // own wall-clock value even inside the same transaction.
    const userInserted = await query(
      `INSERT INTO conversation_turns (user_id, session_id, role, content, exchange_id, seq, created_at, posture_at_creation, provenance)
       VALUES ($1, $2, 'user', $3, $4, 0, clock_timestamp(), 'normal', $5::jsonb)
       ON CONFLICT (exchange_id, seq) WHERE exchange_id IS NOT NULL DO NOTHING`,
      [userId, sessionId ?? null, userMessage, eid, JSON.stringify(userProvenance.toJson())]
    );
    if (userInserted.rowCount === 1) await countMemberTurn(userId);
    // Assistant turn second (seq=1) — clock_timestamp() will be strictly later
    await query(
      `INSERT INTO conversation_turns (user_id, session_id, role, content, exchange_id, seq, created_at, posture_at_creation, provenance)
       VALUES ($1, $2, 'assistant', $3, $4, 1, clock_timestamp(), 'normal', $5::jsonb)
       ON CONFLICT (exchange_id, seq) WHERE exchange_id IS NOT NULL DO NOTHING`,
      [userId, sessionId ?? null, assistantResponse, eid, JSON.stringify(assistantProvenance.toJson())]
    );
  },

  /**
   * Sanctuary erase of the member's own words in a session that is not theirs.
   * Restore-durable like deleteBySessionId (R20, #1793): only the member's own
   * rows, recorded and sealed in one transaction; nothing else in the session
   * is touched.
   */
  async deleteBySessionIdForMember(sessionId: string, memberId: string): Promise<number> {
    const result = await transaction((tx) =>
      purgeAndSealSanctuarySession(tx, sessionId, memberId, undefined, 'own_words'),
    );
    if (result.recorded) await confirmSanctuaryPurgeSeal();
    return result.turns;
  },

  /**
   * Sanctuary purge of a member's session.
   *
   * Restore-durable and owner-scoped (R20, #1793): removes the member's turns
   * and derived memory for the session, writes content-free per-row tombstones,
   * and seals the independent R20 ledger, all in one transaction. A seal
   * failure rolls the purge back (no committed-but-restorable state). A session
   * owned by another member is refused.
   */
  async deleteBySessionId(sessionId: string, memberId: string): Promise<number> {
    const result = await transaction((tx) => purgeAndSealSanctuarySession(tx, sessionId, memberId));
    // Committed: confirm the write-ahead seal (best effort; see sanctuaryPurge).
    if (result.recorded) await confirmSanctuaryPurgeSeal();
    return result.turns;
  },

  /**
   * Clean up old turns (keep last N per user)
   */
  async pruneOldTurns(userId: string, keepCount: number = 100): Promise<number> {
    const result = await query(
      `
      WITH turns_to_keep AS (
        SELECT id FROM conversation_turns
        WHERE user_id = $1
        ORDER BY created_at DESC
        LIMIT $2
      )
      DELETE FROM conversation_turns
      WHERE user_id = $1
        AND id NOT IN (SELECT id FROM turns_to_keep)
      `,
      [userId, keepCount]
    );

    return result.rowCount ?? 0;
  },
};
