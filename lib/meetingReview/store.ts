/**
 * Meeting review store, Stage 1b (#1895). The only IO for the meeting review.
 *
 * Every change runs in ONE transaction that first locks the meeting's Encounter row, then
 * loads a fresh snapshot, asks the pure policy, and writes. Two people acting at once are
 * therefore decided one after the other against current state, never against a stale read.
 */
import { randomUUID } from 'crypto';
import { transaction } from '@/lib/db/postgres';
import type { EncounterConsentEvent } from '@/lib/encounters/consentDecision';
import {
  decryptContributionBody,
  decryptMeetingIntention,
  decryptReflectionRow,
  decryptTurnRows,
  encryptContributionBody,
  encryptMeetingIntention,
  encryptReflectionBody,
  encryptTurnText,
} from '@/lib/security/phiAccessors/encounterTranscripts';
import * as policy from './policy';
import type { MeetingSnapshot, Refusal, Viewer } from './policy';

export interface Queryable {
  query(sql: string, params?: unknown[]): Promise<{ rows: any[] }>;
}

const ms = (v: unknown): number => (v instanceof Date ? v.getTime() : v == null ? 0 : new Date(String(v)).getTime());
const msOrNull = (v: unknown): number | null => (v == null ? null : ms(v));

/**
 * Load one meeting. Returns null when the Encounter does not exist or is not a meeting.
 *
 * A meeting-review participant is a participant row with role 'participant' whose member
 * belongs to the meeting's Co-Lab. Rows for people who are not members cannot consent, so
 * they are not participants of the review.
 */
