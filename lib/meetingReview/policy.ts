/**
 * Meeting review policy, Stage 1b (#1895). PURE: no IO, no clock, no randomness.
 *
 * Contract: docs/design/contracts/session-room-meeting.md (v2.1). Every rule about who may
 * see what lives here, so the routes only load a snapshot, ask this module, and write.
 *
 * Consent is the EXP-21 Encounter consent law (lib/encounters/consentDecision.ts), used
 * unchanged. The turn-visibility and MAIA-context rules follow the merged H1 harness
 * (lib/teamMeeting/review.ts and context.ts): a turn stays shared only while EVERY person it
 * has ever been attributed to keeps retain_transcript, and MAIA's context excludes any turn
 * ever attributed to someone whose consent no longer allows her.
 *
 * MAIA is NOT bound in 1b. `maiaEligibility` exists so that Stage 3 binds through it and so
 * the Co-Lab gate and the tests can hold it to Q1 now.
 */
import {
  decideEncounterConsent,
  type EncounterConsentEvent,
  type EncounterConsentPurpose,
} from '@/lib/encounters/consentDecision';

// ─── Types ───────────────────────────────────────────────────────────────────

/** The purposes a meeting review asks each participant about. A subset of the EXP-21 law. */
export const MEETING_PURPOSES = ['join', 'retain_transcript', 'maia_attendance', 'share_artifact'] as const;
export type MeetingPurpose = (typeof MEETING_PURPOSES)[number] & EncounterConsentPurpose;

export type ContributionKind = 'decision' | 'commitment' | 'open_question';
export type ContributionStatus = 'proposed' | 'accepted' | 'declined' | 'quarantined';
export type Basis = 'derived' | 'independent';
export type AttributionStatus = 'claimed' | 'corrected' | 'confirmed';

export interface MeetingParticipant {
  id: string;
  memberId: string | null;
  displayName: string;
}

export interface MeetingTurn {
  id: string;
  index: number;
  /** The speaker label as it appeared in the imported record. Never treated as identity. */
  label: string | null;
  text: string | null;
  withdrawnAt: number | null;
}

export interface AttributionRecord {
  turnId: string;
  speakerId: string;
  status: AttributionStatus;
  byId: string;
  at: number;
}

export interface ContributionRevision {
  id: string;
  revision: number;
  text: string | null;
  basisNote: string | null;
  basis: Basis;
  dependsOn: string[];
  authoredBy: string;
  quarantinedAt: number | null;
  createdAt: number;
}

export interface Contribution {
  id: string;
  kind: ContributionKind;
  status: ContributionStatus;
  proposedBy: string;
  acceptedRevision: number | null;
  acceptedBy: string | null;
  acceptedAt: number | null;
  createdAt: number;
  /** Ascending by revision. */
  revisions: ContributionRevision[];
}

export interface MeetingNote {
  id: string;
  authorId: string;
  visibility: 'private' | 'shared';
  body: string;
  createdAt: number;
}

export interface ReviewGrant {
  id: string;
  recipientMemberId: string;
  recipientName: string;
  proposedBy: string;
  withdrawnAt: number | null;
  /** participantId → latest decision. */
  approvals: Record<string, 'approve' | 'decline'>;
}

export interface MeetingSnapshot {
  encounterId: string;
  title: string;
  agreementVersion: string;
  generation: number;
  participants: MeetingParticipant[];
  consentEvents: EncounterConsentEvent[];
  importerId: string | null;
  turns: MeetingTurn[];
  attributions: AttributionRecord[];
  contributions: Contribution[];
  notes: MeetingNote[];
  grants: ReviewGrant[];
  /** What the group means to do with this meeting (S2a). Set by a participant. */
  intention: MeetingIntention | null;
}

export interface MeetingIntention {
  text: string;
  setBy: string;
  setAt: number;
}

export type Viewer =
  | { kind: 'participant'; participantId: string }
  | { kind: 'grantee'; memberId: string };

export type Refusal =
  | 'not_a_participant'
  | 'not_joined'
  | 'already_imported'
  | 'empty_record'
  | 'record_too_large'
  | 'unknown_turn'
  | 'unknown_participant'
  | 'not_permitted'
  | 'unknown_contribution'
  | 'invalid_text'
  | 'invalid_basis'
  | 'depends_on_unshared_turn'
  | 'not_proposed'
  | 'not_revisable'
  | 'not_acceptable'
  | 'not_readable'
  | 'unknown_grant'
  | 'grant_exists'
  | 'invalid_purpose'
  | 'note_not_found';

