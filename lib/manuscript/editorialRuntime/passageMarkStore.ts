/**
 * Writing a passage's place mark when its conversation opens (design step 2: write, read nowhere).
 *
 * Founder rulings 2026-12-03 (#1800 comments 7381979945, 7381995530). Pure rules: `lib/manuscript/passageMark.ts`.
 * Table: `writer_editorial_passage_marks` (migration 20261203000001; LOCAL CANDIDATE, not applied to production).
 *
 * ⛔ ADVISORY, NEVER A GATE ON OPENING. A conversation without a mark keeps today's rules ("Refuse only if I changed
 * it": no mark is not a refusal). So a mark that cannot be written, for any reason, including the table not existing
 * where the migration has not been applied, must not refuse or disturb the opening. The write runs inside its own
 * SAVEPOINT in the caller's transaction and is rolled back to it on any error; the opening proceeds exactly as before.
 * ⛔ Only the error CODE is logged. Never the passage, the body, or any text.
 * ⛔ The caller passes the projected body and the passage it has just validated in the same transaction; nothing here
 * re-reads the Work, and nothing comes from the request.
 */
import type { TransactionClient } from '@/lib/db/postgres';
import { markFor } from '@/lib/manuscript/passageMark';

const SAVEPOINT = 'passage_mark_open';

export async function recordPassageMarkAtOpen(
  tx: TransactionClient,
  input: {
    readonly chainId: string; readonly memberId: string; readonly draftId: string; readonly sectionId: string;
    readonly body: string; readonly passage: string;
  },
): Promise<'recorded' | 'skipped'> {
  const mark = markFor(input.body, input.passage);
  if (!mark) return 'skipped';
  await tx.query(`SAVEPOINT ${SAVEPOINT}`);
  try {
    await tx.query(
      `INSERT INTO writer_editorial_passage_marks
         (proposal_chain_id, member_id, draft_id, target_section_id, slot_start, slot_length, body_digest)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [input.chainId, input.memberId, input.draftId, input.sectionId, mark.start, mark.length, mark.digest]);
    await tx.query(`RELEASE SAVEPOINT ${SAVEPOINT}`);
    return 'recorded';
  } catch (error) {
    await tx.query(`ROLLBACK TO SAVEPOINT ${SAVEPOINT}`);
    const code = typeof (error as { code?: unknown })?.code === 'string' ? (error as { code: string }).code : 'unknown';
    console.warn(`[passage-mark] not recorded at open (code ${code}); the conversation opens without one`);
    return 'skipped';
  }
}