export async function loadSnapshot(q: Queryable, encounterId: string, opts: { lock?: boolean } = {}): Promise<MeetingSnapshot | null> {
  const enc = await q.query(
    `SELECT id, title, team_id, consent_agreement_version, consent_generation,
            meeting_intention_enc, meeting_intention_enc_meta, meeting_intention_set_by_participant_id, meeting_intention_set_at
       FROM encounters WHERE id = $1 AND encounter_type = 'meeting'${opts.lock ? ' FOR UPDATE' : ''}`,
    [encounterId],
  );
  const e = enc.rows[0];
  if (!e) return null;

  // One query at a time: inside a transaction they share a single client.
  const parts = await q.query(
      `SELECT ep.id, tm.member_id, ep.display_name
         FROM encounter_participants ep
         LEFT JOIN studio_team_members tm ON tm.team_id = $2 AND tm.member_id = ep.member_id
        WHERE ep.encounter_id = $1 AND ep.role = 'participant'
        ORDER BY ep.created_at, ep.id`,
      [encounterId, e.team_id],
    );
  const consent = await q.query(
      `SELECT id AS event_id, encounter_id, participant_id, actor_participant_id, purpose, action,
              agreement_version, generation, EXTRACT(EPOCH FROM decided_at) * 1000 AS decided_at_ms
         FROM encounter_consent_events
        WHERE encounter_id = $1 AND agreement_version = $2 AND generation = $3 AND legacy_provenance = FALSE
        ORDER BY decided_at, id`,
      [encounterId, e.consent_agreement_version, e.consent_generation],
    );
  const transcript = await q.query(`SELECT imported_by_participant_id FROM encounter_transcripts WHERE encounter_id = $1`, [encounterId]);
  const turns = await q.query(
      `SELECT id, encounter_id, speaker, text, text_enc, text_enc_meta, turn_index, withdrawn_at
         FROM transcript_turns WHERE encounter_id = $1 ORDER BY turn_index, id`,
      [encounterId],
    );
  const attrs = await q.query(
      `SELECT turn_id, speaker_participant_id, status, by_participant_id, created_at
         FROM transcript_turn_attributions WHERE encounter_id = $1 ORDER BY created_at, id`,
      [encounterId],
    );
  const contribs = await q.query(
      `SELECT id, kind, status, proposed_by_participant_id, accepted_revision, accepted_by_participant_id, accepted_at, created_at
         FROM encounter_contributions WHERE encounter_id = $1 ORDER BY created_at, id`,
      [encounterId],
    );
  const revs = await q.query(
      `SELECT id, contribution_id, revision, body_enc, body_enc_meta, basis, depends_on_turn_ids,
              authored_by_participant_id, quarantined_at, created_at
         FROM encounter_contribution_revisions WHERE encounter_id = $1 ORDER BY contribution_id, revision`,
      [encounterId],
    );
  const notes = await q.query(
      `SELECT id, encounter_id, body, body_enc, body_enc_meta, author_participant_id, visibility, created_at
         FROM encounter_reflections WHERE encounter_id = $1 AND author_role = 'participant' ORDER BY created_at, id`,
      [encounterId],
    );
  const grants = await q.query(
      `SELECT g.id, g.recipient_member_id, COALESCE(NULLIF(m.name, ''), m.username) AS recipient_name,
              g.proposed_by_participant_id, g.withdrawn_at
         FROM encounter_review_grants g JOIN members m ON m.id = g.recipient_member_id
        WHERE g.encounter_id = $1 ORDER BY g.created_at, g.id`,
      [encounterId],
    );
  const approvals = await q.query(
      `SELECT grant_id, participant_id, decision FROM encounter_review_grant_approvals WHERE encounter_id = $1`,
      [encounterId],
    );

  const consentEvents: EncounterConsentEvent[] = consent.rows.map((r) => ({
    eventId: r.event_id,
    encounterId: r.encounter_id,
    participantId: r.participant_id,
    actorParticipantId: r.actor_participant_id,
    purpose: r.purpose,
    action: r.action,
    agreementVersion: r.agreement_version,
    generation: Number(r.generation),
    createdAt: Number(r.decided_at_ms),
  }));

  const decryptedTurns = decryptTurnRows(turns.rows, encounterId);
  const intentionText = decryptMeetingIntention(e, encounterId);

  return {
    encounterId,
    title: e.title ?? 'Meeting',
    agreementVersion: e.consent_agreement_version,
    generation: Number(e.consent_generation),
    participants: parts.rows.map((r) => ({ id: r.id, memberId: r.member_id ?? null, displayName: r.display_name ?? 'Participant' })),
    consentEvents,
    importerId: transcript.rows[0]?.imported_by_participant_id ?? null,
    turns: decryptedTurns.map((r: any) => ({
      id: r.id,
      index: Number(r.turn_index),
      label: r.speaker ?? null,
      text: r.withdrawn_at ? null : (r.text ?? null),
      withdrawnAt: msOrNull(r.withdrawn_at),
    })),
    attributions: attrs.rows.map((r) => ({
      turnId: r.turn_id,
      speakerId: r.speaker_participant_id,
      status: r.status,
      byId: r.by_participant_id,
      at: ms(r.created_at),
    })),
    contributions: contribs.rows.map((c) => ({
      id: c.id,
      kind: c.kind,
      status: c.status,
      proposedBy: c.proposed_by_participant_id,
      acceptedRevision: c.accepted_revision == null ? null : Number(c.accepted_revision),
      acceptedBy: c.accepted_by_participant_id ?? null,
      acceptedAt: msOrNull(c.accepted_at),
      createdAt: ms(c.created_at),
      revisions: revs.rows.filter((r) => r.contribution_id === c.id).map((r) => {
        const body = r.quarantined_at ? null : decryptContributionBody(r, encounterId);
        return {
          id: r.id,
          revision: Number(r.revision),
          text: body?.text ?? null,
          basisNote: body?.basisNote ?? null,
          basis: r.basis,
          dependsOn: r.depends_on_turn_ids ?? [],
          authoredBy: r.authored_by_participant_id,
          quarantinedAt: msOrNull(r.quarantined_at),
          createdAt: ms(r.created_at),
        };
      }),
    })),
    notes: notes.rows.map((r) => decryptReflectionRow(r, encounterId)).map((r: any) => ({
      id: r.id,
      authorId: r.author_participant_id,
      visibility: r.visibility,
      body: r.body ?? '',
      createdAt: ms(r.created_at),
    })),
    grants: grants.rows.map((g) => ({
      id: g.id,
      recipientMemberId: g.recipient_member_id,
      recipientName: g.recipient_name ?? 'A team member',
      proposedBy: g.proposed_by_participant_id,
      withdrawnAt: msOrNull(g.withdrawn_at),
      approvals: Object.fromEntries(approvals.rows.filter((a) => a.grant_id === g.id).map((a) => [a.participant_id, a.decision])),
    })),
    intention: intentionText && e.meeting_intention_set_by_participant_id
      ? { text: intentionText, setBy: e.meeting_intention_set_by_participant_id, setAt: ms(e.meeting_intention_set_at) }
      : null,
  };
}