export type Result<T = undefined> = { ok: true; value: T } | { ok: false; refusal: Refusal };
const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const no = (refusal: Refusal): { ok: false; refusal: Refusal } => ({ ok: false, refusal });

export const LIMITS = Object.freeze({
  recordChars: 200_000,
  turns: 2_000,
  contributionChars: 2_000,
  basisNoteChars: 1_000,
  noteChars: 10_000,
  intentionChars: 500,
});

// ─── Consent (the EXP-21 law, per person, per purpose) ───────────────────────

function decision(snap: MeetingSnapshot, participantId: string, purpose: MeetingPurpose) {
  return decideEncounterConsent(snap.consentEvents, {
    encounterId: snap.encounterId,
    participantId,
    purpose,
    agreementVersion: snap.agreementVersion,
    generation: snap.generation,
  });
}

export function allowed(snap: MeetingSnapshot, participantId: string, purpose: MeetingPurpose): boolean {
  return decision(snap, participantId, purpose).allowed;
}

/** The person's own answer, shown only to them. */
export type OwnAnswer = 'yes' | 'no' | 'withdrawn' | 'not_yet';
export function ownAnswer(snap: MeetingSnapshot, participantId: string, purpose: MeetingPurpose): OwnAnswer {
  const reason = decision(snap, participantId, purpose).reason;
  if (reason === 'granted') return 'yes';
  if (reason === 'refused') return 'no';
  if (reason === 'revoked') return 'withdrawn';
  return 'not_yet';
}

/**
 * Q2: what everyone may see about everyone's consent. Whether a person has answered, never
 * the answer. A revoke counts as answered.
 */
export function consentSummary(snap: MeetingSnapshot): Array<{ participantId: string; displayName: string; answered: MeetingPurpose[]; notYet: MeetingPurpose[] }> {
  return snap.participants.map((p) => {
    const answered: MeetingPurpose[] = [];
    const notYet: MeetingPurpose[] = [];
    for (const purpose of MEETING_PURPOSES) {
      (ownAnswer(snap, p.id, purpose) === 'not_yet' ? notYet : answered).push(purpose);
    }
    return { participantId: p.id, displayName: p.displayName, answered, notYet };
  });
}

function isParticipant(snap: MeetingSnapshot, id: string): boolean {
  return snap.participants.some((p) => p.id === id);
}

function joined(snap: MeetingSnapshot, participantId: string): boolean {
  return isParticipant(snap, participantId) && allowed(snap, participantId, 'join');
}

// ─── Attribution ─────────────────────────────────────────────────────────────

export function attributionHistory(snap: MeetingSnapshot, turnId: string): AttributionRecord[] {
  return snap.attributions.filter((a) => a.turnId === turnId);
}

export function currentSpeaker(snap: MeetingSnapshot, turnId: string): AttributionRecord | undefined {
  const all = attributionHistory(snap, turnId);
  return all[all.length - 1];
}

/** Everyone a turn has ever been attributed to: containment follows all of them (H1). */
export function everAttributed(snap: MeetingSnapshot, turnId: string): Set<string> {
  return new Set(attributionHistory(snap, turnId).map((a) => a.speakerId));
}

// ─── The record ──────────────────────────────────────────────────────────────

/**
 * A turn is in the SHARED record only when it is not withdrawn, a person has mapped its
 * speaker (attribution is never guessed), and everyone it has ever been attributed to has
 * granted retain_transcript. Anything else is visible only to the person who brought the
 * record in.
 */
export function turnShared(snap: MeetingSnapshot, turn: MeetingTurn): boolean {
  if (turn.withdrawnAt !== null) return false;
  const people = everAttributed(snap, turn.id);
  if (people.size === 0) return false;
  return [...people].every((p) => allowed(snap, p, 'retain_transcript'));
}

export function sharedTurnIds(snap: MeetingSnapshot): Set<string> {
  return new Set(snap.turns.filter((t) => turnShared(snap, t)).map((t) => t.id));
}

/** A revision is readable only when it is not quarantined and every turn it rests on is shared. */
export function revisionReadable(snap: MeetingSnapshot, rev: ContributionRevision, shared = sharedTurnIds(snap)): boolean {
  if (rev.quarantinedAt !== null || rev.text === null) return false;
  return rev.dependsOn.every((id) => shared.has(id));
}

