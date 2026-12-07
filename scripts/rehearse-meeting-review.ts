/**
 * Synthetic rehearsal of the meeting review (#1895, Stage 1b) against a REAL database.
 *
 *   DATABASE_URL=postgresql://…/meeting_rehearsal_<x> PHI_ENCRYPTION_KEY=<test key> \
 *     npx tsx scripts/rehearse-meeting-review.ts
 *
 * Walks "The Unfolding Story — Writer's Studio launch" with four invented people through the
 * same store and policy the route uses, then runs Co-Lab gate section 9 and proves each gate
 * check can fail (negative controls, rolled back). Every name and line is invented.
 *
 * ⛔ Refuses any database whose name does not contain "rehearsal". It creates members, a team
 * and a meeting; it must never touch a database that holds real people.
 */
import { randomUUID, createHash } from 'crypto';
import { Pool } from 'pg';

const url = process.env.DATABASE_URL ?? '';
const dbName = url.split('/').pop()?.split('?')[0] ?? '';
if (!/rehearsal/.test(dbName)) {
  console.error(`Refusing: database "${dbName}" is not a rehearsal database.`);
  process.exit(2);
}
if (!process.env.PHI_ENCRYPTION_KEY) {
  console.error('Refusing: set PHI_ENCRYPTION_KEY to a test key (records are stored encrypted).');
  process.exit(2);
}

let failures = 0;
const step = (n: string, text: string) => console.log(`\n▸ ${n}  ${text}`);
function check(label: string, cond: boolean, detail?: unknown) {
  if (cond) console.log(`   ✅ ${label}`);
  else { failures++; console.log(`   ❌ ${label}${detail === undefined ? '' : `  → ${JSON.stringify(detail)}`}`); }
}