// ─── Reading ─────────────────────────────────────────────────────────────────

export type Outcome<T> =
  | { ok: true; value: T }
  | { ok: false; status: 403 | 404 | 409 | 400; refusal: Refusal | 'not_found' };

const STATUS: Partial<Record<Refusal, 400 | 403 | 409>> = {
  not_a_participant: 403,
  not_joined: 403,
  not_permitted: 403,
  already_imported: 409,
  grant_exists: 409,
  not_proposed: 409,
  not_revisable: 409,
  not_acceptable: 409,
  not_readable: 409,
};
const refused = (refusal: Refusal) => ({ ok: false as const, status: STATUS[refusal] ?? 400, refusal });
const NOT_FOUND = { ok: false as const, status: 404 as const, refusal: 'not_found' as const };

/**
 * A meeting the member may not open is indistinguishable from one that does not exist.
 */
export async function readMeeting(q: Queryable, encounterId: string, memberId: string): Promise<Outcome<policy.MeetingView>> {
  const snap = await loadSnapshot(q, encounterId);
  if (!snap) return NOT_FOUND;
  const viewer = policy.resolveViewer(snap, memberId);
  if (!viewer) return NOT_FOUND;
  const view = policy.meetingView(snap, viewer);
  const prevId = await previousMeetingId(q, encounterId);
  if (prevId) {
    const prev = await loadSnapshot(q, prevId);
    if (prev) view.sinceLastMet = policy.sinceWeLastMet(prev, memberId);
  }
  return { ok: true, value: view };
}

/** The meeting of the same Co-Lab created just before this one, if any. */
async function previousMeetingId(q: Queryable, encounterId: string): Promise<string | null> {
  const r = await q.query(
    `SELECT p.id FROM encounters cur
       JOIN encounters p ON p.team_id = cur.team_id AND p.encounter_type = 'meeting' AND p.id <> cur.id
                        AND (p.created_at, p.id) < (cur.created_at, cur.id)
      WHERE cur.id = $1 AND cur.encounter_type = 'meeting' AND cur.team_id IS NOT NULL
      ORDER BY p.created_at DESC, p.id DESC LIMIT 1`,
    [encounterId],
  );
  return r.rows[0]?.id ?? null;
}

// ─── Changing ────────────────────────────────────────────────────────────────

type Ctx = { snap: MeetingSnapshot; me: string; tx: Queryable };

/** Lock, load, resolve the acting participant, run the change. Grantees cannot change anything. */
export async function changeMeeting<T>(
  encounterId: string,
  memberId: string,
  fn: (ctx: Ctx) => Promise<Outcome<T>>,
  run: typeof transaction = transaction,
): Promise<Outcome<T>> {
  return run(async (tx) => {
    const snap = await loadSnapshot(tx, encounterId, { lock: true });
    if (!snap) return NOT_FOUND;
    const viewer: Viewer | null = policy.resolveViewer(snap, memberId);
    if (!viewer) return NOT_FOUND;
    if (viewer.kind !== 'participant') return refused('not_a_participant');
    return fn({ snap, me: viewer.participantId, tx });
  });
}

const done = <T>(value: T): Outcome<T> => ({ ok: true, value });