export function latestRevision(c: Contribution): ContributionRevision | undefined {
  return c.revisions[c.revisions.length - 1];
}

// ─── Views ───────────────────────────────────────────────────────────────────

export interface TurnView {
  id: string;
  index: number;
  state: 'shared' | 'only_you' | 'withdrawn';
  label: string | null;
  text: string | null;
  speaker: { participantId: string; displayName: string; status: AttributionStatus } | null;
  history: Array<{ speakerName: string; status: AttributionStatus; byName: string; at: number }>;
}

export interface ContributionView {
  id: string;
  kind: ContributionKind;
  status: ContributionStatus;
  /** Null when the item is quarantined: its words are never shown again. */
  text: string | null;
  basis: Basis | null;
  basisNote: string | null;
  dependsOn: number[];
  revision: number | null;
  proposedByName: string;
  authoredByName: string | null;
  acceptedByName: string | null;
  acceptedAt: number | null;
}

export interface MeetingView {
  encounterId: string;
  title: string;
  viewer: { kind: 'participant'; participantId: string; displayName: string; joined: boolean; isImporter: boolean } | { kind: 'grantee' };
  participants: Array<{ id: string; displayName: string }>;
  consent: ReturnType<typeof consentSummary>;
  myConsent: Record<MeetingPurpose, OwnAnswer> | null;
  hasRecord: boolean;
  turns: TurnView[];
  /** Lines that exist but wait for their speakers' choices. A count only: no text, no names. */
  waitingCount: number;
  contributions: ContributionView[];
  notes: Array<{ id: string; authorName: string; mine: boolean; visibility: 'private' | 'shared'; body: string; createdAt: number }>;
  grants: Array<{ id: string; recipientName: string; proposedByName: string; active: boolean; myApproval: 'approve' | 'decline' | null; approvedCount: number; participantCount: number }>;
  maia: { eligible: boolean; reason: MaiaIneligibility | null };
  intention: { text: string; setByName: string; setAt: number } | null;
  /** The previous meeting of the same Co-Lab, as this person may see it. Filled by the store. */
  sinceLastMet: SinceLastMet | null;
}

/**
 * "Since we last met" (S2a): what the group accepted, and the questions it left open, in its
 * previous meeting. Built from that meeting's own view for this person, so it shows nothing
 * they could not see there: nothing private, nothing withdrawn or quarantined.
 */
export interface SinceLastMet {
  encounterId: string;
  title: string;
  items: Array<{ id: string; kind: ContributionKind; text: string; acceptedByName: string | null }>;
}

function nameOf(snap: MeetingSnapshot, id: string | null): string {
  if (!id) return '';
  return snap.participants.find((p) => p.id === id)?.displayName ?? 'A former participant';
}

export function grantActive(snap: MeetingSnapshot, grant: ReviewGrant): boolean {
  if (grant.withdrawnAt !== null) return false;
  return snap.participants.length > 0 && snap.participants.every((p) => grant.approvals[p.id] === 'approve');
}

/** Who may open the meeting at all. Team membership alone never opens it. */
export function resolveViewer(snap: MeetingSnapshot, memberId: string): Viewer | null {
  const me = snap.participants.find((p) => p.memberId === memberId);
  if (me) return { kind: 'participant', participantId: me.id };
  if (snap.grants.some((g) => g.recipientMemberId === memberId && grantActive(snap, g))) return { kind: 'grantee', memberId };
  return null;
}

function contributionView(snap: MeetingSnapshot, c: Contribution, shared: Set<string>): ContributionView | null {
  const indexOf = (id: string) => snap.turns.find((t) => t.id === id)?.index ?? -1;
  const base = {
    id: c.id,
    kind: c.kind,
    status: c.status,
    proposedByName: nameOf(snap, c.proposedBy),
  };
  if (c.status === 'quarantined') {
    return { ...base, text: null, basis: null, basisNote: null, dependsOn: [], revision: null, authoredByName: null, acceptedByName: null, acceptedAt: null };
  }
  // The revision shown is the accepted one for an accepted item, otherwise the latest.
  const rev = c.status === 'accepted'
    ? c.revisions.find((r) => r.revision === c.acceptedRevision)
    : latestRevision(c);
  if (!rev || !revisionReadable(snap, rev, shared)) return null;
  return {
    ...base,
    text: rev.text,
    basis: rev.basis,
    basisNote: rev.basisNote,
    dependsOn: rev.dependsOn.map(indexOf),
    revision: rev.revision,
    authoredByName: nameOf(snap, rev.authoredBy),
    acceptedByName: c.status === 'accepted' ? nameOf(snap, c.acceptedBy) : null,
    acceptedAt: c.status === 'accepted' ? c.acceptedAt : null,
  };
}

