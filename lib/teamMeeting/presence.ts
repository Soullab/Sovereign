/**
 * MAIA's presence: mode (Witness or Companion only; Collaborator and Facilitator are
 * HELD by the 2026-12-05 founder ruling), Stop, resume, and the pending reply that any
 * human turn, Stop, revocation or end discards before it is delivered.
 */
import { HELD_MODES, MEETING_MODES, type MeetingMode, type MeetingState, type RefusalCode } from './types';

export function setMode(state: MeetingState, mode: string): RefusalCode | null {
  if ((HELD_MODES as readonly string[]).includes(mode)) return 'mode_held';
  if (!(MEETING_MODES as readonly string[]).includes(mode)) return 'invalid_mode';
  state.mode = mode as MeetingMode;
  return null;
}

/** Discard the reply in flight, if any. Returns whether one was discarded. */
export function discardPending(state: MeetingState): boolean {
  const had = state.pending !== null;
  state.pending = null;
  return had;
}

/** An address reaches MAIA only in Companion mode, while she is listening. */
export function addressReachesMaia(state: MeetingState, listening: boolean): { reaches: boolean; why: string } {
  if (state.mode === 'witness') return { reaches: false, why: 'witness_mode_silent' };
  if (state.stopped) return { reaches: false, why: 'maia_stopped' };
  if (!listening) return { reaches: false, why: 'maia_not_attending' };
  return { reaches: true, why: 'addressed' };
}