export async function importRecord(ctx: Ctx, raw: string, source: 'upload' | 'manual'): Promise<Outcome<{ turns: number }>> {
  const allowed = policy.canImport(ctx.snap, ctx.me);
  if (!allowed.ok) return refused(allowed.refusal);
  const parsed = policy.parseRecord(raw);
  if (!parsed.ok) return refused(parsed.refusal);
  const id = ctx.snap.encounterId;
  // The raw text is NOT kept: a withdrawal must be able to remove a speaker's words entirely,
  // and the turns are the only copy.
  const labels = new Set(parsed.value.map((t) => t.label).filter(Boolean));
  const tr = await ctx.tx.query(
    `INSERT INTO encounter_transcripts (id, encounter_id, raw_text, raw_text_enc, raw_text_enc_meta, word_count, speaker_count, source, imported_by_participant_id)
     VALUES ($1, $2, NULL, NULL, NULL, $3, $4, $5, $6)
     ON CONFLICT (encounter_id) DO NOTHING
     RETURNING id`,
    [randomUUID(), id, raw.trim().split(/\s+/).length, labels.size, source, ctx.me],
  );
  if (tr.rows.length === 0) return refused('already_imported');
  const transcriptId = tr.rows[0].id;
  for (const t of parsed.value) {
    const turnId = randomUUID();
    const { text_enc, text_enc_meta } = encryptTurnText(t.text, turnId, id);
    await ctx.tx.query(
      `INSERT INTO transcript_turns (id, transcript_id, encounter_id, speaker, text, text_enc, text_enc_meta, turn_index)
       VALUES ($1, $2, $3, $4, NULL, $5, $6::jsonb, $7)`,
      [turnId, transcriptId, id, t.label, text_enc, text_enc_meta, t.index],
    );
  }
  await ctx.tx.query(`UPDATE encounters SET review_mode = 'participants', updated_at = NOW() WHERE id = $1`, [id]);
  return done({ turns: parsed.value.length });
}

export async function answerConsent(ctx: Ctx, purpose: string, action: string): Promise<Outcome<{ withdrawn?: policy.WithdrawalPlan; departed?: policy.DeparturePlan }>> {
  const allowed = policy.canAnswer(ctx.snap, ctx.me, purpose, action);
  if (!allowed.ok) return refused(allowed.refusal);
  const id = ctx.snap.encounterId;
  // Self only: the ledger's own CHECK (actor = participant) holds this in the schema too.
  await ctx.tx.query(
    `INSERT INTO encounter_consent_events
       (encounter_id, participant_id, actor_participant_id, kind, purpose, action, agreement_version, generation, decided_at, legacy_provenance)
     VALUES ($1, $2, $2, NULL, $3, $4, $5, $6, clock_timestamp(), FALSE)`,
    [id, ctx.me, allowed.value.purpose, allowed.value.action, ctx.snap.agreementVersion, ctx.snap.generation],
  );
  if (allowed.value.purpose === 'retain_transcript' && allowed.value.action === 'revoke') {
    const plan = policy.withdrawalPlan(ctx.snap, ctx.me);
    await applyWithdrawal(ctx.tx, id, ctx.me, plan);
    return done({ withdrawn: plan });
  }
  if (allowed.value.purpose === 'join' && allowed.value.action === 'revoke') {
    // Leaving the meeting (F1): a distinct event from withdrawing words. Planned on the
    // snapshot from before the revoke, so "still waiting" grants are judged as they stood.
    const plan = policy.departurePlan(ctx.snap, ctx.me);
    await applyDeparture(ctx.tx, id, ctx.me, plan);
    return done({ departed: plan });
  }
  return done({});
}

/**
 * Q3 + Q3.1, in one transaction with the revoke that caused it: the speaker's turns are
 * emptied (words and the typed speaker label) and marked, every revision resting on them is emptied and quarantined (by lineage,
 * not by wording), and every item whose current or accepted revision went is quarantined.
 */
export async function applyWithdrawal(tx: Queryable, encounterId: string, speakerId: string, plan: policy.WithdrawalPlan): Promise<void> {
  if (plan.turnIds.length > 0) {
    await tx.query(
      `UPDATE transcript_turns
          SET text = NULL, text_enc = NULL, text_enc_meta = NULL, speaker = NULL,
              withdrawn_at = clock_timestamp(), withdrawn_by_participant_id = $3
        WHERE encounter_id = $1 AND id = ANY($2::uuid[]) AND withdrawn_at IS NULL`,
      [encounterId, plan.turnIds, speakerId],
    );
  }
  if (plan.revisionIds.length > 0) {
    await tx.query(
      `UPDATE encounter_contribution_revisions
          SET body_enc = NULL, body_enc_meta = NULL, quarantined_at = clock_timestamp()
        WHERE encounter_id = $1 AND id = ANY($2::uuid[]) AND quarantined_at IS NULL`,
      [encounterId, plan.revisionIds],
    );
  }
  if (plan.contributionIds.length > 0) {
    await tx.query(
      `UPDATE encounter_contributions SET status = 'quarantined', updated_at = clock_timestamp()
        WHERE encounter_id = $1 AND id = ANY($2::uuid[])`,
      [encounterId, plan.contributionIds],
    );
  }
}

