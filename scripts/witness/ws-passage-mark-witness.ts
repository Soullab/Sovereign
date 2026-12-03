/**
 * Disposable PostgreSQL witness: the passage place mark, written at open (design step 2; founder rulings 2026-12-03).
 *
 * FICTIONAL ONLY. Runs against the walk harness's throwaway database and refuses any other:
 *   scripts/witness/ws-continuity-walk.sh up
 *   DATABASE_URL=postgresql://fictional@127.0.0.1:54329/walk_fictional npx tsx scripts/witness/ws-passage-mark-witness.ts
 *
 * The REAL migration 20261203000001, the REAL opening path, real triggers. No model is called.
 */
import assert from 'node:assert/strict';
import { query, closePool } from '@/lib/db/postgres';
import { openEditorialRelationshipAtSelection } from '@/lib/manuscript/editorialRuntime/thread';
import { createEditorialRelationshipCustody } from '@/lib/writers-studio/relationshipCustody';
import { splitStoredSection } from '@/lib/manuscript/sections/sectionProjection';
import { TurnPosture } from '@/lib/sanctuary/turnPosture';
import { digestOfBody, readMark } from '@/lib/manuscript/passageMark';

const PASSAGE = 'The harbour woke slowly,';
const pass = (line: string) => console.log(`PASS ${line}`);
const refused = async (sql: string, args: unknown[], code: string) => {
  let message = 'no error';
  try { await query(sql, args); } catch (e) { message = String((e as { message?: string }).message); }
  assert.ok(message.includes(code), `expected "${code}", got "${message}"`);
};

