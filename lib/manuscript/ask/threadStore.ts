/**
 * WS2-05B-8B-02c-2 — the editorial thread, persisted.
 *
 * THE ONLY TABLES THIS FILE WRITES ARE `ask_threads` AND `ask_turns`. It holds a
 * conversation ABOUT a Work and never the Work: no manuscript row, no section,
 * no proposal, no structure unit, no adoption. The static gate asserts the
 * table names, not just the intent, because "we only meant to write the thread"
 * is not a property a program has.
 *
 * NO PROSE FROM THE WORK IS STORED HERE. A turn holds what the author typed and
 * what MAIA answered. It is not a place manuscript text accumulates a second
 * copy - the same reason `proposalStore.assertNoProse` exists one layer over.
 *
 * APPEND-ONLY IS ENFORCED BY THE DATABASE, not by this module. `ask_turns` has a
 * trigger that refuses UPDATE outright, so a future caller that tries to "fix" a
 * turn fails loudly at the row rather than quietly at the type.
 */

import { assertKeepWitness, type KeepWitness } from '@/lib/sanctuary/studioPosture';
import { query, type TransactionClient } from '@/lib/db/postgres';
import type { AskAnchor } from './anchor';
import type { StalenessState } from './staleness';

/**
 * The STRUCTURE reading a thread was opened on (WS2-05B-8B-02c-2).
 *
 * `kind` is OPTIONAL and absent on every row written before BUILD-07E. It is
 * never backfilled: a historical row's missing discriminant IS the evidence
 * that it predates the second object, exactly as a v1 developmental reading's
 * missing contract version is the evidence of its contract. `readIdentity`
 * below normalises the absence at the read boundary, so the in-memory type is
 * a proper union while the stored history stays as it was written.
 */
export interface StructureReadingIdentity {
  kind?: 'structure';
  proposalId: string;
  interpretationInputHash: string;
  sectionTopologyHash: string;
  reviewRevision: number;
  readerProvenance: unknown | null;
}

/**
 * The DEVELOPMENTAL reading a thread was opened on (BUILD-07E).
 *
 * A SEPARATE MEMBER OF A DISCRIMINATED UNION, not fields added to the
 * structure record. The anchor module's own reason applies verbatim: a shape
 * that cannot hold the wrong reference cannot be filled with one by a surface
 * that forgot to check. There is no `proposalId` here to be wrong about, and
 * no `readingId` over there.
 *
 * `inputFingerprint` and `revisionNumber` are the frozen side of the
 * developmental comparison — what the Work was when she read it. They are
 * copied at open and never re-read from the request, so a client cannot
 * re-point a conversation by asking a second question with different pointers.
 */
export interface DevelopmentalReadingIdentity {
  kind: 'developmental';
  readingId: string;
  draftId: string;
  revisionNumber: number;
  inputFingerprint: string;
  commissionedLens: string;
  readerProvenance: unknown | null;
}

/** R2-2 — one persisted Review Discuss act, bound to one reading-local finding. */
export interface ReviewDiscussReadingIdentity {
  kind: 'review_discuss_r2_1';
  readingId: string;
  observationKey: string;
  draftId: string;
  revisionNumber: number;
  inputFingerprint: string;
  commissionedLens: string;
  readerProvenance: unknown | null;
}

export type ReadingIdentity =
  | StructureReadingIdentity
  | DevelopmentalReadingIdentity
  | ReviewDiscussReadingIdentity;

/**
 * Normalise a stored `reading_identity` into the union.
 *
 * A ROW WITHOUT `kind` IS A STRUCTURE READING. That is a fact about when it was
 * written, not a guess: the developmental member has carried its discriminant
 * since it existed, so only pre-07E rows can lack one, and every pre-07E row
 * was a structure reading. Reading it any other way would invent history.
 */