export function meetingView(snap: MeetingSnapshot, viewer: Viewer): MeetingView {
  const shared = sharedTurnIds(snap);
  const isP = viewer.kind === 'participant';
  const meId = isP ? viewer.participantId : null;
  const meJoined = meId ? joined(snap, meId) : false;
  // A participant who has not joined sees only their own choices. A grantee sees the shared record.
  const canSeeRecord = isP ? meJoined : true;
  const isImporter = meId !== null && snap.importerId === meId;

  const turns: TurnView[] = [];
  let waitingCount = 0;
  if (canSeeRecord) {
    for (const t of [...snap.turns].sort((a, b) => a.index - b.index)) {
      const sp = currentSpeaker(snap, t.id);
      const speaker = sp ? { participantId: sp.speakerId, displayName: nameOf(snap, sp.speakerId), status: sp.status } : null;
      const hist = attributionHistory(snap, t.id).map((a) => ({ speakerName: nameOf(snap, a.speakerId), status: a.status, byName: nameOf(snap, a.byId), at: a.at }));
      if (t.withdrawnAt !== null) {
        turns.push({ id: t.id, index: t.index, state: 'withdrawn', label: null, text: null, speaker: null, history: [] });
      } else if (shared.has(t.id)) {
        turns.push({ id: t.id, index: t.index, state: 'shared', label: t.label, text: t.text, speaker, history: hist });
      } else if (isImporter) {
        turns.push({ id: t.id, index: t.index, state: 'only_you', label: t.label, text: t.text, speaker, history: hist });
      } else {
        waitingCount += 1;
      }
    }
  }

  const contributions = canSeeRecord
    ? snap.contributions
      .filter((c) => viewer.kind === 'participant' || c.status === 'accepted')
      .map((c) => contributionView(snap, c, shared))
      .filter((v): v is ContributionView => v !== null)
    : [];

  const notes = canSeeRecord
    ? snap.notes
      .filter((n) => n.visibility === 'shared' || (meId !== null && n.authorId === meId))
      .map((n) => ({ id: n.id, authorName: nameOf(snap, n.authorId), mine: n.authorId === meId, visibility: n.visibility, body: n.body, createdAt: n.createdAt }))
    : [];

  const grants = isP && meJoined
    ? snap.grants.filter((g) => g.withdrawnAt === null).map((g) => ({
      id: g.id,
      recipientName: g.recipientName,
      proposedByName: nameOf(snap, g.proposedBy),
      active: grantActive(snap, g),
      myApproval: g.approvals[meId!] ?? null,
      approvedCount: snap.participants.filter((p) => g.approvals[p.id] === 'approve').length,
      participantCount: snap.participants.length,
    }))
    : [];

  const myConsent = meId
    ? Object.fromEntries(MEETING_PURPOSES.map((p) => [p, ownAnswer(snap, meId, p)])) as Record<MeetingPurpose, OwnAnswer>
    : null;

  const maia = maiaEligibility(snap, { stopped: false });

  const intention = canSeeRecord && snap.intention
    ? { text: snap.intention.text, setByName: nameOf(snap, snap.intention.setBy), setAt: snap.intention.setAt }
    : null;

  return {
    encounterId: snap.encounterId,
    title: snap.title,
    viewer: isP
      ? { kind: 'participant', participantId: meId!, displayName: nameOf(snap, meId), joined: meJoined, isImporter }
      : { kind: 'grantee' },
    participants: snap.participants.map((p) => ({ id: p.id, displayName: p.displayName })),
    consent: consentSummary(snap),
    myConsent,
    hasRecord: snap.turns.length > 0,
    turns,
    waitingCount,
    contributions,
    notes,
    grants,
    maia: { eligible: maia.eligible, reason: maia.reason },
    intention,
    sinceLastMet: null,
  };
}

/**
 * Carry-forward from the previous meeting, for one person. They see it only if they may open
 * that meeting; what they see is exactly what that meeting shows them, narrowed to accepted
 * items and open questions. Returns null when there is nothing for them.
 */