async function main() {
  const db = (await query<{ name: string; usr: string }>('SELECT current_database() name, current_user usr')).rows[0]!;
  assert.equal(db.name, 'walk_fictional'); assert.equal(db.usr, 'fictional');

  const f = (await query<{ member_id: string; work_id: string; draft_id: string; section_id: string; text: string; heading: string | null; version: string }>(
    `SELECT d.member_id, d.manuscript_id AS work_id, d.id AS draft_id, s.id AS section_id, s.text, ms.heading, d.version
       FROM member_manuscripts m JOIN manuscript_working_drafts d ON d.manuscript_id = m.id
       JOIN manuscript_draft_sections s ON s.draft_id = d.id
       LEFT JOIN manuscript_sections ms ON ms.id = s.source_section_id
      WHERE m.title = 'The Long Harbour' AND position($1 in s.text) > 0`, [PASSAGE])).rows[0];
  assert.ok(f, 'fictional fixture');
  const body = splitStoredSection(f.text, f.heading)!.body;
  const lw = (await query<{ living_work_id: string }>(
    `SELECT living_work_id FROM living_work_expressions
      WHERE expression_type = 'manuscript' AND expression_id = $1 AND declared_by = $2`, [f.work_id, f.member_id])).rows[0]!;
  const rel = await createEditorialRelationshipCustody({ memberId: f.member_id, livingWorkId: lw.living_work_id, manuscriptId: f.work_id });
  assert.equal(rel.ok, true); if (!rel.ok) throw Error(rel.reason);
  const start = Array.from(body.slice(0, body.indexOf(PASSAGE))).length;
  const opened = await openEditorialRelationshipAtSelection({
    identity: { status: 'verified', memberId: f.member_id }, sectionId: f.section_id,
    relationshipId: rel.relationship.id, posture: TurnPosture.resolve({ sanctuary: false }),
    range: { start, end: start + Array.from(PASSAGE).length }, revisionNumber: Number(f.version),
  });
  assert.equal(opened.ok, true, opened.ok ? '' : opened.reason); if (!opened.ok) throw Error(opened.reason);

  /* 1 · the opening wrote exactly one mark, true for the section as it is, holding no text. */
  const rows = (await query<Record<string, unknown>>(
    'SELECT * FROM writer_editorial_passage_marks WHERE proposal_chain_id = $1', [opened.chainId])).rows;
  assert.equal(rows.length, 1);
  const m = rows[0]!;
  assert.deepEqual([m.member_id, m.draft_id, m.target_section_id, m.retired_at], [f.member_id, f.draft_id, f.section_id, null]);
  assert.deepEqual(readMark({ start: Number(m.slot_start), length: Number(m.slot_length), digest: String(m.body_digest) }, body),
    { kind: 'placed', start: body.indexOf(PASSAGE), text: PASSAGE });
  assert.equal(JSON.stringify(m).includes('harbour'), false);
  pass('opening a passage conversation writes one mark: its place and a digest, no manuscript text');

  /* 2 · the database holds the mark to its conversation. */
  await refused('UPDATE writer_editorial_passage_marks SET member_id = gen_random_uuid() WHERE proposal_chain_id = $1', [opened.chainId], 'passage_mark_identity_immutable');
  await refused('UPDATE writer_editorial_passage_marks SET target_section_id = gen_random_uuid() WHERE proposal_chain_id = $1', [opened.chainId], 'passage_mark_identity_immutable');
  await refused(`INSERT INTO writer_editorial_passage_marks (proposal_chain_id, member_id, draft_id, target_section_id, slot_start, slot_length, body_digest)
                 VALUES ($1, $5, $2, $3, 0, 1, $4)`, [opened.chainId, f.draft_id, f.section_id, digestOfBody('x'), f.member_id], 'duplicate key');
  await refused(`INSERT INTO writer_editorial_passage_marks (proposal_chain_id, member_id, draft_id, target_section_id, slot_start, slot_length, body_digest)
                 VALUES ($1, gen_random_uuid(), $2, $3, 0, 1, $4)`, [opened.chainId, f.draft_id, f.section_id, digestOfBody('x')], 'passage_mark_chain_mismatch');
  pass('a mark cannot be moved to another member or section, cannot be written for another member, and a conversation has at most one');

  const other = (await query<{ id: string }>(
    `SELECT c.id FROM proposal_chains c WHERE c.member_id = $1 AND NOT EXISTS
       (SELECT 1 FROM writer_editorial_passage_marks k WHERE k.proposal_chain_id = c.id) LIMIT 1`, [f.member_id])).rows[0];
  if (other) {
    await refused(`INSERT INTO writer_editorial_passage_marks (proposal_chain_id, member_id, draft_id, target_section_id, slot_start, slot_length, body_digest)
                   VALUES ($1, $2, gen_random_uuid(), gen_random_uuid(), 0, 1, $3)`, [other.id, f.member_id, digestOfBody('x')], 'passage_mark_chain_mismatch');
    pass('a mark naming a draft or section that is not its conversation’s is refused');
  }

  /* 3 · the place may move; retirement is one-way. */
  await query('UPDATE writer_editorial_passage_marks SET slot_start = slot_start + 3, body_digest = $2 WHERE proposal_chain_id = $1', [opened.chainId, digestOfBody('moved')]);
  await query('UPDATE writer_editorial_passage_marks SET retired_at = now() WHERE proposal_chain_id = $1', [opened.chainId]);
  await refused('UPDATE writer_editorial_passage_marks SET retired_at = NULL WHERE proposal_chain_id = $1', [opened.chainId], 'passage_mark_retired');
  await refused('UPDATE writer_editorial_passage_marks SET slot_start = 0 WHERE proposal_chain_id = $1', [opened.chainId], 'passage_mark_retired');
  pass('a mark can be moved, then retired; a retired mark is never revived or moved');

  /* 4 · the FK that erasure relies on. */
  const fk = (await query<{ confdeltype: string }>(
    `SELECT confdeltype FROM pg_constraint WHERE conrelid = 'writer_editorial_passage_marks'::regclass AND contype = 'f'`)).rows;
  assert.deepEqual(fk.map((r) => r.confdeltype), ['c']);
  pass('the mark hangs from its proposal chain ON DELETE CASCADE (it cannot outlive the conversation)');
  await closePool();
}
main().catch(async (e) => { console.error('FAIL', e.message); await closePool(); process.exitCode = 1; });