export function readIdentity(raw: unknown): ReadingIdentity | null {
  if (raw === null || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (o.kind === 'developmental') return o as unknown as DevelopmentalReadingIdentity;
  if (o.kind === 'review_discuss_r2_1') return o as unknown as ReviewDiscussReadingIdentity;
  return { ...(o as unknown as StructureReadingIdentity), kind: 'structure' };
}

/** True where the thread hangs off a frozen developmental reading. */
export function isDevelopmentalIdentity(
  r: ReadingIdentity | null,
): r is DevelopmentalReadingIdentity {
  return r !== null && r.kind === 'developmental';
}

export interface AskTurn {
  index: number;
  speaker: 'author' | 'maia';
  body: string;
  staleness: StalenessState;
  answerProvenance: unknown | null;
  createdAt: Date;
}

export interface AskThread {
  id: string;
  manuscriptId: string;
  anchor: AskAnchor;
  reading: ReadingIdentity | null;
  canonicalAtOpen: string;
  initiatedBy: 'maia' | 'author';
  openedAt: Date;
  turns: AskTurn[];
}

/**
 * Open a thread.
 *
 * `canonicalAtOpen` IS REQUIRED, including for a thread with no reading: it is
 * the BEFORE of the before/after canonical assertion, and a thread that opened
 * without one could never prove nothing moved beneath it.
 */
export async function openThread(input: {
  manuscriptId: string;
  memberId: string;
  anchor: AskAnchor;
  reading: ReadingIdentity | null;
  canonicalAtOpen: string;
  initiatedBy: 'maia' | 'author';
  /** Sanctuary closure (founder ruling 2026-11-09): proof this write was declared ordinary. No witness, no thread. */
  keep: KeepWitness;
}): Promise<string> {
  assertKeepWitness(input.keep, 'ask_threads');
  const r = await query(
    `INSERT INTO ask_threads
       (manuscript_id, member_id, anchor, reading_identity, canonical_at_open, initiated_by)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id`,
    [input.manuscriptId, input.memberId, JSON.stringify(input.anchor),
     input.reading ? JSON.stringify(input.reading) : null,
     input.canonicalAtOpen, input.initiatedBy]);
  return r.rows[0].id as string;
}

/**
 * The same open on a caller-supplied client and under a caller-derived id, so a conversation that already happened (New Work's
 * opening) is kept whole in one transaction and a retry names the same thread. Same witness rule: no witness, no thread.
 */
export async function openThreadWithClient(
  client: TransactionClient, input: Parameters<typeof openThread>[0] & { id: string },
): Promise<string> {
  assertKeepWitness(input.keep, 'ask_threads');
  await client.query(
    `INSERT INTO ask_threads
       (id, manuscript_id, member_id, anchor, reading_identity, canonical_at_open, initiated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [input.id, input.manuscriptId, input.memberId, JSON.stringify(input.anchor),
     input.reading ? JSON.stringify(input.reading) : null, input.canonicalAtOpen, input.initiatedBy]);
  return input.id;
}

/**
 * Append one turn.
 *
 * The index is taken inside the statement rather than read-then-written, so two
 * concurrent turns cannot both compute the same next index and race; the primary
 * key on (thread_id, turn_index) then refuses the loser rather than letting a
 * turn overwrite another turn's slot.
 */
export interface AppendTurnInput {
  threadId: string;
  memberId: string;
  speaker: 'author' | 'maia';
  body: string;
  staleness: StalenessState;
  answerProvenance?: unknown | null;
  /** Sanctuary closure (founder ruling 2026-11-09): proof this write was declared ordinary. No witness, no turn. */
  keep: KeepWitness;
}

/**
 * The same append, executed on a caller-supplied client.
 *
 * ⭐ IT EXISTS SO A TURN CAN BE PERSISTED IN THE SAME TRANSACTION AS THE
 * CONFIRMATIONS AND THE COMPLETION THAT DEPEND ON IT. Under S3 those three facts
 * are one fact: a persisted turn whose crossings are unconfirmed, or whose
 * completion is unrecorded, is a canonical result that the authority substrate
 * cannot see — and a later retry then truthfully reports `interrupted` while an
 * outcome exists, which the frozen law forbids.
 *
 * ⛔ THE TRANSACTION SUPPLIES ATOMICITY, NEVER AUTHORITY. `transaction()` is a
 * plain BEGIN at READ COMMITTED with no row lock; the claim was and remains the
 * `ON CONFLICT DO NOTHING` insert that happened before any body was read.
 */
export async function appendTurnWithClient(
  client: TransactionClient, input: AppendTurnInput,
): Promise<number> {
  assertKeepWitness(input.keep, 'ask_turns');
  const r = await client.query(
    `INSERT INTO ask_turns (thread_id, turn_index, speaker, body, staleness, answer_provenance)
     SELECT t.id,
            COALESCE((SELECT MAX(turn_index) + 1 FROM ask_turns WHERE thread_id = t.id), 0),
            $2, $3, $4, $5
       FROM ask_threads t
      WHERE t.id = $1 AND t.member_id = $6
     RETURNING turn_index`,
    [input.threadId, input.speaker, input.body,
     JSON.stringify(input.staleness),
     input.answerProvenance ? JSON.stringify(input.answerProvenance) : null,
     input.memberId]);
  if (r.rows.length === 0) throw new Error('thread_not_found');
  return Number(r.rows[0].turn_index);
}

/** The ordinary, non-transactional append. Identical statement, pool client. */
export async function appendTurn(input: AppendTurnInput): Promise<number> {
  return appendTurnWithClient({ query }, input);
}

/** Load one thread with its turns, scoped to its owner in the SQL. */
export async function loadThread(
  threadId: string, memberId: string,
): Promise<AskThread | null> {
  const t = await query(
    `SELECT id, manuscript_id, anchor, reading_identity, canonical_at_open,
            initiated_by, opened_at
       FROM ask_threads WHERE id = $1 AND member_id = $2 LIMIT 1`,
    [threadId, memberId]);
  const row = t.rows[0];
  if (!row) return null;

  const turns = await query(
    `SELECT turn_index, speaker, body, staleness, answer_provenance, created_at
       FROM ask_turns WHERE thread_id = $1 ORDER BY turn_index`, [threadId]);

  return {
    id: row.id as string,
    manuscriptId: row.manuscript_id as string,
    anchor: row.anchor as AskAnchor,
    reading: readIdentity(row.reading_identity ?? null),
    canonicalAtOpen: row.canonical_at_open as string,
    initiatedBy: row.initiated_by as 'maia' | 'author',
    openedAt: row.opened_at as Date,
    turns: turns.rows.map((x: Record<string, unknown>) => ({
      index: Number(x.turn_index),
      speaker: x.speaker as 'author' | 'maia',
      body: x.body as string,
      staleness: x.staleness as StalenessState,
      answerProvenance: (x.answer_provenance as unknown) ?? null,
      createdAt: x.created_at as Date,
    })),
  };
}

/**
 * Threads already open on one anchor.
 *
 * MANY THREADS PER ANCHOR ARE LAWFUL - identity is the thread id, and the anchor
 * is a grouping key. This exists so a surface can OFFER to resume one rather
 * than being structurally unable to make a second, which is presentation policy
 * and deliberately not enforced here.
 */
export async function threadsOnAnchor(
  manuscriptId: string, memberId: string, anchor: AskAnchor,
): Promise<{ id: string; openedAt: Date; turnCount: number; opening: string | null; lastAt: Date | null }[]> {
  const r = await query(
    `SELECT t.id, t.opened_at, COUNT(u.turn_index)::int AS turn_count,
            /* Founder 2026-11-24: "Better to give the conversations titles and context." The title is the writer's own
               first words in the conversation (never a summary MAIA wrote), and the context is when it was last used. */
            (SELECT left(a.body, 160) FROM ask_turns a
              WHERE a.thread_id = t.id AND a.speaker = 'author'
              ORDER BY a.turn_index LIMIT 1) AS opening,
            MAX(u.created_at) AS last_at
       FROM ask_threads t
       LEFT JOIN ask_turns u ON u.thread_id = t.id
      WHERE t.manuscript_id = $1 AND t.member_id = $2 AND t.anchor = $3::jsonb
      GROUP BY t.id, t.opened_at
      ORDER BY t.opened_at DESC`,
    [manuscriptId, memberId, JSON.stringify(anchor)]);
  return r.rows.map((x: Record<string, unknown>) => ({
    id: x.id as string,
    openedAt: x.opened_at as Date,
    turnCount: Number(x.turn_count),
    opening: typeof x.opening === 'string' ? x.opening : null,
    lastAt: (x.last_at as Date | null) ?? null,
  }));
}


/**
 * WORK-FIRST-DEVELOP-01 — the SAME durable Ask spine before manuscript.
 *
 * A Living Work thread is deliberately narrower than a manuscript thread:
 *   - subject is exactly { on: 'work' }
 *   - no frozen reading
 *   - no proposal chain
 *   - baseline is the Work-context fingerprint
 *
 * It shares ask_turns, ownership, append-only semantics and deletion behavior
 * with every other Ask relationship.
 */
export interface LivingWorkAskThread {
  id: string;
  livingWorkId: string;
  anchor: Extract<AskAnchor, { on: 'work' }>;
  canonicalAtOpen: string;
  initiatedBy: 'maia' | 'author';
  openedAt: Date;
  turns: AskTurn[];
}

export async function openLivingWorkThread(input: {
  livingWorkId: string;
  memberId: string;
  canonicalAtOpen: string;
  initiatedBy: 'maia' | 'author';
  keep: KeepWitness;
}): Promise<string> {
  assertKeepWitness(input.keep, 'ask_threads');
  const r = await query(
    `INSERT INTO ask_threads
       (living_work_id, member_id, anchor, reading_identity, canonical_at_open, initiated_by)
     SELECT w.id, w.member_id, '{"on":"work"}'::jsonb, NULL, $3, $4
       FROM living_works w
      WHERE w.id = $1 AND w.member_id = $2
     RETURNING id`,
    [input.livingWorkId, input.memberId, input.canonicalAtOpen, input.initiatedBy],
  );
  if (r.rows.length !== 1) throw new Error('work_not_found');
  return r.rows[0].id as string;
}

export async function loadLivingWorkThread(
  threadId: string,
  memberId: string,
): Promise<LivingWorkAskThread | null> {
  const t = await query(
    `SELECT id, living_work_id, anchor, canonical_at_open, initiated_by, opened_at
       FROM ask_threads
      WHERE id = $1
        AND member_id = $2
        AND living_work_id IS NOT NULL
        AND manuscript_id IS NULL
      LIMIT 1`,
    [threadId, memberId],
  );
  const row = t.rows[0];
  if (!row) return null;

  const turns = await query(
    `SELECT turn_index, speaker, body, staleness, answer_provenance, created_at
       FROM ask_turns
      WHERE thread_id = $1
      ORDER BY turn_index`,
    [threadId],
  );

  return {
    id: row.id as string,
    livingWorkId: row.living_work_id as string,
    anchor: row.anchor as Extract<AskAnchor, { on: 'work' }>,
    canonicalAtOpen: row.canonical_at_open as string,
    initiatedBy: row.initiated_by as 'maia' | 'author',
    openedAt: row.opened_at as Date,
    turns: turns.rows.map((x: Record<string, unknown>) => ({
      index: Number(x.turn_index),
      speaker: x.speaker as 'author' | 'maia',
      body: x.body as string,
      staleness: x.staleness as StalenessState,
      answerProvenance: (x.answer_provenance as unknown) ?? null,
      createdAt: x.created_at as Date,
    })),
  };
}

export async function threadsOnLivingWork(
  livingWorkId: string,
  memberId: string,
): Promise<{ id: string; openedAt: Date; turnCount: number; opening: string | null; lastAt: Date | null }[]> {
  const r = await query(
    `SELECT t.id, t.opened_at, COUNT(u.turn_index)::int AS turn_count,
            /* Founder 2026-11-24: "Better to give the conversations titles and context." The title is the writer's own
               first words in the conversation (never a summary MAIA wrote), and the context is when it was last used. */
            (SELECT left(a.body, 160) FROM ask_turns a
              WHERE a.thread_id = t.id AND a.speaker = 'author'
              ORDER BY a.turn_index LIMIT 1) AS opening,
            MAX(u.created_at) AS last_at
       FROM ask_threads t
       LEFT JOIN ask_turns u ON u.thread_id = t.id
      WHERE t.living_work_id = $1
        AND t.member_id = $2
        AND t.manuscript_id IS NULL
        AND t.anchor = '{"on":"work"}'::jsonb
      GROUP BY t.id, t.opened_at
      ORDER BY t.opened_at DESC`,
    [livingWorkId, memberId],
  );
  return r.rows.map((x: Record<string, unknown>) => ({
    id: x.id as string,
    openedAt: x.opened_at as Date,
    turnCount: Number(x.turn_count),
    opening: typeof x.opening === 'string' ? x.opening : null,
    lastAt: (x.last_at as Date | null) ?? null,
  }));
}