/** F1 + F2: what leaves with a person who leaves the meeting. Their words stay unless withdrawn. */
export async function applyDeparture(tx: Queryable, encounterId: string, participantId: string, plan: policy.DeparturePlan): Promise<void> {
  if (plan.releaseAcceptance.length > 0) {
    await tx.query(
      `UPDATE encounter_contributions
          SET status = 'proposed', accepted_revision = NULL, accepted_by_participant_id = NULL, accepted_at = NULL,
              updated_at = clock_timestamp()
        WHERE encounter_id = $1 AND id = ANY($2::uuid[]) AND status = 'accepted'`,
      [encounterId, plan.releaseAcceptance],
    );
  }
  if (plan.withdrawContributions.length > 0) {
    await tx.query(
      `UPDATE encounter_contribution_revisions
          SET body_enc = NULL, body_enc_meta = NULL, quarantined_at = clock_timestamp()
        WHERE encounter_id = $1 AND contribution_id = ANY($2::uuid[]) AND quarantined_at IS NULL`,
      [encounterId, plan.withdrawContributions],
    );
    await tx.query(
      `UPDATE encounter_contributions SET status = 'withdrawn', updated_at = clock_timestamp()
        WHERE encounter_id = $1 AND id = ANY($2::uuid[]) AND status IN ('proposed','quarantined','declined')`,
      [encounterId, plan.withdrawContributions],
    );
  }
  if (plan.setAsideRevisions.length > 0) {
    await tx.query(
      `UPDATE encounter_contribution_revisions
          SET body_enc = NULL, body_enc_meta = NULL, quarantined_at = clock_timestamp()
        WHERE encounter_id = $1 AND id = ANY($2::uuid[]) AND quarantined_at IS NULL`,
      [encounterId, plan.setAsideRevisions],
    );
    await tx.query(
      `UPDATE encounter_contributions SET status = 'quarantined', updated_at = clock_timestamp()
        WHERE encounter_id = $1 AND id = ANY($2::uuid[]) AND status = 'proposed'`,
      [encounterId, plan.setAsideContributions],
    );
  }
  if (plan.deleteNotes.length > 0) {
    await tx.query(
      `DELETE FROM encounter_reflections WHERE encounter_id = $1 AND id = ANY($2::uuid[]) AND author_participant_id = $3`,
      [encounterId, plan.deleteNotes, participantId],
    );
  }
  if (plan.clearIntention) {
    await tx.query(
      `UPDATE encounters SET meeting_intention_enc = NULL, meeting_intention_enc_meta = NULL,
              meeting_intention_set_by_participant_id = NULL, meeting_intention_set_at = NULL, updated_at = NOW()
        WHERE id = $1 AND meeting_intention_set_by_participant_id = $2`,
      [encounterId, participantId],
    );
  }
  if (plan.withdrawGrants.length > 0) {
    await tx.query(
      `UPDATE encounter_review_grants SET withdrawn_at = clock_timestamp()
        WHERE encounter_id = $1 AND id = ANY($2::uuid[]) AND withdrawn_at IS NULL`,
      [encounterId, plan.withdrawGrants],
    );
  }
  if (plan.deleteUnmatchedTurns.length > 0) {
    await tx.query(
      `DELETE FROM transcript_turns t
        WHERE t.encounter_id = $1 AND t.id = ANY($2::uuid[])
          AND NOT EXISTS (SELECT 1 FROM transcript_turn_attributions a WHERE a.turn_id = t.id)`,
      [encounterId, plan.deleteUnmatchedTurns],
    );
  }
}

export async function setSpeaker(ctx: Ctx, turnIds: string[], speakerId: string): Promise<Outcome<{ changed: number }>> {
  const allowed = policy.attributionChange(ctx.snap, ctx.me, turnIds, speakerId);
  if (!allowed.ok) return refused(allowed.refusal);
  for (const c of allowed.value) {
    await ctx.tx.query(
      `INSERT INTO transcript_turn_attributions (encounter_id, turn_id, speaker_participant_id, status, by_participant_id)
       VALUES ($1, $2, $3, $4, $5)`,
      [ctx.snap.encounterId, c.turnId, speakerId, c.status, ctx.me],
    );
  }
  return done({ changed: allowed.value.length });
}

