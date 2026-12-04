/**
 * Disposable PostgreSQL witness: a second "Use it" in one conversation, and Undo stepping back through both.
 * Founder rulings 2026-12-02 (#1800 comment 7350608769).
 *
 * FICTIONAL ONLY. Runs against the walk harness's throwaway database and refuses any other:
 *   scripts/witness/ws-continuity-walk.sh up
 *   DATABASE_URL=postgresql://fictional@127.0.0.1:54329/walk_fictional npx tsx scripts/witness/ws-second-use-it-witness.ts
 *
 * The REAL authorizeVersion, executeAuthorization, undoApplication and readApplicationRecovery, real triggers and
 * constraints. No model is called: the versions are written through the store as the fictional writer's own.
 * The first edit deliberately still CONTAINS the original words, the case where seeking the original would replace half
 * of an accepted edit.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { query, transaction, closePool } from '@/lib/db/postgres';
import { appendAuthoredVersion } from '@/lib/manuscript/proposalChain/store';
import { openEditorialRelationshipAtSelection, readEditorialThread } from '@/lib/manuscript/editorialRuntime/thread';
import { createEditorialRelationshipCustody } from '@/lib/writers-studio/relationshipCustody';
import { splitStoredSection } from '@/lib/manuscript/sections/sectionProjection';
import { TurnPosture } from '@/lib/sanctuary/turnPosture';
import { authorizeVersion } from '@/lib/manuscript/revisionAuthorization/store';
import { executeAuthorization } from '@/lib/manuscript/revisionAuthorization/execute';
import { readApplicationRecovery, undoApplication } from '@/lib/manuscript/editorialRuntime/recovery';

const ORIGINAL = 'The harbour woke slowly,';
const FIRST = 'The harbour woke slowly, boat by boat,';
const SECOND = 'The harbour woke, boat by boat,';
const THIRD = 'Boat by boat, the harbour woke,';
const pass = (line: string) => console.log(`PASS ${line}`);

async function main() {
  const db = (await query<{ name: string; usr: string }>('SELECT current_database() name, current_user usr')).rows[0]!;
  assert.equal(db.name, 'walk_fictional'); assert.equal(db.usr, 'fictional');

  const f = (await query<{ member_id: string; work_id: string; draft_id: string; section_id: string }>(
    `SELECT d.member_id, d.manuscript_id AS work_id, d.id AS draft_id, s.id AS section_id
       FROM member_manuscripts m JOIN manuscript_working_drafts d ON d.manuscript_id = m.id
       JOIN manuscript_draft_sections s ON s.draft_id = d.id
      WHERE m.title = 'The Long Harbour' AND position($1 in s.text) > 0`, [ORIGINAL])).rows[0];
  assert.ok(f, 'fictional fixture');
  const text = async () => (await query<{ text: string }>(
    'SELECT text FROM manuscript_draft_sections WHERE id = $1', [f.section_id])).rows[0]!.text;
  const version = async () => Number((await query<{ version: string }>(
    'SELECT version FROM manuscript_working_drafts WHERE id = $1', [f.draft_id])).rows[0]!.version);
  const count = (body: string, part: string) => body.split(part).length - 1;
  const atStart = await text();
  assert.equal(count(atStart, ORIGINAL), 1);

  /* The conversation is opened the way the Studio opens it: the writer's relationship, then a passage selection. */
  const lw = (await query<{ living_work_id: string }>(
    `SELECT living_work_id FROM living_work_expressions
      WHERE expression_type = 'manuscript' AND expression_id = $1 AND declared_by = $2`, [f.work_id, f.member_id])).rows[0];
  assert.ok(lw, 'fictional Work declaration');
  const rel = await createEditorialRelationshipCustody({ memberId: f.member_id, livingWorkId: lw.living_work_id, manuscriptId: f.work_id });
  assert.equal(rel.ok, true, rel.ok ? '' : rel.reason); if (!rel.ok) throw Error(rel.reason);
  const heading = (await query<{ heading: string | null }>(
    `SELECT ms.heading FROM manuscript_draft_sections s LEFT JOIN manuscript_sections ms ON ms.id = s.source_section_id
      WHERE s.id = $1`, [f.section_id])).rows[0]!.heading;
  const body = splitStoredSection(atStart, heading)!.body;
  const start = Array.from(body.slice(0, body.indexOf(ORIGINAL))).length;
  const opened = await openEditorialRelationshipAtSelection({
    identity: { status: 'verified', memberId: f.member_id }, sectionId: f.section_id,
    relationshipId: rel.relationship.id, posture: TurnPosture.resolve({ sanctuary: false }),
    range: { start, end: start + Array.from(ORIGINAL).length }, revisionNumber: await version(),
  });
  assert.equal(opened.ok, true, opened.ok ? '' : opened.reason); if (!opened.ok) throw Error(opened.reason);
  const chain = { id: opened.chainId }; const thread = opened.threadId;
  const add = async (replacementText: string, supersedes: string | null) => {
    const r = await appendAuthoredVersion(f.member_id, chain.id, { supersedes, author: 'member', replacementText });
    assert.equal(r.outcome, 'appended'); if (r.outcome !== 'appended') throw Error(r.reason);
    return r.version.id;
  };
  const v1 = await add(FIRST, null); const v2 = await add(SECOND, v1); const v3 = await add(THIRD, v2);
  const standing = () => readApplicationRecovery(f.member_id, thread);

  const apply = async (versionId: string) => {
    const a = await authorizeVersion(f.member_id, chain.id, versionId);
    assert.equal(a.ok, true, a.ok ? '' : a.reason); if (!a.ok) throw Error(a.reason);
    const e = await executeAuthorization(f.member_id, a.authorization.id);
    assert.equal(e.outcome, 'executed', e.outcome === 'refused' ? e.reason : '');
    return { id: a.authorization.id, against: a.authorization.guard.expectedText };
  };

  /* 1 · first Use it: against the original. */
  const a1 = await apply(v1);
  assert.equal(a1.against, ORIGINAL);
  assert.equal(count(await text(), FIRST), 1);
  assert.equal((await standing())?.replacedText, ORIGINAL);
  pass('first "Use it" replaces the original wording, and the record names the words it replaced');

  /* 2 · second Use it, no Undo: against the STANDING wording, which still contains the original's characters. */
  const a2 = await apply(v2);
  assert.equal(a2.against, FIRST);
  assert.equal(await text(), atStart.replace(ORIGINAL, SECOND));
  assert.equal(count(await text(), 'boat by boat'), 1);
  assert.deepEqual(await standing().then((s) => s && [s.versionId, s.undone, s.canUndo]), [v2, false, true]);
  assert.equal((await standing())?.replacedText, FIRST);
  pass('second "Use it" replaces the accepted edit whole (not the original words inside it); it is what stands');

  /* 3 · Undo is most recent first: the older edit cannot be undone while the newer stands. */
  assert.deepEqual(await undoApplication(f.member_id, a1.id), { kind: 'refused', reason: 'work_moved' });
  assert.equal(await text(), atStart.replace(ORIGINAL, SECOND));
  pass('the older accepted edit cannot be undone while a newer one stands; nothing moved');

  /* 4 · Undo steps back once: the first accepted edit is back and stands. */
  assert.equal((await undoApplication(f.member_id, a2.id)).kind, 'undone');
  assert.equal(await text(), atStart.replace(ORIGINAL, FIRST));
  assert.deepEqual(await standing().then((s) => s && [s.versionId, s.undone, s.canUndo]), [v1, false, true]);
  assert.deepEqual(await undoApplication(f.member_id, a2.id), { kind: 'refused', reason: 'already_undone' });
  pass('Undo puts the first accepted edit back, and it can be undone in turn; a repeated Undo is refused');

  /* 5 · a third edit accepted after an Undo is against the edit that stands, then both step back to the original. */
  const a3 = await apply(v3);
  assert.equal(a3.against, FIRST);
  assert.equal((await undoApplication(f.member_id, a3.id)).kind, 'undone');
  assert.equal((await undoApplication(f.member_id, a1.id)).kind, 'undone');
  assert.equal(await text(), atStart);
  assert.deepEqual(await standing().then((s) => s && [s.undone, s.canUndo]), [true, false]);
  pass('Undo, Undo returns the writer’s original wording exactly; nothing stands and nothing more can be undone');

  /* 6 · with nothing standing, the original law decides again. */
  const a4 = await apply(v2);
  assert.equal(a4.against, ORIGINAL);
  assert.equal((await undoApplication(f.member_id, a4.id)).kind, 'undone');
  assert.equal(await text(), atStart);
  pass('after every edit is undone, "Use it" is against the original wording again');

  /* 6b · a proposal MAIA offers on an accepted edit is marked once that edit is undone (walk 2026-12-03, item 3).
     Through the real thread read: `readAcceptedEdits`, the standing wording and the maia-only filter. */
  const pause = () => new Promise((resolve) => setTimeout(resolve, 25));
  const marked = async (versionId: string) => {
    const view = await readEditorialThread({ status: 'verified', memberId: f.member_id }, thread);
    assert.equal(view.ok, true); if (!view.ok) throw Error(view.reason);
    return view.view.versions.find((v) => v.id === versionId)?.offeredOnUndoneEdit === true;
  };
  const a6 = await apply(v1);
  await pause();
  const offered = await appendAuthoredVersion(f.member_id, chain.id,
    { supersedes: v3, author: 'maia', replacementText: 'The harbour stirred, boat by boat,' });
  assert.equal(offered.outcome, 'appended'); if (offered.outcome !== 'appended') throw Error(offered.reason);
  const vM = offered.version.id;
  assert.equal(await marked(vM), false);
  await pause();
  assert.equal((await undoApplication(f.member_id, a6.id)).kind, 'undone');
  assert.equal(await marked(vM), true);
  await pause();
  const a6b = await apply(v1);
  assert.equal(await marked(vM), false);
  assert.equal((await undoApplication(f.member_id, a6b.id)).kind, 'undone');
  assert.equal(await marked(vM), true);
  assert.equal(await text(), atStart);
  pass('a proposal offered on an accepted edit is marked after that edit is undone, and not while the same wording stands');

  /* 7 · refusals while an accepted edit stands. Hand changes are made as raw writes to the fictional section. */
  const a5 = await apply(v1);
  const stands = await text();
  /* The draft's sections must flatten to its content (a database law), so both move in one transaction. */
  const setText = (body: string) => transaction(async (tx) => {
    const now = (await tx.query<{ text: string }>('SELECT text FROM manuscript_draft_sections WHERE id = $1', [f.section_id])).rows[0]!.text;
    const content = (await tx.query<{ content: string }>('SELECT content FROM manuscript_working_drafts WHERE id = $1', [f.draft_id])).rows[0]!.content;
    assert.equal(count(content, now), 1);
    await tx.query('UPDATE manuscript_working_drafts SET content = $2 WHERE id = $1', [f.draft_id, content.replace(now, body)]);
    await tx.query('UPDATE manuscript_draft_sections SET text = $2 WHERE id = $1', [f.section_id, body]);
  });

  await setText(stands.replace(FIRST, 'The harbour stirred,'));
  const gone = await authorizeVersion(f.member_id, chain.id, v2);
  assert.deepEqual(gone.ok ? null : gone.reason, 'expected_text_absent');
  pass('the accepted words were changed by hand: a further "Use it" is refused');

  await setText(`${stands}\n\n${FIRST}`);
  const twice = await authorizeVersion(f.member_id, chain.id, v2);
  assert.deepEqual(twice.ok ? null : twice.reason, 'expected_text_ambiguous');
  pass('the accepted words appear twice: a further "Use it" is refused');

  /* Founder 2026-12-03: identical words elsewhere are never mistaken for the passage. */
  await setText(`${stands.replace(FIRST, 'The harbour stirred,')}\n\nMuch later she wrote it again: ${FIRST} and stopped.`);
  const elsewhere = await authorizeVersion(f.member_id, chain.id, v2);
  assert.deepEqual(elsewhere.ok ? null : elsewhere.reason, 'expected_text_ambiguous');
  pass('the accepted words were rewritten by hand and stand once elsewhere: a further "Use it" is refused');

  await setText(stands.replace(FIRST, 'The harbour woke slowly, boat after boat,'));
  const inside = await authorizeVersion(f.member_id, chain.id, v2);
  assert.deepEqual(inside.ok ? null : inside.reason, 'expected_text_absent');
  assert.equal((await standing())?.atItsPlace, false);
  pass('only the original words survive inside a hand-changed edit: refused, not half-replaced; the edit is reported as not at its place');

  /* A typo fixed right beside the accepted edit does not disturb it: it is still at its place and can be replaced. */
  await setText(stands.replace(`${FIRST} and the salt`, `${FIRST} and then the salt`));
  assert.notEqual(await text(), stands);
  assert.equal((await standing())?.atItsPlace, true);
  const beside = await authorizeVersion(f.member_id, chain.id, v3);
  assert.equal(beside.ok && beside.authorization.guard.expectedText, FIRST);
  pass('a hand change right beside the accepted edit leaves it at its place: a further "Use it" is still against it');

  await setText(stands);
  assert.equal((await standing())?.atItsPlace, true);
  const foreign = await authorizeVersion(randomUUID(), chain.id, v2);
  assert.equal(foreign.ok, false);
  pass('another member cannot authorize in this conversation');

  assert.equal((await undoApplication(f.member_id, a5.id)).kind, 'undone');
  assert.equal(await text(), atStart);
  pass('the section ends exactly as it began');
  await closePool();
}
main().catch(async (e) => { console.error('FAIL', e.message); await closePool(); process.exitCode = 1; });
