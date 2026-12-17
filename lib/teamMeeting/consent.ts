/**
 * Meeting-level consent over the Encounter consent law (lib/encounters/consentDecision,
 * imported only, never changed).
 *
 * ⚠ PLACEHOLDER, NOT A RATIFIED GROUP-CONSENT DESIGN. H1 uses the strictest rule so the
 * rehearsal cannot be looser than any design that follows: MAIA attends only while EVERY
 * participant has granted `join` and `maia_attendance`, and one refusal or revocation
 * removes her. The real group-consent shape is RULING_REQUIRED with the Session Room lane
 * (EXP-21, #1895) and must not be inferred from this file.
 */
import { decideEncounterConsent, type EncounterConsentEvent } from '@/lib/encounters/consentDecision';

import type { MeetingConsentPurpose, MeetingEvent, MeetingState, ParticipantId } from './types';

/** Marker carried into every view, so no caller can read this rule as a ratified design. */
export const CONSENT_RULE = 'PLACEHOLDER_STRICT_UNANIMOUS' as const;

export function toConsentEvent(state: MeetingState, e: Extract<MeetingEvent, { type: 'consent' }>): EncounterConsentEvent {
  return {
    encounterId: state.setup.meetingId,
    participantId: e.participantId,
    purpose: e.purpose,
    agreementVersion: state.setup.agreementVersion,
    generation: state.setup.generation,
    eventId: e.eventId,
    actorParticipantId: e.participantId,
    action: e.action,
    createdAt: e.at,
  };
}

function decision(state: MeetingState, participantId: ParticipantId, purpose: MeetingConsentPurpose) {
  return decideEncounterConsent(state.consentEvents, {
    encounterId: state.setup.meetingId,
    participantId,
    purpose,
    agreementVersion: state.setup.agreementVersion,
    generation: state.setup.generation,
  });
}

export function allowed(state: MeetingState, participantId: ParticipantId, purpose: MeetingConsentPurpose): boolean {
  return decision(state, participantId, purpose).allowed;
}

/** An explicit no (refused or revoked), as distinct from no decision yet. */
export function declined(state: MeetingState, participantId: ParticipantId, purpose: MeetingConsentPurpose): boolean {
  const reason = decision(state, participantId, purpose).reason;
  return reason === 'refused' || reason === 'revoked';
}

/** May MAIA attend at all: every participant has granted join and maia_attendance. */
export function maiaAttending(state: MeetingState): boolean {
  return state.setup.participants.every((p) => allowed(state, p.id, 'join') && allowed(state, p.id, 'maia_attendance'));
}

/** Whether MAIA is listening right now: attending and not stopped. */
export function maiaListening(state: MeetingState): boolean {
  return !state.stopped && maiaAttending(state);
}

/** Any revocation of join or MAIA attendance stands for this meeting's generation. */
export function revocationStands(state: MeetingState): boolean {
  return state.consentEvents.some((e) => e.action === 'revoke' && (e.purpose === 'join' || e.purpose === 'maia_attendance'));
}

/**
 * Participants whose content MAIA may not see, and whose content no MAIA output may keep
 * deriving from: anyone without join or maia_attendance, anyone who has refused or revoked
 * retain_transcript, and, once the meeting has ended (what remains is then a retained
 * record), anyone who has not granted retain_transcript.
 */
export function excludedFromMaia(state: MeetingState): Set<ParticipantId> {
  return new Set(state.setup.participants.filter((p) =>
    !allowed(state, p.id, 'join')
    || !allowed(state, p.id, 'maia_attendance')
    || declined(state, p.id, 'retain_transcript')
    || (state.ended && !allowed(state, p.id, 'retain_transcript')),
  ).map((p) => p.id));
}
