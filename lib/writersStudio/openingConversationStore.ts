/**
 * New Work's opening conversation, kept with its Work (founder ruling 2026-12-14, "Yes, keep it all").
 *
 * It is an ordinary Work conversation in the one existing store (ask_threads / ask_turns), so Write resumes it and MAIA is given
 * its turns. What marks it is `opening.livingWorkId` in MAIA's turn provenance: the Work it began. That is how it leaves WITH that
 * Work although the thread hangs from the manuscript (removing a Work keeps its writing).
 *
 * Deleting it leaves a content-free tombstone, as every governed erasure does: scripts/restore-governed.sh removes a restored
 * thread it names, and a late retry of the save is refused instead of bringing the conversation back.
 */
import { createHash } from 'node:crypto';
import { transaction, type TransactionClient } from '@/lib/db/postgres';
import { openThreadWithClient, appendTurnWithClient } from '@/lib/manuscript/ask/threadStore';
import { computeStaleness } from '@/lib/manuscript/ask/staleness';
import { canonicalFingerprint } from '@/lib/manuscript/structure/canonicalFingerprint';
import { takeRecoveryCaptureLock } from '@/lib/manuscript/source/workDeletionRecord';
import type { KeepWitness } from '@/lib/sanctuary/studioPosture';
import { readOpeningReceipt } from './openingReceipt';
import { historyBefore } from './openingHistory';

export interface OpeningExchange { words: string; reply: string; receipt: string }
export type SaveOpeningResult =
  | { ok: true; threadId: string }
  | { ok: false; refusal: 'not_found' | 'not_genuine' | 'deleted' | 'conflict' };