export function sinceWeLastMet(prev: MeetingSnapshot, memberId: string): SinceLastMet | null {
  const viewer = resolveViewer(prev, memberId);
  if (!viewer) return null;
  const view = meetingView(prev, viewer);
  const items = view.contributions
    .filter((c) => c.text !== null && (c.status === 'accepted' || (c.kind === 'open_question' && c.status === 'proposed')))
    .map((c) => ({ id: c.id, kind: c.kind, text: c.text as string, acceptedByName: c.acceptedByName }));
  if (items.length === 0) return null;
  return { encounterId: prev.encounterId, title: prev.title, items };
}

// ─── MAIA eligibility (Q1). Nothing calls MAIA in 1b. ────────────────────────

export type MaiaIneligibility = 'no_record' | 'unmapped_speaker' | 'speaker_without_maia_attendance' | 'stopped';

export interface MaiaEligibility {
  eligible: boolean;
  reason: MaiaIneligibility | null;
  /** Only when eligible: the turns and readable contributions MAIA may see. */
  turnIds: string[];
  contributionIds: string[];
}

/**
 * Q1: MAIA reads nothing until every participant whose words are in the record has granted
 * maia_attendance; one refusal or revocation withholds the WHOLE record, not only that
 * person's words. A line whose speaker nobody has mapped makes the record ineligible too:
 * an unknown speaker cannot have consented. Private notes are never part of her context.
 */
export function maiaEligibility(snap: MeetingSnapshot, opts: { stopped: boolean }): MaiaEligibility {
  const none = (reason: MaiaIneligibility): MaiaEligibility => ({ eligible: false, reason, turnIds: [], contributionIds: [] });
  if (opts.stopped) return none('stopped');
  const live = snap.turns.filter((t) => t.withdrawnAt === null);
  if (live.length === 0) return none('no_record');
  const speakers = new Set<string>();
  for (const t of live) {
    const people = everAttributed(snap, t.id);
    if (people.size === 0) return none('unmapped_speaker');
    people.forEach((p) => speakers.add(p));
  }
  if (![...speakers].every((p) => allowed(snap, p, 'maia_attendance') && allowed(snap, p, 'join'))) {
    return none('speaker_without_maia_attendance');
  }
  const shared = sharedTurnIds(snap);
  const contributionIds = snap.contributions
    .filter((c) => c.status !== 'quarantined' && c.status !== 'declined')
    .filter((c) => { const r = latestRevision(c); return r ? revisionReadable(snap, r, shared) : false; })
    .map((c) => c.id);
  return { eligible: true, reason: null, turnIds: live.filter((t) => shared.has(t.id)).map((t) => t.id), contributionIds };
}

/**
 * Gate check 4, as a rule: an accepted item may be carried to Co-Lab only while the person who
 * accepted it holds share_artifact and its accepted revision is still readable. 1b has no
 * route that carries anything; Stage 3 or later binds through this.
 */
export function carryEligible(snap: MeetingSnapshot, contributionId: string): boolean {
  const c = snap.contributions.find((x) => x.id === contributionId);
  if (!c || c.status !== 'accepted' || !c.acceptedBy) return false;
  const rev = c.revisions.find((r) => r.revision === c.acceptedRevision);
  return !!rev && revisionReadable(snap, rev) && allowed(snap, c.acceptedBy, 'share_artifact');
}

// ─── Importing a record ──────────────────────────────────────────────────────

export interface ParsedTurn { index: number; label: string | null; text: string }

/**
 * "Name: words" lines become turns labelled "Name". A line without a label continues the
 * previous turn. Labels are text, never identity: a person maps them to participants.
 * Every line is untrusted input and is stored, never interpreted.
 */
export function parseRecord(raw: string): Result<ParsedTurn[]> {
  if (typeof raw !== 'string' || raw.trim().length === 0) return no('empty_record');
  if (raw.length > LIMITS.recordChars) return no('record_too_large');
  const turns: ParsedTurn[] = [];
  for (const line of raw.replace(/\r\n?/g, '\n').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const m = /^([^:\n]{1,60}):\s*(.*)$/.exec(trimmed);
    if (m && m[2].length > 0 && !/^https?$/i.test(m[1].trim())) {
      turns.push({ index: turns.length, label: m[1].trim(), text: m[2].trim() });
    } else if (turns.length > 0) {
      turns[turns.length - 1].text += `\n${trimmed}`;
    } else {
      turns.push({ index: 0, label: null, text: trimmed });
    }
  }
  if (turns.length === 0) return no('empty_record');
  if (turns.length > LIMITS.turns) return no('record_too_large');
  return ok(turns);
}