export async function confirmSpeaker(ctx: Ctx, turnId: string): Promise<Outcome<{ confirmed: true }>> {
  const allowed = policy.canConfirm(ctx.snap, ctx.me, turnId);
  if (!allowed.ok) return refused(allowed.refusal);
  await ctx.tx.query(
    `INSERT INTO transcript_turn_attributions (encounter_id, turn_id, speaker_participant_id, status, by_participant_id)
     VALUES ($1, $2, $3, 'confirmed', $3)`,
    [ctx.snap.encounterId, turnId, ctx.me],
  );
  return done({ confirmed: true });
}

async function insertRevision(tx: Queryable, encounterId: string, contributionId: string, revision: number, authorId: string, input: policy.RevisionInput): Promise<void> {
  const revId = randomUUID();
  const { body_enc, body_enc_meta } = encryptContributionBody({ text: input.text, basisNote: input.basisNote ?? null }, revId, encounterId);
  await tx.query(
    `INSERT INTO encounter_contribution_revisions
       (id, encounter_id, contribution_id, revision, body_enc, body_enc_meta, basis, depends_on_turn_ids, authored_by_participant_id)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8::uuid[], $9)`,
    [revId, encounterId, contributionId, revision, body_enc, body_enc_meta, input.basis, input.dependsOn, authorId],
  );
}

export async function propose(ctx: Ctx, kind: policy.ContributionKind, input: policy.RevisionInput): Promise<Outcome<{ id: string }>> {
  const allowed = policy.canPropose(ctx.snap, ctx.me, kind, input);
  if (!allowed.ok) return refused(allowed.refusal);
  const cid = randomUUID();
  await ctx.tx.query(
    `INSERT INTO encounter_contributions (id, encounter_id, kind, status, proposed_by_participant_id) VALUES ($1, $2, $3, 'proposed', $4)`,
    [cid, ctx.snap.encounterId, kind, ctx.me],
  );
  await insertRevision(ctx.tx, ctx.snap.encounterId, cid, 1, ctx.me, allowed.value);
  return done({ id: cid });
}

export async function revise(ctx: Ctx, contributionId: string, input: policy.RevisionInput): Promise<Outcome<{ revision: number }>> {
  const allowed = policy.canRevise(ctx.snap, ctx.me, contributionId, input);
  if (!allowed.ok) return refused(allowed.refusal);
  const c = ctx.snap.contributions.find((x) => x.id === contributionId)!;
  const next = (policy.latestRevision(c)?.revision ?? 0) + 1;
  await insertRevision(ctx.tx, ctx.snap.encounterId, contributionId, next, ctx.me, allowed.value);
  // Back to a proposal: it becomes a decision again only when someone accepts it.
  await ctx.tx.query(
    `UPDATE encounter_contributions
        SET status = 'proposed', accepted_revision = NULL, accepted_by_participant_id = NULL, accepted_at = NULL,
            updated_at = clock_timestamp()
      WHERE encounter_id = $1 AND id = $2`,
    [ctx.snap.encounterId, contributionId],
  );
  return done({ revision: next });
}

export async function accept(ctx: Ctx, contributionId: string): Promise<Outcome<{ revision: number }>> {
  const allowed = policy.canAccept(ctx.snap, ctx.me, contributionId);
  if (!allowed.ok) return refused(allowed.refusal);
  await ctx.tx.query(
    `UPDATE encounter_contributions
        SET status = 'accepted', accepted_revision = $3, accepted_by_participant_id = $4, accepted_at = clock_timestamp(),
            updated_at = clock_timestamp()
      WHERE encounter_id = $1 AND id = $2 AND status = 'proposed'`,
    [ctx.snap.encounterId, contributionId, allowed.value.revision, ctx.me],
  );
  return done({ revision: allowed.value.revision });
}

export async function decline(ctx: Ctx, contributionId: string): Promise<Outcome<{ declined: true }>> {
  const allowed = policy.canDecline(ctx.snap, ctx.me, contributionId);
  if (!allowed.ok) return refused(allowed.refusal);
  await ctx.tx.query(
    `UPDATE encounter_contributions SET status = 'declined', updated_at = clock_timestamp()
      WHERE encounter_id = $1 AND id = $2 AND status = 'proposed'`,
    [ctx.snap.encounterId, contributionId],
  );
  return done({ declined: true });
}