/** The same opening always names the same thread, so a retry finds it and never makes a second. */
export function openingThreadId(memberId: string, openingId: string): string {
  const h = createHash('sha256').update(`soullab-opening-thread-v1:${memberId}:${openingId}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export async function saveOpeningConversation(input: {
  memberId: string; manuscriptId: string; openingId: string; exchanges: readonly OpeningExchange[]; keep: KeepWitness;
}): Promise<SaveOpeningResult> {
  const { memberId, manuscriptId, openingId, exchanges, keep } = input;
  // Every exchange must be genuine and in its place: a gap, a swap or a changed word refuses the whole save.
  const provenances: unknown[] = [];
  for (const [i, x] of exchanges.entries()) {
    const read = readOpeningReceipt(x.receipt, {
      memberId, openingId, seq: i, previous: i === 0 ? null : exchanges[i - 1]!.receipt,
      history: historyBefore(exchanges, i), words: x.words, reply: x.reply,
    });
    if (!read) return { ok: false, refusal: 'not_genuine' };
    provenances.push(read.provenance);
  }
  if (provenances.length === 0) return { ok: false, refusal: 'not_genuine' };

  const threadId = openingThreadId(memberId, openingId);
  return transaction(async (tx): Promise<SaveOpeningResult> => {
    // The same order as Remove and the writing's Delete (the recovery-capture lock, then the Work row), so none can deadlock.
    await takeRecoveryCaptureLock(tx);
    /* The Work row is the lock: Remove takes it before it deletes the Work's opening conversation, so a save cannot slip in
       behind a removal. It also makes two retries wait for one another. */
    const work = await tx.query<{ id: string }>(
      `SELECT w.id FROM living_works w
         JOIN living_work_expressions e ON e.living_work_id = w.id AND e.expression_type = 'manuscript' AND e.declared_by = $2
         JOIN member_manuscripts m ON m.id = e.expression_id AND m.member_id = $2
        WHERE m.id = $1 AND w.member_id = $2
        ORDER BY e.declared_at ASC, w.id ASC LIMIT 1
        FOR UPDATE OF w`,
      [manuscriptId, memberId],
    );
    const livingWorkId = work.rows[0]?.id;
    if (!livingWorkId) return { ok: false, refusal: 'not_found' };

    // Read only once the writing is proven the member's own: another writer's structure is never read here.
    const canonical = await canonicalFingerprint(manuscriptId, tx);
    const staleness = computeStaleness({
      frozen: null, canonicalAtOpen: canonical, now: { canonicalFingerprint: canonical }, frozenProposalId: null,
    });

    // Looked for first, and the tombstone second: a delete that lands between the two is then always seen.
    const held = await tx.query<{ manuscript_id: string }>(`SELECT manuscript_id FROM ask_threads WHERE id = $1`, [threadId]);
    if (held.rows[0]) {
      return held.rows[0].manuscript_id === manuscriptId ? { ok: true, threadId } : { ok: false, refusal: 'conflict' };
    }

    const deleted = await tx.query(
      `SELECT 1 FROM provenance_tombstones WHERE object_kind = 'ask_threads' AND object_id = $1`, [threadId]);
    if (deleted.rows.length > 0) return { ok: false, refusal: 'deleted' };

    await openThreadWithClient(tx, {
      id: threadId, manuscriptId, memberId, anchor: { on: 'work' }, reading: null, canonicalAtOpen: canonical, initiatedBy: 'maia', keep,
    });
    for (const [i, x] of exchanges.entries()) {
      await appendTurnWithClient(tx, { threadId, memberId, speaker: 'author', body: x.words, staleness, keep });
      await appendTurnWithClient(tx, {
        threadId, memberId, speaker: 'maia', body: x.reply, staleness, keep,
        answerProvenance: { ...(provenances[i] as Record<string, unknown>), opening: { livingWorkId } },
      });
    }
    return { ok: true, threadId };
  });
}

/** The only notes an opening conversation's deletion manifest may carry: fixed sentences, never anything said. */
export const OPENING_NOTES = [
  'Writer opening conversation deleted by verified member request',
  'Writer opening conversation deleted with its Work, by verified member request',
] as const;

async function tombstone(tx: TransactionClient, threadIds: readonly string[], note: string): Promise<void> {
  if (threadIds.length === 0) return;
  const manifest = await tx.query<{ id: string }>(
    `INSERT INTO deletion_manifests (reason_class, authorized_by, executed_at, note)
     VALUES ('member_deletion', 'verified-member-self-service', now(), $1) RETURNING id`, [note]);
  const manifestId = manifest.rows[0]?.id;
  if (!manifestId) throw new Error('r20_manifest_not_created');
  for (const id of threadIds) {
    await tx.query(
      `INSERT INTO provenance_tombstones (manifest_id, object_kind, object_id) VALUES ($1::uuid, 'ask_threads', $2)
       ON CONFLICT (object_kind, object_id) DO NOTHING`, [manifestId, id]);
  }
}

const IS_OPENING = `EXISTS (SELECT 1 FROM ask_turns u WHERE u.thread_id = t.id AND u.speaker = 'maia'
  AND u.answer_provenance->'opening'->>'livingWorkId' IS NOT NULL)`;

/** The writer deletes this one conversation. Their writing and their Work are untouched. */
export async function deleteOpeningConversation(memberId: string, manuscriptId: string, threadId: string): Promise<boolean> {
  return transaction(async (tx) => {
    await takeRecoveryCaptureLock(tx);
    const gone = await tx.query<{ id: string }>(
      `DELETE FROM ask_threads t WHERE t.id = $1 AND t.member_id = $2 AND t.manuscript_id = $3 AND ${IS_OPENING} RETURNING t.id`,
      [threadId, memberId, manuscriptId]);
    await tombstone(tx, gone.rows.map((r) => r.id), OPENING_NOTES[0]);
    return gone.rows.length > 0;
  });
}

/** Inside the removal of a Work: the conversation it began from goes with it, wherever its writing now lives. */
export async function deleteOpeningConversationsOfWork(tx: TransactionClient, livingWorkId: string, memberId: string): Promise<void> {
  const gone = await tx.query<{ id: string }>(
    `DELETE FROM ask_threads t WHERE t.member_id = $2 AND EXISTS (
       SELECT 1 FROM ask_turns u WHERE u.thread_id = t.id AND u.speaker = 'maia'
          AND u.answer_provenance->'opening'->>'livingWorkId' = $1::uuid::text)
     RETURNING t.id`, [livingWorkId, memberId]);
  await tombstone(tx, gone.rows.map((r) => r.id), OPENING_NOTES[1]);
}