export function canImport(snap: MeetingSnapshot, participantId: string): Result<undefined> {
  if (!isParticipant(snap, participantId)) return no('not_a_participant');
  if (!joined(snap, participantId)) return no('not_joined');
  if (snap.turns.length > 0 || snap.importerId !== null) return no('already_imported');
  return ok(undefined);
}

// ─── Attribution changes ─────────────────────────────────────────────────────

/**
 * Any joined participant may say who spoke a line; every change is kept and shown. The first
 * mapping is a claim, a later one a correction. Only the person named may confirm.
 */
export function attributionChange(
  snap: MeetingSnapshot,
  actorId: string,
  turnIds: string[],
  speakerId: string,
): Result<Array<{ turnId: string; status: AttributionStatus }>> {
  if (!joined(snap, actorId)) return no('not_joined');
  if (!isParticipant(snap, speakerId)) return no('unknown_participant');
  if (turnIds.length === 0) return no('unknown_turn');
  const out: Array<{ turnId: string; status: AttributionStatus }> = [];
  for (const turnId of turnIds) {
    const turn = snap.turns.find((t) => t.id === turnId);
    if (!turn || turn.withdrawnAt !== null) return no('unknown_turn');
    // A line nobody else can see yet is mapped by the person who brought it in, or by
    // someone it is already attributed to.
    const visibleToActor = turnShared(snap, turn) || snap.importerId === actorId || everAttributed(snap, turnId).has(actorId);
    if (!visibleToActor) return no('not_permitted');
    const cur = currentSpeaker(snap, turnId);
    if (cur && cur.speakerId === speakerId) continue;
    out.push({ turnId, status: cur ? 'corrected' : 'claimed' });
  }
  return ok(out);
}

export function canConfirm(snap: MeetingSnapshot, actorId: string, turnId: string): Result<undefined> {
  if (!joined(snap, actorId)) return no('not_joined');
  const cur = currentSpeaker(snap, turnId);
  if (!cur) return no('unknown_turn');
  if (cur.speakerId !== actorId) return no('not_permitted');
  if (cur.status === 'confirmed') return no('not_permitted');
  return ok(undefined);
}

// ─── Contributions ───────────────────────────────────────────────────────────

export interface RevisionInput {
  text: string;
  basis: Basis;
  dependsOn: string[];
  basisNote?: string | null;
}

/**
 * Q3.1 basis rules. A derived revision cites the shared turns it rests on; it may not cite a
 * withdrawn turn or one others cannot see. An independent revision cites no turn and states
 * its basis in the author's words. Nothing is ever relabelled after the fact.
 */
export function validateRevision(snap: MeetingSnapshot, input: RevisionInput): Result<RevisionInput> {
  const text = typeof input.text === 'string' ? input.text.trim() : '';
  if (!text || text.length > LIMITS.contributionChars) return no('invalid_text');
  const deps = Array.isArray(input.dependsOn) ? [...new Set(input.dependsOn)] : [];
  const note = typeof input.basisNote === 'string' ? input.basisNote.trim() : '';
  if (input.basis === 'derived') {
    if (deps.length === 0) return no('invalid_basis');
    const shared = sharedTurnIds(snap);
    if (!deps.every((d) => shared.has(d))) return no('depends_on_unshared_turn');
    return ok({ text, basis: 'derived', dependsOn: deps, basisNote: note || null });
  }
  if (input.basis === 'independent') {
    if (deps.length > 0) return no('invalid_basis');
    if (!note || note.length > LIMITS.basisNoteChars) return no('invalid_basis');
    return ok({ text, basis: 'independent', dependsOn: [], basisNote: note });
  }
  return no('invalid_basis');
}

export function canPropose(snap: MeetingSnapshot, actorId: string, kind: ContributionKind, input: RevisionInput): Result<RevisionInput> {
  if (!joined(snap, actorId)) return no('not_joined');
  if (!['decision', 'commitment', 'open_question'].includes(kind)) return no('invalid_text');
  return validateRevision(snap, input);
}

/**
 * A new revision, in the author's own words. For a quarantined item this is the ONLY way back
 * (Q3.1): it returns as a fresh proposal that someone must accept again.
 */
export function canRevise(snap: MeetingSnapshot, actorId: string, contributionId: string, input: RevisionInput): Result<RevisionInput> {
  if (!joined(snap, actorId)) return no('not_joined');
  const c = snap.contributions.find((x) => x.id === contributionId);
  if (!c) return no('unknown_contribution');
  if (c.status !== 'proposed' && c.status !== 'quarantined') return no('not_revisable');
  return validateRevision(snap, input);
}

