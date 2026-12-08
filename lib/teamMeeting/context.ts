/**
 * What MAIA may see. Only turns spoken while she was listening, never a turn attributed
 * (at any point) to someone whose consent no longer allows her, only this meeting's
 * attached materials, and for a private follow-up the asker's own thread. Nothing from any
 * other meeting, team, memory, Library or knowledge layer exists here to be included.
 */
import { everAttributed, presented } from './attribution';
import { touchesExcluded } from './artifacts';
import { excludedFromMaia } from './consent';
import type { MeetingContext, MeetingState, ParticipantId } from './types';

export function meetingContext(state: MeetingState, ownThreadOf?: ParticipantId): MeetingContext {
  const excluded = excludedFromMaia(state);
  const turns = state.turns
    .filter((t) => t.maiaAttending)
    .filter((t) => ![...everAttributed(state, t.turnId)].some((p) => excluded.has(p)))
    .map((t) => ({ turnId: t.turnId, speaker: presented(state, t.turnId), text: t.text }));
  const context: MeetingContext = {
    meetingId: state.setup.meetingId,
    turns,
    materials: state.setup.materials.map((m) => ({ ...m })),
  };
  if (ownThreadOf) {
    // MAIA's earlier private replies derived from now-excluded people are not shown back to her.
    context.ownThread = (state.threads[ownThreadOf] ?? [])
      .filter((e) => !(e.author === 'maia' && touchesExcluded(state, e.derivedFromTurnIds, excluded)))
      .map((e) => ({ ...e, citations: [...e.citations], derivedFromTurnIds: [...e.derivedFromTurnIds] }));
  }
  return context;
}

export function contextTurnIds(context: MeetingContext): string[] {
  return context.turns.map((t) => t.turnId);
}

export function materialIds(context: MeetingContext): string[] {
  return context.materials.map((m) => m.id);
}
