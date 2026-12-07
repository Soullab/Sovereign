/**
 * Speaker attribution (refusal R-A6 carried into meetings: identity is never asserted as
 * fact). Every turn starts 'claimed'. A correction adds a record; it never rewrites the
 * source turn. Only the person a turn is now attributed to can confirm it.
 */
import type { AttributionRecord, MeetingState, ParticipantId, PresentedSpeaker } from './types';

export function addClaim(state: MeetingState, turnId: string, speakerId: ParticipantId, at: number): void {
  state.attributions.push(Object.freeze({ turnId, speakerId, status: 'claimed' as const, byParticipantId: speakerId, at }));
}

export function history(state: MeetingState, turnId: string): AttributionRecord[] {
  return state.attributions.filter((a) => a.turnId === turnId);
}

export function current(state: MeetingState, turnId: string): AttributionRecord | undefined {
  const all = history(state, turnId);
  return all[all.length - 1];
}

export function presented(state: MeetingState, turnId: string): PresentedSpeaker {
  const c = current(state, turnId)!;
  return { participantId: c.speakerId, status: c.status };
}

export function correct(state: MeetingState, turnId: string, speakerId: ParticipantId, by: ParticipantId, at: number): void {
  state.attributions.push(Object.freeze({ turnId, speakerId, status: 'corrected' as const, byParticipantId: by, at }));
}

export function confirm(state: MeetingState, turnId: string, by: ParticipantId, at: number): boolean {
  const c = current(state, turnId);
  if (!c || c.speakerId !== by) return false;
  state.attributions.push(Object.freeze({ turnId, speakerId: by, status: 'confirmed' as const, byParticipantId: by, at }));
  return true;
}

/** Everyone a turn has ever been attributed to: content containment follows all of them. */
export function everAttributed(state: MeetingState, turnId: string): Set<ParticipantId> {
  return new Set(history(state, turnId).map((a) => a.speakerId));
}