export async function writeNote(ctx: Ctx, body: string, visibility: 'private' | 'shared'): Promise<Outcome<{ id: string }>> {
  const allowed = policy.canWriteNote(ctx.snap, ctx.me, body);
  if (!allowed.ok) return refused(allowed.refusal);
  if (visibility !== 'private' && visibility !== 'shared') return refused('invalid_text');
  const nid = randomUUID();
  const { body_enc, body_enc_meta } = encryptReflectionBody(allowed.value, nid, ctx.snap.encounterId);
  const author = await ctx.tx.query(`SELECT member_id FROM encounter_participants WHERE id = $1`, [ctx.me]);
  await ctx.tx.query(
    `INSERT INTO encounter_reflections (id, encounter_id, body, body_enc, body_enc_meta, authored_by, author_role, artifact_type, visibility, author_participant_id)
     VALUES ($1, $2, NULL, $3, $4::jsonb, $5, 'participant', 'human_reflection', $6, $7)`,
    [nid, ctx.snap.encounterId, body_enc, body_enc_meta, author.rows[0]?.member_id, visibility, ctx.me],
  );
  return done({ id: nid });
}

export async function shareNote(ctx: Ctx, noteId: string): Promise<Outcome<{ shared: true }>> {
  const allowed = policy.canShareNote(ctx.snap, ctx.me, noteId);
  if (!allowed.ok) return refused(allowed.refusal);
  await ctx.tx.query(
    `UPDATE encounter_reflections SET visibility = 'shared', updated_at = NOW()
      WHERE encounter_id = $1 AND id = $2 AND author_participant_id = $3 AND visibility = 'private'`,
    [ctx.snap.encounterId, noteId, ctx.me],
  );
  return done({ shared: true });
}

/** A grant names one recipient, who must be a member of the meeting's Co-Lab. */
export async function proposeGrant(ctx: Ctx, username: string): Promise<Outcome<{ id: string }>> {
  // Taking part comes first, so the lookup below never answers someone who is not.
  if (policy.ownAnswer(ctx.snap, ctx.me, 'join') !== 'yes') return refused('not_joined');
  const r = await ctx.tx.query(
    `SELECT m.id FROM members m
       JOIN encounters e ON e.id = $2
       JOIN studio_team_members tm ON tm.team_id = e.team_id AND tm.member_id = m.id
      WHERE lower(m.username) = lower($1)`,
    [String(username ?? '').trim(), ctx.snap.encounterId],
  );
  if (r.rows.length !== 1) return refused('unknown_participant');
  const recipient = r.rows[0].id;
  const allowed = policy.canProposeGrant(ctx.snap, ctx.me, recipient);
  if (!allowed.ok) return refused(allowed.refusal);
  const gid = randomUUID();
  await ctx.tx.query(
    `INSERT INTO encounter_review_grants (id, encounter_id, recipient_member_id, proposed_by_participant_id) VALUES ($1, $2, $3, $4)`,
    [gid, ctx.snap.encounterId, recipient, ctx.me],
  );
  // Proposing is the proposer's own approval.
  await ctx.tx.query(
    `INSERT INTO encounter_review_grant_approvals (encounter_id, grant_id, participant_id, decision) VALUES ($1, $2, $3, 'approve')`,
    [ctx.snap.encounterId, gid, ctx.me],
  );
  return done({ id: gid });
}

export async function decideGrant(ctx: Ctx, grantId: string, decision: 'approve' | 'decline'): Promise<Outcome<{ decided: true }>> {
  const allowed = policy.canDecideGrant(ctx.snap, ctx.me, grantId);
  if (!allowed.ok) return refused(allowed.refusal);
  if (decision !== 'approve' && decision !== 'decline') return refused('invalid_text');
  await ctx.tx.query(
    `INSERT INTO encounter_review_grant_approvals (encounter_id, grant_id, participant_id, decision) VALUES ($1, $2, $3, $4)
     ON CONFLICT (grant_id, participant_id) DO UPDATE SET decision = EXCLUDED.decision, decided_at = clock_timestamp()`,
    [ctx.snap.encounterId, grantId, ctx.me, decision],
  );
  return done({ decided: true });
}

