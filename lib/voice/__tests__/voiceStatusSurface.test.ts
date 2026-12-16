import { surfaceForVoiceStatus, nextMicRequestState } from '../voiceStatusSurface';

/**
 * What the parent does with a status from ContinuousConversation. Existing
 * behaviour is locked; the new rows are the inactivity stand-down being
 * visible (fix 5) and a fatal refusal reaching the member (fix 3).
 */
describe('surfaceForVoiceStatus', () => {
  const base = { recoverable: true, tapPending: false };

  it('info while a tap is pending: resolves it as not_started, no toast, hands-free untouched', () => {
    expect(surfaceForVoiceStatus({ ...base, level: 'info', cause: 'MIC_TAP_NOT_STARTED_maia_speaking', tapPending: true }))
      .toEqual({ resolveTap: 'not_started', note: true, toast: 'none', handsFreeOff: false, reconnecting: false });
  });

  it('warning/error while a tap is pending: resolves it as failed', () => {
    expect(surfaceForVoiceStatus({ ...base, level: 'error', cause: 'RECOGNITION_NOT_ALLOWED', tapPending: true }))
      .toMatchObject({ resolveTap: 'failed', note: true, toast: 'prominent', handsFreeOff: true });
  });

  it('plain info (expected) is quiet and changes nothing', () => {
    expect(surfaceForVoiceStatus({ ...base, level: 'info', cause: 'SOMETHING_EXPECTED' }))
      .toEqual({ resolveTap: null, note: false, toast: 'none', handsFreeOff: false, reconnecting: false });
  });

  it('the inactivity stand-down is NOT silent idle: it leaves a visible note, still no toast', () => {
    expect(surfaceForVoiceStatus({ ...base, level: 'info', cause: 'LISTENING_STOOD_DOWN' }))
      .toEqual({ resolveTap: 'not_started', note: true, toast: 'none', handsFreeOff: false, reconnecting: false });
  });

  it('a bounded reconnect is not a decision to leave hands-free', () => {
    expect(surfaceForVoiceStatus({ ...base, level: 'warning', cause: 'VOICE_RECONNECTING_AFTER_GAP' }))
      .toMatchObject({ reconnecting: true, handsFreeOff: false, toast: 'prominent' });
  });

  it('any other non-info status (e.g. retry bound hit, fatal refusal) turns hands-free off with a toast', () => {
    for (const cause of ['MIC_ARMING_TIMEOUT', 'MIC_TRACK_ENDED', 'RECOGNITION_SERVICE_NOT_ALLOWED', 'MIC_RESTART_UNCONFIRMED']) {
      expect(surfaceForVoiceStatus({ ...base, level: 'error', cause }))
        .toMatchObject({ handsFreeOff: true, toast: 'prominent', reconnecting: false });
    }
  });

  // Iphone walk 2026-12-14: there is no <Toaster>, so toasts are invisible; the note under the
  // button is the only surface. A refusal that arrives after the tap's pending state was already
  // cleared (onstart fired, then the error) must STILL set the note and a resolved state.
  it('(a) every non-info status the member must see sets the note and a resolved state, tap pending or not', () => {
    for (const cause of [
      'RECOGNITION_NOT_ALLOWED', 'RECOGNITION_SERVICE_NOT_ALLOWED', 'MIC_ARMING_TIMEOUT',
      'MIC_TRACK_ENDED', 'MIC_RESTART_UNCONFIRMED',
    ]) {
      for (const tapPending of [true, false]) {
        expect(surfaceForVoiceStatus({ recoverable: true, level: 'error', cause, tapPending }))
          .toMatchObject({ resolveTap: 'failed', note: true });
        expect(surfaceForVoiceStatus({ recoverable: true, level: 'warning', cause, tapPending }))
          .toMatchObject({ resolveTap: 'failed', note: true });
      }
    }
  });

  it('(a) the stand-down shows a note as not_started without a pending tap', () => {
    expect(surfaceForVoiceStatus({ ...base, level: 'info', cause: 'LISTENING_STOOD_DOWN', tapPending: false }))
      .toMatchObject({ resolveTap: 'not_started', note: true, toast: 'none' });
  });

  it('a bounded reconnect with no pending tap does not paint a failure note (it is recovering)', () => {
    expect(surfaceForVoiceStatus({ ...base, level: 'warning', cause: 'VOICE_RECONNECTING_AFTER_GAP', tapPending: false }))
      .toMatchObject({ resolveTap: null, note: false, reconnecting: true });
  });
});

describe('nextMicRequestState — a late tap branch never overwrites what an event resolved', () => {
  it('(b) an event always writes', () => {
    expect(nextMicRequestState('pending', { state: 'failed', note: 'a' }, 'event')).toEqual({ state: 'failed', note: 'a' });
    expect(nextMicRequestState('idle', { state: 'failed', note: 'a' }, 'event')).toEqual({ state: 'failed', note: 'a' });
    expect(nextMicRequestState('failed', { state: 'not_started', note: 'b' }, 'event')).toEqual({ state: 'not_started', note: 'b' });
  });

  it('(b) the 100 ms tap branch writes only while still pending', () => {
    const late = { state: 'not_started' as const, note: "MAIA isn't ready to listen yet. Tap again in a moment." };
    expect(nextMicRequestState('pending', late, 'tap')).toEqual(late);
    expect(nextMicRequestState('failed', late, 'tap')).toBeNull();       // the refusal stays
    expect(nextMicRequestState('not_started', late, 'tap')).toBeNull();
    expect(nextMicRequestState('idle', late, 'tap')).toBeNull();         // listening already started
  });
});
