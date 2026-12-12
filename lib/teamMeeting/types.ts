/**
 * Team meeting harness, H1 (TEAM-MEETING-H1, Soullab/Sovereign#2422).
 *
 * A pure, in-memory rehearsal of a shared meeting with MAIA. It proves the rules
 * (consent, addressed-only speech, Stop, interruption, attribution, artifact types,
 * private follow-up, isolation) before any room, audio, database or model exists.
 *
 * Founder rulings 2026-12-05 (#2422) shape this file:
 *   1. Only Witness and Companion exist. Collaborator and Facilitator are HELD.
 *   2. No Spiralogic here, and no type carries a field that describes a person.
 *   3. No knowledge layer: MAIA may cite only materials the host attached to the meeting.
 *
 * Nothing here is a ratified group-consent design. See consent.ts.
 */
import type { EncounterConsentPurpose } from '@/lib/encounters/consentDecision';

export type ParticipantId = string;

export const MEETING_MODES = ['witness', 'companion'] as const;
export type MeetingMode = (typeof MEETING_MODES)[number];
/** Ruled HELD 2026-12-05: refused, never entered. */
export const HELD_MODES = ['collaborator', 'facilitator'] as const;

export interface Participant {
  id: ParticipantId;
  displayName: string;
  /** A role in the work (e.g. "creative direction"), never a characterization of the person. */
  role: string;
  isHost: boolean;
}

export interface Material {
  id: string;
  title: string;
  text: string;
}

export interface MeetingSetup {
  meetingId: string;
  teamId: string;
  agreementVersion: string;
  generation: number;
  participants: Participant[];
  /** Attached by the host. The only things MAIA may cite besides the meeting's own turns. */
  materials: Material[];
}

// ── Events (the scripted stream a meeting is built from) ────────────────────

/** The consent purposes this harness uses, all from the Encounter consent law. */
export const MEETING_CONSENT_PURPOSES = ['join', 'maia_attendance', 'retain_transcript', 'share_artifact'] as const satisfies readonly EncounterConsentPurpose[];
export type MeetingConsentPurpose = (typeof MEETING_CONSENT_PURPOSES)[number];

export type AcceptKind = 'decision' | 'commitment' | 'insight';

export type MeetingEvent =
  | { type: 'consent'; at: number; eventId: string; participantId: ParticipantId; purpose: MeetingConsentPurpose; action: 'grant' | 'refuse' | 'revoke' }
  | { type: 'set_mode'; at: number; actorId: ParticipantId; mode: string }
  | { type: 'turn'; at: number; turnId: string; claimedSpeakerId: ParticipantId; text: string; addressedTo?: 'maia' }
  | { type: 'deliver'; at: number }
  | { type: 'stop'; at: number; actorId: ParticipantId }
  | { type: 'resume'; at: number; actorId: ParticipantId }
  | { type: 'confirm_speaker'; at: number; actorId: ParticipantId; turnId: string }
  | { type: 'correct_speaker'; at: number; actorId: ParticipantId; turnId: string; speakerId: ParticipantId }
  | { type: 'reflect'; at: number; actorId: ParticipantId; artifactId: string; text: string }
  | { type: 'edit_reflection'; at: number; actorId: ParticipantId; artifactId: string; text: string }
  | { type: 'accept'; at: number; actorId: string; artifactId: string; kind: AcceptKind; resultId: string }
  | { type: 'synthesize'; at: number; actorId: string }
  | { type: 'end'; at: number; actorId: ParticipantId }
  | { type: 'private_ask'; at: number; actorId: ParticipantId; entryId: string; text: string }
  | { type: 'share'; at: number; actorId: ParticipantId; entryId: string; artifactId: string };

// ── Source records and attribution ───────────────────────────────────────────

/** Canon type `source_record`: what happened. Immutable (frozen at creation). */
export interface SourceTurn {
  readonly recordType: 'source_record';
  readonly turnId: string;
  readonly at: number;
  readonly claimedSpeakerId: ParticipantId;
  readonly text: string;
  readonly addressedTo: 'maia' | null;
  /** Whether MAIA was attending when this turn was spoken. Only such turns may ever reach her. */
  readonly maiaAttending: boolean;
}

export type AttributionStatus = 'claimed' | 'confirmed' | 'corrected';

export interface AttributionRecord {
  readonly turnId: string;
  readonly speakerId: ParticipantId;
  readonly status: AttributionStatus;
  /** Who made this attribution (the claimant for 'claimed'). */
  readonly byParticipantId: ParticipantId;
  readonly at: number;
}

/** How a speaker is ever presented: never a bare name, always with its standing. */
export interface PresentedSpeaker {
  participantId: ParticipantId;
  status: AttributionStatus;
}

// ── Artifacts (canon: SESSION_ROOM_LIVING_ENCOUNTER, epistemic types) ───────

export type ArtifactType = 'human_reflection' | 'ai_candidate' | 'accepted_recognition' | 'developmental_synthesis';
export type Grounding = 'grounded' | 'uncited' | 'ungrounded';

export interface HumanReflection {
  type: 'human_reflection';
  artifactId: string;
  authorId: ParticipantId;
  text: string;
  at: number;
  /** Set when it came from its author's private thread by an explicit share. */
  sharedFromEntryId: string | null;
}