/** A decision exists only when a named participant accepts it. MAIA never accepts anything. */
export function canAccept(snap: MeetingSnapshot, actorId: string, contributionId: string): Result<{ revision: number }> {
  if (!joined(snap, actorId)) return no('not_joined');
  const c = snap.contributions.find((x) => x.id === contributionId);
  if (!c) return no('unknown_contribution');
  if (c.kind === 'open_question') return no('not_acceptable');
  if (c.status !== 'proposed') return no('not_proposed');
  const rev = latestRevision(c);
  if (!rev || !revisionReadable(snap, rev)) return no('not_readable');
  return ok({ revision: rev.revision });
}

export function canDecline(snap: MeetingSnapshot, actorId: string, contributionId: string): Result<undefined> {
  if (!joined(snap, actorId)) return no('not_joined');
  const c = snap.contributions.find((x) => x.id === contributionId);
  if (!c) return no('unknown_contribution');
  if (c.status !== 'proposed') return no('not_proposed');
  return ok(undefined);
}

// ─── Withdrawal (Q3 + Q3.1) ──────────────────────────────────────────────────

export interface WithdrawalPlan {
  /** The speaker's own turns: purged and marked "withdrawn by the speaker". */
  turnIds: string[];
  /** Every revision resting on a withdrawn turn, whether or not its words quote it. */
  revisionIds: string[];
  /** Items whose current revision is quarantined: unreadable by anyone until re-authored. */
  contributionIds: string[];
}

/**
 * What revoking retain_transcript does. The speaker's turns are the ones currently attributed
 * to them. Quarantine follows RECORDED LINEAGE, not wording: a paraphrase that shares no word
 * with the withdrawn turn is quarantined exactly like a quotation, because it cites the turn.
 * Already-withdrawn turns are included so the plan is idempotent and complete.
 */
export function withdrawalPlan(snap: MeetingSnapshot, speakerId: string): WithdrawalPlan {
  const ownTurns = snap.turns
    .filter((t) => t.withdrawnAt === null && currentSpeaker(snap, t.id)?.speakerId === speakerId)
    .map((t) => t.id);
  const gone = new Set([...ownTurns, ...snap.turns.filter((t) => t.withdrawnAt !== null).map((t) => t.id)]);
  const revisionIds: string[] = [];
  const contributionIds: string[] = [];
  for (const c of snap.contributions) {
    const hit = c.revisions.filter((r) => r.quarantinedAt === null && r.dependsOn.some((d) => gone.has(d)));
    hit.forEach((r) => revisionIds.push(r.id));
    const latest = latestRevision(c);
    const latestGone = latest && (latest.quarantinedAt !== null || hit.some((r) => r.id === latest.id));
    // An accepted item is judged by its ACCEPTED revision: that is the one everyone relies on.
    const accepted = c.status === 'accepted' ? c.revisions.find((r) => r.revision === c.acceptedRevision) : undefined;
    const acceptedGone = accepted && (accepted.quarantinedAt !== null || hit.some((r) => r.id === accepted.id));
    if (c.status !== 'quarantined' && (c.status === 'accepted' ? acceptedGone : latestGone)) contributionIds.push(c.id);
  }
  return { turnIds: ownTurns, revisionIds, contributionIds };
}

// ─── Notes ───────────────────────────────────────────────────────────────────

export function canWriteNote(snap: MeetingSnapshot, actorId: string, body: string): Result<string> {
  if (!joined(snap, actorId)) return no('not_joined');
  const b = typeof body === 'string' ? body.trim() : '';
  if (!b || b.length > LIMITS.noteChars) return no('invalid_text');
  return ok(b);
}

/** Private → shared is the author's choice, one way, as their own named note. */
export function canShareNote(snap: MeetingSnapshot, actorId: string, noteId: string): Result<undefined> {
  if (!joined(snap, actorId)) return no('not_joined');
  const n = snap.notes.find((x) => x.id === noteId);
  if (!n || n.authorId !== actorId) return no('note_not_found');
  if (n.visibility !== 'private') return no('not_permitted');
  return ok(undefined);
}