async function main() {
  const store = await import('../lib/meetingReview/store');
  const { MEETING_GATE_CHECKS } = await import('../lib/meetingReview/gateChecks');
  const pool = new Pool({ connectionString: url });
  const q = { query: (sql: string, params?: unknown[]) => pool.query(sql, params as unknown[]) };

  // ── Seed: four people who met, one teammate who did not, one Co-Lab, one meeting ──
  const tag = randomUUID().slice(0, 8);
  const people = ['Ada', 'Bram', 'Cleo', 'Dov', 'Esme'].map((name) => ({ name, id: randomUUID(), username: `${name.toLowerCase()}-${tag}` }));
  const [ada, bram, cleo, dov, esme] = people;
  for (const p of people) {
    await q.query(
      `INSERT INTO members (id, passkey, username, password_hash, name, onboarded) VALUES ($1, $2, $3, $4, $5, TRUE)`,
      [p.id, `REHEARSAL-${p.username}`, p.username, createHash('sha256').update(`rehearsal-${tag}`).digest('hex'), p.name],
    );
  }
  const teamId = randomUUID();
  await q.query(`INSERT INTO studio_teams (id, name, owner_id) VALUES ($1, $2, $3)`, [teamId, `Unfolding Story ${tag}`, ada.id]);
  for (const p of people) {
    await q.query(`INSERT INTO studio_team_members (team_id, member_id, role) VALUES ($1, $2, $3)`, [teamId, p.id, p === ada ? 'owner' : 'member']);
  }
  const practitionerId = randomUUID();
  await q.query(
    `INSERT INTO practitioners (id, name, email, slug, member_id) VALUES ($1, 'Ada', $2, $3, $4)`,
    [practitionerId, `ada-${tag}@rehearsal.invalid`, `ada-${tag}`, ada.id],
  );
  const encounterId = randomUUID();
  await q.query(
    `INSERT INTO encounters (id, practitioner_id, team_id, title, encounter_type) VALUES ($1, $2, $3, $4, 'meeting')`,
    [encounterId, practitionerId, teamId, 'The Unfolding Story — Writer’s Studio launch'],
  );
  const pid: Record<string, string> = {};
  for (const p of [ada, bram, cleo, dov]) {
    pid[p.name] = randomUUID();
    await q.query(
      `INSERT INTO encounter_participants (id, encounter_id, display_name, role, member_id) VALUES ($1, $2, $3, 'participant', $4)`,
      [pid[p.name], encounterId, p.name, p.id],
    );
  }
  console.log(`Seeded meeting ${encounterId} (tag ${tag}).`);

  const change = (who: { id: string }, fn: Parameters<typeof store.changeMeeting>[2]) => store.changeMeeting(encounterId, who.id, fn);
  const view = async (who: { id: string }) => store.readMeeting(q, encounterId, who.id);
  const viewOk = async (who: { id: string }) => { const v = await view(who); if (!v.ok) throw new Error(`view refused ${JSON.stringify(v)}`); return v.value; };

  step('1', 'Esme, a teammate who was not there, tries to open the meeting');
  const esmeFirst = await view(esme);
  check('Esme gets the same answer as for a meeting that does not exist', !esmeFirst.ok && esmeFirst.status === 404);

  step('2', 'Ada takes part and brings the meeting in');
  check('Ada cannot bring it in before taking part', !(await change(ada, (c) => store.importRecord(c, 'Ada: hi', 'manual'))).ok);
  await change(ada, (c) => store.answerConsent(c, 'join', 'grant'));
  const record = [
    'Ada: Welcome. Today we settle the Writer’s Studio launch.',
    'Bram: We should hold the launch until the audio chapter is finished.',
    'Cleo: The manuscript is ready for a first reader circle.',
    'Cleo: I can have the announcement ready the week after.',
    'Dov: Who is designing the cover?',
  ].join('\n');
  const imported = await change(ada, (c) => store.importRecord(c, record, 'manual'));
  check('the record arrives as five lines', imported.ok && (imported.value as { turns: number }).turns === 5, imported);
  const owned = await q.query(`SELECT id FROM encounters WHERE id = $1 AND practitioner_id = $2 AND review_mode IS NULL`, [encounterId, practitionerId]);
  check('the Encounter owner’s practitioner routes no longer match this meeting', owned.rows.length === 0);
  const raw = await q.query(`SELECT raw_text, raw_text_enc FROM encounter_transcripts WHERE encounter_id = $1`, [encounterId]);
  check('no raw copy of the record is kept (withdrawal can remove words entirely)', raw.rows[0].raw_text === null && raw.rows[0].raw_text_enc === null);
  const plain = await q.query(`SELECT count(*)::int AS n FROM transcript_turns WHERE encounter_id = $1 AND (text IS NOT NULL OR text_enc IS NULL)`, [encounterId]);
  check('every line is stored encrypted only', plain.rows[0].n === 0);
  const bramBefore = await viewOk(bram);
  check('Bram, who has not chosen yet, sees only his choices', bramBefore.turns.length === 0 && bramBefore.viewer.kind === 'participant' && !bramBefore.viewer.joined);

  step('3', 'Everyone takes part; Ada matches speakers, with one mistake');
  for (const p of [bram, cleo, dov]) await change(p, (c) => store.answerConsent(c, 'join', 'grant'));
  const adaView = await viewOk(ada);
  const ids = adaView.turns.map((t) => t.id);
  check('Ada sees all five lines as “only you”', adaView.turns.length === 5 && adaView.turns.every((t) => t.state === 'only_you'));
  await change(ada, (c) => store.setSpeaker(c, [ids[0]], pid.Ada));
  await change(ada, (c) => store.setSpeaker(c, [ids[1]], pid.Bram));
  await change(ada, (c) => store.setSpeaker(c, [ids[2], ids[3]], pid.Cleo)); // line 4 was actually Dov
  await change(ada, (c) => store.setSpeaker(c, [ids[4]], pid.Dov));
  const cleoWaiting = await viewOk(cleo);
  check('Cleo sees no line yet, only that five are waiting', cleoWaiting.turns.length === 0 && cleoWaiting.waitingCount === 5);

  step('4', 'Each person answers for themselves; Dov declines MAIA');
  for (const p of [ada, bram, cleo, dov]) {
    await change(p, (c) => store.answerConsent(c, 'retain_transcript', 'grant'));
    await change(p, (c) => store.answerConsent(c, 'share_artifact', 'grant'));
    await change(p, (c) => store.answerConsent(c, 'maia_attendance', p === dov ? 'refuse' : 'grant'));
  }
  const cleoSees = await viewOk(cleo);
  check('the five lines are now shared', cleoSees.turns.length === 5 && cleoSees.turns.every((t) => t.state === 'shared'));
  const dovRow = cleoSees.consent.find((x) => x.displayName === 'Dov')!;
  check('Cleo sees that Dov has answered, not what he answered', dovRow.notYet.length === 0 && !JSON.stringify(cleoSees.consent).match(/refuse|grant/));
  check('Q1: MAIA may read nothing in this meeting', cleoSees.maia.eligible === false && cleoSees.maia.reason === 'speaker_without_maia_attendance');

  step('5', 'Dov says line 4 was his, and confirms it');
  const fixed = await change(dov, (c) => store.setSpeaker(c, [ids[3]], pid.Dov));
  await change(dov, (c) => store.confirmSpeaker(c, ids[3]));
  const line4 = (await viewOk(bram)).turns.find((t) => t.id === ids[3])!;
  check('the correction is visible to everyone, with its history', fixed.ok && line4.speaker?.displayName === 'Dov' && line4.speaker.status === 'confirmed'
    && line4.history.map((h) => h.status).join(',') === 'claimed,corrected,confirmed', line4);
  check('Bram cannot confirm a line that is not his', !(await change(bram, (c) => store.confirmSpeaker(c, ids[0]))).ok);

  step('6', 'Decisions: proposed by one person, accepted by another');
  const para = await change(ada, (c) => store.propose(c, 'decision', { text: 'Release waits for the narrated section.', basis: 'derived', dependsOn: [ids[1]] }));
  const paraId = (para as { value: { id: string } }).value.id;
  const comm = await change(dov, (c) => store.propose(c, 'commitment', { text: 'Announcement ready the week after launch.', basis: 'derived', dependsOn: [ids[3]] }));
  const commId = (comm as { value: { id: string } }).value.id;
  await change(dov, (c) => store.propose(c, 'open_question', { text: 'Who designs the cover?', basis: 'derived', dependsOn: [ids[4]] }));
  const beforeAccept = (await viewOk(bram)).contributions.find((x) => x.id === paraId)!;
  check('a proposal is not a decision', beforeAccept.status === 'proposed' && beforeAccept.acceptedByName === null);
  await change(cleo, (c) => store.accept(c, paraId));
  await change(ada, (c) => store.accept(c, commId));
  const accepted = (await viewOk(bram)).contributions.filter((x) => x.status === 'accepted');
  check('both decisions name who accepted them', accepted.length === 2 && accepted.every((x) => !!x.acceptedByName));

  step('7', 'Private notes, and one shared by its author');
  await change(bram, (c) => store.writeNote(c, 'BRAM-PRIVATE: talk to the narrator first.', 'private'));
  const cleoNote = await change(cleo, (c) => store.writeNote(c, 'Reader circle: ask three writers.', 'private'));
  check('Cleo’s view never shows Bram’s private note', !JSON.stringify(await viewOk(cleo)).includes('BRAM-PRIVATE'));
  await change(cleo, (c) => store.shareNote(c, (cleoNote as { value: { id: string } }).value.id));
  check('Cleo’s note is shared once she chooses', (await viewOk(dov)).notes.some((n) => n.body.startsWith('Reader circle') && n.visibility === 'shared'));
  check('Ada cannot share Bram’s note', !(await change(ada, (c) => store.shareNote(c, 'x'))).ok);

  step('8', 'Esme may review once everyone who was there agrees');
  const g = await change(ada, (c) => store.proposeGrant(c, esme.username));
  const gid = (g as { value: { id: string } }).value.id;
  await change(bram, (c) => store.decideGrant(c, gid, 'approve'));
  await change(cleo, (c) => store.decideGrant(c, gid, 'approve'));
  check('three of four agreeing is not enough', !(await view(esme)).ok);
  await change(dov, (c) => store.decideGrant(c, gid, 'approve'));
  const esmeView = await viewOk(esme);
  check('Esme sees the shared record and accepted decisions only', esmeView.viewer.kind === 'grantee' && esmeView.turns.length === 5
    && esmeView.contributions.every((x) => x.status === 'accepted') && !JSON.stringify(esmeView).includes('BRAM-PRIVATE'));
  check('Esme cannot change anything', !(await change(esme, (c) => store.writeNote(c, 'hi', 'private'))).ok);

  step('9', 'Co-Lab gate section 9 on a healthy meeting');
  for (const g9 of MEETING_GATE_CHECKS) {
    const n = (await q.query(g9.sql)).rows[0].n;
    check(`${g9.id} ${g9.pass}`, n === 0, n);
  }

  step('10', 'Bram withdraws his words (Q3 + Q3.1)');
  const withdraw = await change(bram, (c) => store.answerConsent(c, 'retain_transcript', 'revoke'));
  check('the withdrawal names his line and the paraphrase', withdraw.ok
    && JSON.stringify((withdraw.value as { withdrawn: unknown }).withdrawn) === JSON.stringify({ turnIds: [ids[1]], revisionIds: [(await q.query(`SELECT id FROM encounter_contribution_revisions WHERE contribution_id = $1`, [paraId])).rows[0].id], contributionIds: [paraId] }), withdraw);
  const t2 = (await q.query(`SELECT text, text_enc, speaker, withdrawn_at FROM transcript_turns WHERE id = $1`, [ids[1]])).rows[0];
  check('his line is empty in the database, typed name included, and marked withdrawn', t2.text === null && t2.text_enc === null && t2.speaker === null && t2.withdrawn_at !== null);
  const r1 = (await q.query(`SELECT body_enc, quarantined_at FROM encounter_contribution_revisions WHERE contribution_id = $1`, [paraId])).rows[0];
  check('the paraphrased decision is emptied and quarantined, although it quotes nothing', r1.body_enc === null && r1.quarantined_at !== null);
  for (const p of [ada, cleo, dov]) {
    const v = await viewOk(p);
    const json = JSON.stringify(v);
    check(`${p.name}: line 2 reads “withdrawn by the speaker”, the decision is set aside, its words are gone`,
      v.turns.find((t) => t.id === ids[1])?.state === 'withdrawn' && v.contributions.find((x) => x.id === paraId)?.status === 'quarantined'
      && !json.includes('narrated section') && !json.includes('audio chapter'));
  }
  check('the commitment that never rested on Bram stands', (await viewOk(cleo)).contributions.find((x) => x.id === commId)?.status === 'accepted');
  const esmeAfterBram = await view(esme);
  check('Esme’s review access still stands (it rests on approvals, not on Bram’s words), and shows none of his words',
    esmeAfterBram.ok && !JSON.stringify(esmeAfterBram.value).includes('audio chapter') && !JSON.stringify(esmeAfterBram.value).includes('narrated section'));
  check('Bram cannot take his words back for this meeting', !(await change(bram, (c) => store.answerConsent(c, 'retain_transcript', 'grant'))).ok);

  step('11', 'Cleo writes the decision again in her own words');
  const viaWithdrawn = await change(cleo, (c) => store.revise(c, paraId, { text: 'Release waits for the narrated section.', basis: 'derived', dependsOn: [ids[1]] }));
  check('citing the withdrawn line is refused', !viaWithdrawn.ok);
  const own = await change(cleo, (c) => store.revise(c, paraId, {
    text: 'Release follows the production schedule for the audio edition.', basis: 'independent', dependsOn: [],
    basisNote: 'The producer’s published schedule.',
  }));
  check('an independent re-author is accepted as revision 2, a proposal again', own.ok && (own.value as { revision: number }).revision === 2);
  await change(ada, (c) => store.accept(c, paraId));
  const back = (await viewOk(dov)).contributions.find((x) => x.id === paraId)!;
  check('it returns, written by Cleo, accepted by Ada, resting on no withdrawn line',
    back.status === 'accepted' && back.revision === 2 && back.authoredByName === 'Cleo' && back.acceptedByName === 'Ada' && back.dependsOn.length === 0, back);

  step('12', 'Returning in a new session');
  const fresh = new Pool({ connectionString: url });
  const again = await store.readMeeting({ query: (s, p) => fresh.query(s, p as unknown[]) }, encounterId, dov.id);
  await fresh.end();
  const before = await viewOk(dov);
  check('Dov finds the same accepted revisions and open questions', again.ok && JSON.stringify(again.value.contributions) === JSON.stringify(before.contributions));
  check('nothing withdrawn reappears', again.ok && !JSON.stringify(again.value).includes('narrated section'));

  step('13', 'Gate section 9 after the withdrawal');
  for (const g9 of MEETING_GATE_CHECKS) {
    const n = (await q.query(g9.sql)).rows[0].n;
    check(`${g9.id} still passes`, n === 0, n);
  }

  step('14', 'Negative controls: each gate check can fail (all rolled back)');
  const client = await pool.connect();
  const count = async (id: string) => (await client.query(MEETING_GATE_CHECKS.find((c) => c.id === id)!.sql)).rows[0].n as number;
  const control = async (label: string, id: string, sql: string, params: unknown[]) => {
    await client.query('BEGIN');
    try {
      await client.query(sql, params);
      check(`${id} fails when ${label}`, (await count(id)) > 0);
    } finally {
      await client.query('ROLLBACK');
    }
  };
  await control('the author of a meeting note is no longer a member of the meeting’s Co-Lab', '9.1a',
    `DELETE FROM studio_team_members WHERE team_id = $1 AND member_id = $2`, [teamId, bram.id]);
  await control('a review grant names someone outside the Co-Lab', '9.1b',
    `DELETE FROM studio_team_members WHERE team_id = $1 AND member_id = $2`, [teamId, esme.id]);
  await control('a MAIA reading exists while Dov declined MAIA', '9.2',
    `INSERT INTO encounter_moments (encounter_id, moment_type, title, artifact_type) VALUES ($1, 'insight', 'reading', 'ai_candidate')`, [encounterId]);
  await control('an accepted decision stands on a quarantined revision', '9.3',
    `UPDATE encounter_contributions SET accepted_revision = 1 WHERE id = $1`, [paraId]);
  await control('an item nobody accepted is carried to Co-Lab', '9.4',
    `WITH d AS (INSERT INTO studio_decisions (practitioner_id, title, context) VALUES ($2, 'carried', 'x') RETURNING id)
     UPDATE encounter_contributions SET carried_decision_id = (SELECT id FROM d) WHERE encounter_id = $1 AND kind = 'open_question'`,
    [encounterId, practitionerId]);
  await control('a live revision cites a withdrawn line', '9.5',
    `INSERT INTO encounter_contribution_revisions (encounter_id, contribution_id, revision, body_enc, body_enc_meta, basis, depends_on_turn_ids, authored_by_participant_id)
     VALUES ($1, $2, 9, 'x', '{}'::jsonb, 'derived', ARRAY[$3]::uuid[], $4)`, [encounterId, commId, ids[1], pid.Ada]);

  step('15', 'The schema holds even if the application did not');
  const refusedBySchema = async (label: string, sql: string, params: unknown[]) => {
    await client.query('BEGIN');
    try { await client.query(sql, params); check(`schema refuses: ${label}`, false); }
    catch { check(`schema refuses: ${label}`, true); }
    finally { await client.query('ROLLBACK'); }
  };
  await refusedBySchema('an accepted decision with no acceptor',
    `UPDATE encounter_contributions SET accepted_by_participant_id = NULL WHERE id = $1`, [commId]);
  await refusedBySchema('confirming a line on someone else’s behalf',
    `INSERT INTO transcript_turn_attributions (encounter_id, turn_id, speaker_participant_id, status, by_participant_id) VALUES ($1, $2, $3, 'confirmed', $4)`,
    [encounterId, ids[0], pid.Ada, pid.Cleo]);
  await refusedBySchema('rewriting a revision’s basis',
    `UPDATE encounter_contribution_revisions SET basis = 'independent', depends_on_turn_ids = '{}' WHERE contribution_id = $1`, [commId]);
  await refusedBySchema('un-quarantining a revision',
    `UPDATE encounter_contribution_revisions SET quarantined_at = NULL, body_enc = 'x', body_enc_meta = '{}' WHERE contribution_id = $1 AND revision = 1`, [paraId]);
  await refusedBySchema('putting words back into a withdrawn line',
    `UPDATE transcript_turns SET text = 'back' WHERE id = $1`, [ids[1]]);
  await refusedBySchema('rewriting an attribution',
    `UPDATE transcript_turn_attributions SET speaker_participant_id = $2 WHERE turn_id = $1`, [ids[0], pid.Dov]);
  await refusedBySchema('a consent decision made for someone else',
    `INSERT INTO encounter_consent_events (encounter_id, participant_id, actor_participant_id, purpose, action, agreement_version, generation)
     VALUES ($1, $2, $3, 'maia_attendance', 'grant', 'exp21-r3a-v1', 1)`, [encounterId, pid.Dov, pid.Ada]);

  // ── S2a additions (founder ruling 2026-12-07, decision 6) ──────────────────

  step('16', 'An intention for the meeting (B6c)');
  check('Esme, a reviewer, cannot set it', !(await change(esme, (c) => store.setIntention(c, 'x'))).ok);
  const setI = await change(ada, (c) => store.setIntention(c, 'Settle the launch order and who carries each part.'));
  check('Ada sets it', setI.ok);
  const iv = (await viewOk(bram)).intention;
  check('Bram sees it, with who set it', iv?.text === 'Settle the launch order and who carries each part.' && iv.setByName === 'Ada', iv);
  check('Esme, a reviewer, sees it too', (await viewOk(esme)).intention?.text?.startsWith('Settle the launch') === true);
  const iRow = (await q.query(`SELECT meeting_intention_enc AS e FROM encounters WHERE id = $1`, [encounterId])).rows[0];
  check('it is stored encrypted only', typeof iRow.e === 'string' && !iRow.e.includes('launch order'));
  check('too long an intention is refused', !(await change(ada, (c) => store.setIntention(c, 'x'.repeat(501)))).ok);

  step('17', 'Delete my note (B3b)');
  const bramNoteId = (await q.query(`SELECT id FROM encounter_reflections WHERE encounter_id = $1 AND author_participant_id = $2`, [encounterId, pid.Bram])).rows[0].id;
  check('Ada cannot delete Bram’s note', !(await change(ada, (c) => store.deleteNote(c, bramNoteId))).ok);
  check('Bram deletes his private note', (await change(bram, (c) => store.deleteNote(c, bramNoteId))).ok);
  const cleoNoteId = (cleoNote as { value: { id: string } }).value.id;
  check('Cleo deletes her shared note', (await change(cleo, (c) => store.deleteNote(c, cleoNoteId))).ok);
  const left = await q.query(`SELECT count(*)::int AS n FROM encounter_reflections WHERE id = ANY($1::uuid[])`, [[bramNoteId, cleoNoteId]]);
  check('both rows are gone from the database', left.rows[0].n === 0);
  check('the group no longer sees Cleo’s note', !(await viewOk(dov)).notes.some((n) => n.body.startsWith('Reader circle')));

  step('18', 'The next meeting: since we last met (B6b)');
  const encounter2 = randomUUID();
  await q.query(
    `INSERT INTO encounters (id, practitioner_id, team_id, title, encounter_type, created_at) VALUES ($1, $2, $3, $4, 'meeting', NOW() + interval '1 second')`,
    [encounter2, practitionerId, teamId, 'The Unfolding Story — week two'],
  );
  const pid2: Record<string, string> = {};
  for (const p of [ada, bram, cleo, dov]) {
    pid2[p.name] = randomUUID();
    await q.query(
      `INSERT INTO encounter_participants (id, encounter_id, display_name, role, member_id) VALUES ($1, $2, $3, 'participant', $4)`,
      [pid2[p.name], encounter2, p.name, p.id],
    );
  }
  const change2 = (who: { id: string }, fn: Parameters<typeof store.changeMeeting>[2]) => store.changeMeeting(encounter2, who.id, fn);
  const view2Ok = async (who: { id: string }) => { const v = await store.readMeeting(q, encounter2, who.id); if (!v.ok) throw new Error(`view2 refused ${JSON.stringify(v)}`); return v.value; };
  const since = (await view2Ok(ada)).sinceLastMet;
  const sinceText = JSON.stringify(since);
  check('Ada sees what week one accepted, and its open question', !!since && since.encounterId === encounterId
    && sinceText.includes('production schedule') && sinceText.includes('Announcement ready') && sinceText.includes('Who designs the cover'), since);
  check('nothing withdrawn, private or merely proposed comes along', !sinceText.includes('narrated section') && !sinceText.includes('BRAM-PRIVATE'));
  check('Esme, who is not in week two, cannot open it', !(await store.readMeeting(q, encounter2, esme.id)).ok);

  step('19', 'Cleo closes her Soullab account (B3a)');
  for (const p of [ada, bram, cleo, dov]) {
    for (const purpose of ['join', 'retain_transcript', 'share_artifact']) await change2(p, (c) => store.answerConsent(c, purpose, 'grant'));
  }
  await change2(ada, (c) => store.importRecord(c, 'Ada: Week two.\nCleo: The reader circle meets on Thursdays.', 'manual'));
  const ids2 = (await view2Ok(ada)).turns.map((t) => t.id);
  await change2(ada, (c) => store.setSpeaker(c, [ids2[0]], pid2.Ada));
  await change2(ada, (c) => store.setSpeaker(c, [ids2[1]], pid2.Cleo));
  const onCleo = await change2(dov, (c) => store.propose(c, 'decision', { text: 'Thursday it is.', basis: 'derived', dependsOn: [ids2[1]] }));
  const onCleoId = (onCleo as { value: { id: string } }).value.id;
  await change2(bram, (c) => store.accept(c, onCleoId));
  const byCleo = await change2(dov, (c) => store.propose(c, 'commitment', { text: 'Dov drafts the invitation.', basis: 'independent', dependsOn: [], basisNote: 'Dov offered after the call.' }));
  const byCleoId = (byCleo as { value: { id: string } }).value.id;
  await change2(cleo, (c) => store.accept(c, byCleoId));
  await change2(cleo, (c) => store.setIntention(c, 'CLEO-INTENTION: plan the reader circle.'));
  await change2(cleo, (c) => store.writeNote(c, 'CLEO-PRIVATE: bring snacks.', 'private'));
  const cleoGrant = await change2(cleo, (c) => store.proposeGrant(c, esme.username));
  check('week two is ready: Cleo spoke, accepted, set the intention, wrote a note and asked for a reviewer',
    cleoGrant.ok && (await view2Ok(ada)).intention?.text.startsWith('CLEO-INTENTION') === true);
  for (const g9 of MEETING_GATE_CHECKS) {
    const n = (await q.query(g9.sql)).rows[0].n;
    check(`${g9.id} passes before the account closes`, n === 0, n);
  }

  // The same order the account-deletion route uses: withdrawal first, then the member row.
  const del = await pool.connect();
  try {
    await del.query('BEGIN');
    const res = await store.withdrawFromAllMeetings(del, cleo.id);
    check('the withdrawal reaches both of Cleo’s meetings', res.meetings === 2, res);
    await del.query(`DELETE FROM members WHERE id = $1`, [cleo.id]);
    await del.query('COMMIT');
  } catch (e) {
    await del.query('ROLLBACK');
    check('the account closes', false, String(e));
  } finally {
    del.release();
  }
  check('the member row is gone', (await q.query(`SELECT 1 FROM members WHERE id = $1`, [cleo.id])).rows.length === 0);
  const cleoTurns = await q.query(
    `SELECT count(*)::int AS n FROM transcript_turns WHERE id = ANY($1::uuid[]) AND (text_enc IS NOT NULL OR withdrawn_at IS NULL)`,
    [[ids[2], ids2[1]]],
  );
  check('her lines in both meetings are empty and marked withdrawn', cleoTurns.rows[0].n === 0);
  const after2 = await view2Ok(ada);
  const after2Json = JSON.stringify(after2);
  check('the decision resting on her line is set aside', after2.contributions.find((x) => x.id === onCleoId)?.status === 'quarantined');
  check('what she alone accepted returns to a proposal, for someone else to accept',
    after2.contributions.find((x) => x.id === byCleoId)?.status === 'proposed' && after2.contributions.find((x) => x.id === byCleoId)?.acceptedByName === null);
  check('her intention is cleared', after2.intention === null);
  check('her review request is withdrawn', after2.grants.length === 0
    && (await q.query(`SELECT count(*)::int AS n FROM encounter_review_grants WHERE encounter_id = $1 AND withdrawn_at IS NULL`, [encounter2])).rows[0].n === 0);
  check('her notes are gone from the database',
    (await q.query(`SELECT count(*)::int AS n FROM encounter_reflections WHERE author_participant_id = ANY($1::uuid[])`, [[pid.Cleo, pid2.Cleo]])).rows[0].n === 0);
  check('she appears as “A former participant”, and none of her words remain in the view',
    after2.participants.some((p) => p.displayName === 'A former participant') && !after2Json.includes('Thursdays')
    && !after2Json.includes('CLEO-') && !after2Json.includes('"Cleo"'));
  const revokes = await q.query(
    `SELECT count(*)::int AS n FROM encounter_consent_events WHERE participant_id = ANY($1::uuid[]) AND action = 'revoke' AND actor_participant_id = participant_id`,
    [[pid.Cleo, pid2.Cleo]],
  );
  check('each yes she had given is revoked in her own name', revokes.rows[0].n === 7, revokes.rows[0]);
  for (const g9 of MEETING_GATE_CHECKS) {
    const n = (await q.query(g9.sql)).rows[0].n;
    check(`${g9.id} still passes after the account closes`, n === 0, n);
  }
  // Awaiting a founder ruling (collective vs personal): revisions she authored that stand accepted.
  const labels = await q.query(`SELECT count(*)::int AS n FROM transcript_turns WHERE id = ANY($1::uuid[]) AND speaker IS NOT NULL`, [[ids[2], ids2[1]]]);
  check('her withdrawn lines no longer carry the name the importer typed', labels.rows[0].n === 0, labels.rows[0]);
  const esmeAfterCleo = await view(esme);
  check('week one: Esme’s access, which Cleo approved, still stands (current rule), and shows none of Cleo’s words',
    esmeAfterCleo.ok && !JSON.stringify(esmeAfterCleo.value).includes('first reader circle') && !JSON.stringify(esmeAfterCleo.value).includes('"Cleo"'));
  const authored = await q.query(`SELECT count(*)::int AS n FROM encounter_contribution_revisions WHERE authored_by_participant_id = ANY($1::uuid[]) AND body_enc IS NOT NULL`, [[pid.Cleo, pid2.Cleo]]);
  console.log(`   ℹ awaiting the founder's ruling on collective vs personal: readable revisions she authored that others accepted: ${authored.rows[0].n}`);
  client.release();
  await pool.end();

  console.log(`\n${failures === 0 ? '✅ REHEARSAL PASSED' : `❌ REHEARSAL FAILED: ${failures} check(s)`}  (meeting ${encounterId})`);
  const { closePool } = await import('../lib/db/postgres');
  await closePool();
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => { console.error('Rehearsal error:', err); process.exit(1); });