/** Remove one of your own notes, private or shared. The row goes; nothing is kept. */
export async function deleteNote(ctx: Ctx, noteId: string): Promise<Outcome<{ deleted: true }>> {
  const allowed = policy.canDeleteNote(ctx.snap, ctx.me, noteId);
  if (!allowed.ok) return refused(allowed.refusal);
  await ctx.tx.query(
    `DELETE FROM encounter_reflections WHERE encounter_id = $1 AND id = $2 AND author_participant_id = $3 AND author_role = 'participant'`,
    [ctx.snap.encounterId, noteId, ctx.me],
  );
  return done({ deleted: true });
}

/** Set, change or clear (empty text) what the group means to do with this meeting. */
export async function setIntention(ctx: Ctx, text: string): Promise<Outcome<{ set: boolean }>> {
  const allowed = policy.canSetIntention(ctx.snap, ctx.me, text);
  if (!allowed.ok) return refused(allowed.refusal);
  const id = ctx.snap.encounterId;
  if (allowed.value === null) {
    await ctx.tx.query(
      `UPDATE encounters SET meeting_intention_enc = NULL, meeting_intention_enc_meta = NULL,
              meeting_intention_set_by_participant_id = NULL, meeting_intention_set_at = NULL, updated_at = NOW()
        WHERE id = $1`,
      [id],
    );
    return done({ set: false });
  }
  const { intention_enc, intention_enc_meta } = encryptMeetingIntention(allowed.value, id);
  await ctx.tx.query(
    `UPDATE encounters SET meeting_intention_enc = $2, meeting_intention_enc_meta = $3::jsonb,
            meeting_intention_set_by_participant_id = $4, meeting_intention_set_at = clock_timestamp(), updated_at = NOW()
      WHERE id = $1`,
    [id, intention_enc, intention_enc_meta, ctx.me],
  );
  return done({ set: true });
}

// ─── Account erasure (B3a) ───────────────────────────────────────────────────

/**
 * Run inside the account-deletion transaction, BEFORE the member row is deleted. For every
 * meeting the member took part in, it performs the same withdrawal they could perform
 * themselves (each yes revoked in their own name, their words emptied, everything resting on
 * them quarantined), then releases what stood in their name alone and removes their notes.
 * Their participant row stays, renamed, so the ledger keeps its shape.
 *
 * A no-op on a database without the meeting-review tables.
 */
export async function withdrawFromAllMeetings(tx: Queryable, memberId: string): Promise<{ meetings: number }> {
  const present = await tx.query(`SELECT to_regclass('public.encounter_contributions') IS NOT NULL AS present`);
  if (!present.rows[0]?.present) return { meetings: 0 };
  const rows = await tx.query(
    `SELECT ep.id AS participant_id, ep.encounter_id
       FROM encounter_participants ep JOIN encounters e ON e.id = ep.encounter_id
      WHERE ep.member_id = $1 AND ep.role = 'participant' AND e.encounter_type = 'meeting'
      ORDER BY ep.encounter_id`,
    [memberId],
  );
  for (const r of rows.rows) {
    const snap = await loadSnapshot(tx, r.encounter_id, { lock: true });
    if (!snap) continue;
    const pid: string = r.participant_id;
    const plan = policy.accountErasurePlan(snap, pid);
    const id = snap.encounterId;
    for (const purpose of plan.revoke) {
      await tx.query(
        `INSERT INTO encounter_consent_events
           (encounter_id, participant_id, actor_participant_id, kind, purpose, action, agreement_version, generation, decided_at, legacy_provenance)
         VALUES ($1, $2, $2, NULL, $3, 'revoke', $4, $5, clock_timestamp(), FALSE)`,
        [id, pid, purpose, snap.agreementVersion, snap.generation],
      );
    }
    await applyWithdrawal(tx, id, pid, plan.withdrawal);
    await applyDeparture(tx, id, pid, plan.departure);
    if (plan.deleteNotes.length > 0) {
      await tx.query(
        `DELETE FROM encounter_reflections WHERE encounter_id = $1 AND id = ANY($2::uuid[]) AND author_participant_id = $3`,
        [id, plan.deleteNotes, pid],
      );
    }
    await tx.query(`UPDATE encounter_participants SET display_name = 'A former participant' WHERE id = $1`, [pid]);
  }
  return { meetings: rows.rows.length };
}