/** A note belongs to its author alone: only they may remove it, private or shared. */
export function canDeleteNote(snap: MeetingSnapshot, actorId: string, noteId: string): Result<undefined> {
  const n = snap.notes.find((x) => x.id === noteId);
  if (!n || n.authorId !== actorId) return no('note_not_found');
  return ok(undefined);
}

// ─── Intention ───────────────────────────────────────────────────────────────

/** Any participant who has joined may set or change the intention; an empty text clears it. */
export function canSetIntention(snap: MeetingSnapshot, actorId: string, text: string): Result<string | null> {
  if (!joined(snap, actorId)) return no('not_joined');
  const t = typeof text === 'string' ? text.trim() : '';
  if (t.length > LIMITS.intentionChars) return no('invalid_text');
  return ok(t === '' ? null : t);
}

// ─── Account erasure (B3a) ───────────────────────────────────────────────────

export interface AccountErasurePlan {
  /** Purposes the person currently holds a yes for: each is revoked in their own name. */
  revoke: MeetingPurpose[];
  /** The same withdrawal a retain_transcript revoke performs (Q3 + Q3.1). */
  withdrawal: WithdrawalPlan;
  /** Items they accepted that still stand: they return to proposals, for someone else to accept. */
  releaseAcceptance: string[];
  /** Open review grants they proposed. */
  withdrawGrants: string[];
  /** Every note they wrote, private or shared. */
  deleteNotes: string[];
  clearIntention: boolean;
}

/**
 * What erasing a member's account does to one meeting they took part in. Their words leave
 * the record exactly as a withdrawal would remove them, and nothing they alone stood behind
 * (an acceptance, a grant, a note, the intention) is left standing in their name.
 */
export function accountErasurePlan(snap: MeetingSnapshot, participantId: string): AccountErasurePlan {
  const revoke = MEETING_PURPOSES.filter((p) => ownAnswer(snap, participantId, p) === 'yes');
  const withdrawal = withdrawalPlan(snap, participantId);
  const goneItems = new Set(withdrawal.contributionIds);
  const releaseAcceptance = snap.contributions
    .filter((c) => c.status === 'accepted' && c.acceptedBy === participantId && !goneItems.has(c.id))
    .map((c) => c.id);
  const withdrawGrants = snap.grants.filter((g) => g.withdrawnAt === null && g.proposedBy === participantId).map((g) => g.id);
  const deleteNotes = snap.notes.filter((n) => n.authorId === participantId).map((n) => n.id);
  return { revoke, withdrawal, releaseAcceptance, withdrawGrants, deleteNotes, clearIntention: snap.intention?.setBy === participantId };
}

// ─── Consent changes ─────────────────────────────────────────────────────────

export function canAnswer(snap: MeetingSnapshot, actorId: string, purpose: string, action: string): Result<{ purpose: MeetingPurpose; action: 'grant' | 'refuse' | 'revoke' }> {
  if (!isParticipant(snap, actorId)) return no('not_a_participant');
  if (!(MEETING_PURPOSES as readonly string[]).includes(purpose)) return no('invalid_purpose');
  if (action !== 'grant' && action !== 'refuse' && action !== 'revoke') return no('invalid_purpose');
  const p = purpose as MeetingPurpose;
  const now = ownAnswer(snap, actorId, p);
  // Revocation is terminal for this generation (EXP-21). Revoking needs a standing yes.
  if (now === 'withdrawn') return no('not_permitted');
  if (action === 'revoke' && now !== 'yes') return no('not_permitted');
  if (action === 'grant' && now === 'yes') return no('not_permitted');
  // Everything else in the meeting needs join first.
  if (p !== 'join' && !joined(snap, actorId)) return no('not_joined');
  return ok({ purpose: p, action });
}

// ─── Review grants ───────────────────────────────────────────────────────────

export function canProposeGrant(snap: MeetingSnapshot, actorId: string, recipientMemberId: string): Result<undefined> {
  if (!joined(snap, actorId)) return no('not_joined');
  if (snap.participants.some((p) => p.memberId === recipientMemberId)) return no('not_permitted');
  if (snap.grants.some((g) => g.withdrawnAt === null && g.recipientMemberId === recipientMemberId)) return no('grant_exists');
  return ok(undefined);
}

export function canDecideGrant(snap: MeetingSnapshot, actorId: string, grantId: string): Result<undefined> {
  if (!joined(snap, actorId)) return no('not_joined');
  const g = snap.grants.find((x) => x.id === grantId);
  if (!g || g.withdrawnAt !== null) return no('unknown_grant');
  return ok(undefined);
}