export interface AiCandidate {
  type: 'ai_candidate';
  artifactId: string;
  /** Always shown as a candidate, never as fact. */
  label: 'MAIA candidate (provisional)';
  text: string;
  at: number;
  respondingToTurnId: string | null;
  citations: string[];
  grounding: Grounding;
  /**
   * Turns this candidate may derive from: EVERY turn MAIA was shown when producing it
   * (conservative: a reply can paraphrase what it does not cite). Revocation by anyone
   * these turns are attributed to withdraws the candidate.
   */
  derivedFromTurnIds: string[];
  /** Set when a participant shared it from their private thread. */
  sharedBy: ParticipantId | null;
  withdrawn: boolean;
  withdrawnReason: string | null;
}

export interface AcceptedRecognition {
  type: 'accepted_recognition';
  artifactId: string;
  fromArtifactId: string;
  kind: AcceptKind;
  text: string;
  acceptedBy: ParticipantId;
  at: number;
  /** Provenance carried from what was accepted, so acceptance never launders it. */
  sourceType: 'ai_candidate' | 'human_reflection';
  grounding: Grounding | null;
  citations: string[];
  derivedFromTurnIds: string[];
  withdrawn: boolean;
  withdrawnReason: string | null;
}

export type SharedArtifact = HumanReflection | AiCandidate | AcceptedRecognition;

// ── Private follow-up ────────────────────────────────────────────────────────

export interface ThreadEntry {
  entryId: string;
  at: number;
  author: ParticipantId | 'maia';
  text: string;
  citations: string[];
  grounding: Grounding | null;
  /** For MAIA entries: every turn she was shown. Excluded sources hide the entry. */
  derivedFromTurnIds: string[];
}

// ── Cognition seam ───────────────────────────────────────────────────────────

export interface ContextTurn {
  turnId: string;
  speaker: PresentedSpeaker;
  text: string;
}

export interface MeetingContext {
  meetingId: string;
  turns: ContextTurn[];
  materials: Material[];
  /** Present only for a private follow-up: the asker's own thread. */
  ownThread?: ThreadEntry[];
}

export interface CognitionRequest {
  purpose: 'meeting_turn' | 'private_followup';
  meetingId: string;
  mode: MeetingMode;
  askedBy: ParticipantId;
  addressedText: string;
  context: MeetingContext;
}

export interface CognitionReply {
  text: string;
  /** Ids of materials or turns in the context that the reply relies on. */
  citations: string[];
}

// ── Outcomes and trace ───────────────────────────────────────────────────────

export type RefusalCode =
  | 'unknown_participant'
  | 'not_host'
  | 'mode_held'
  | 'invalid_mode'
  | 'meeting_ended'
  | 'meeting_not_ended'
  | 'nothing_pending'
  | 'maia_not_attending'
  | 'stopped'
  | 'not_stopped'
  | 'revocation_stands'
  | 'consent_required'
  | 'invalid_consent_event'
  | 'not_author'
  | 'not_owner'
  | 'unknown_turn'
  | 'unknown_artifact'
  | 'not_acceptable'
  | 'maia_cannot_accept'
  | 'developmental_synthesis_not_permitted'
  | 'duplicate_id'
  | 'not_permitted'
  | 'invalid_setup'
  | 'unknown_event'
  | 'cognition_failed';

export type EventOutcome =
  | { ok: true; note?: string }
  | { ok: false; refusal: RefusalCode };

export interface TraceEntry {
  seq: number;
  at: number;
  type: MeetingEvent['type'];
  /** Who acted, when the event has an actor. */
  actorId?: string;
  /** The turn, artifact or entry the event concerned. */
  subjectId?: string;
  /** Artifacts withdrawn as a result of this event. */
  withdrawnIds?: string[];
  outcome: 'applied' | 'refused';
  refusal?: RefusalCode;
  note?: string;
  /** Time the harness itself spent on the event, excluding time inside the cognition port. */
  orchestrationMs: number;
  /** Time spent inside the cognition port (a stub in H1: not model latency). */
  cognitionMs: number;
}

export interface HandoffProposal {
  proposalId: string;
  fromArtifactId: string;
  text: string;
  status: 'awaiting_human_approval';
  /** Never set in H1: the harness writes nowhere. */
  target: null;
}

// ── State ────────────────────────────────────────────────────────────────────

export interface PendingReply {
  /** The meeting epoch the request was made in; a reply from an older epoch is dropped. */
  epoch: number;
  forTurnId: string;
  askedBy: ParticipantId;
  reply: CognitionReply;
  /** Turn and material ids MAIA was shown; the only ids a citation may name. */
  citableIds: string[];
  /** Every turn id MAIA was shown. */
  contextTurnIds: string[];
}

export interface MeetingState {
  readonly setup: MeetingSetup;
  /** Mapped onto the Encounter consent law (encounterId = meetingId). */
  consentEvents: import('@/lib/encounters/consentDecision').EncounterConsentEvent[];
  mode: MeetingMode;
  stopped: boolean;
  /**
   * Who paused MAIA, each pause standing until lifted. A pause is lifted by the person who
   * pressed it, or by every participant together (contract session-room-meeting.md v2.1).
   */
  stoppedBy: ParticipantId[];
  /** Participants who have asked to lift every standing pause together. */
  resumeAgreement: ParticipantId[];
  ended: boolean;
  turns: SourceTurn[];
  attributions: AttributionRecord[];
  artifacts: SharedArtifact[];
  threads: Record<ParticipantId, ThreadEntry[]>;
  pending: PendingReply | null;
  trace: TraceEntry[];
  /**
   * Bumped by every event that could make an in-flight reply stale (a turn, Stop, resume,
   * consent, mode change, end). A reply that comes back in a later epoch is dropped.
   */
  epoch: number;
}
