import { readFileSync } from 'fs';
import { join } from 'path';
import { startFailureMessage, tapNotStartedStatus } from '@/lib/voice/micTapOutcome';

const W = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

/**
 * iOS "Still preparing…" hang (2026-11-29, founder witness on iPhone Safari,
 * Chrome and PWA). Tapping Speak set the parent to `pending`; several exits in
 * ContinuousConversation then ended the tap without any event the parent could
 * see, so the member waited on "Still preparing…" indefinitely.
 *
 * These lock: every exit of a member tap produces an event; the parent resolves
 * `pending` only from events (never from elapsed time — founder ruling
 * 2026-08-13); and declined taps are `not_started`, not `failed`.
 */

describe('micTapOutcome — wording', () => {
  it('tells the member MAIA is still speaking when that is why the tap was declined', () => {
    const s = tapNotStartedStatus('maia_speaking');
    expect(s.level).toBe('info');
    expect(s.recoverable).toBe(true);
    expect(s.cause).toBe('MIC_TAP_NOT_STARTED_maia_speaking');
    expect(s.userMessage).toMatch(/still speaking/i);
  });

  it('tells the member MAIA is still thinking when processing declined the tap', () => {
    expect(tapNotStartedStatus('is_processing').userMessage).toMatch(/still thinking/i);
  });

  it('has an honest generic not-ready message and tolerates a missing reason', () => {
    const s = tapNotStartedStatus(undefined);
    expect(s.cause).toBe('MIC_TAP_NOT_STARTED_unknown');
    expect(s.userMessage).toMatch(/isn't ready to listen/i);
  });

  it('maps start-failure codes to member wording', () => {
    expect(startFailureMessage('MICROPHONE_UNAVAILABLE')).toMatch(/Allow this site to use the microphone/);
    expect(startFailureMessage('VOICE_UNAVAILABLE')).toMatch(/isn't available in this browser/);
    expect(startFailureMessage('ANYTHING_ELSE')).toMatch(/did not start/);
    expect(startFailureMessage(undefined)).toMatch(/did not start/);
  });
});

describe('ContinuousConversation — a member tap always ends in an event', () => {
  const src = W('components/voice/ContinuousConversation.tsx');
  const restartStart = src.indexOf('const requestRestart = useCallback(');
  const restart = src.slice(restartStart, src.indexOf('requestRestartFnRef.current = requestRestart'));

  it('reports a tap declined by the restart policy', () => {
    expect(restart).toMatch(/if \(!policy\.allowed\)[\s\S]{0,200}if \(isUserTap\) reportVoiceStatusFnRef\.current\?\.\(tapNotStartedStatus\(policy\.reason\)\)/);
  });

  it('reports a tap declined by the authority guard', () => {
    expect(restart).toMatch(/if \(!guard\.allowed && !opts\?\.forceOverride\)[\s\S]{0,200}if \(isUserTap\) reportVoiceStatusFnRef\.current\?\.\(tapNotStartedStatus\(guard\.reason\)\)/);
  });

  it('makes an in-flight attempt answer for a tap that arrived during it', () => {
    expect(restart).toMatch(/request_in_flight[\s\S]{0,300}if \(isUserTap\) startFromUserTapRef\.current = true;/);
  });

  it('reports a start that threw, instead of only logging it', () => {
    expect(restart).toMatch(/startListening threw[\s\S]{0,900}reportVoiceStatusFnRef\.current\?\.\(\{[\s\S]{0,200}startFailureMessage\(e\?\.message\)/);
  });

  it('reports the 2 s arming timeout for a member tap (the component is sr-only)', () => {
    // Still reports for a tap; now also when automatic retries have run out (give_up), and a
    // hands-free retry in between stays quiet. See lib/voice/__tests__/micRetryBudget.test.ts.
    expect(src).toMatch(/setMicState\('IDLE', 'arming_timeout'\);[\s\S]{0,2400}if \(startFromUserTapRef\.current \|\| response\?\.action === 'give_up'\)[\s\S]{0,200}cause: 'MIC_ARMING_TIMEOUT'/);
  });

  it('reports native not-ready for a member tap', () => {
    expect(src).toMatch(/setMicState\('IDLE', 'permissions_failed'\);[\s\S]{0,200}if \(startFromUserTapRef\.current\)[\s\S]{0,200}cause: 'MIC_NATIVE_NOT_READY'/);
  });

  it('clears the tap obligation once the mic is actually LISTENING', () => {
    expect(src).toMatch(/if \(newState === 'LISTENING'\) startFromUserTapRef\.current = false;/);
  });
});

describe('OracleConversation — pending resolves only from events', () => {
  const src = W('components/OracleConversation.tsx');

  it('has a not_started state distinct from failed', () => {
    expect(src).toMatch(/type MicRequestState = 'idle' \| 'pending' \| 'not_started' \| 'failed';/);
  });

  it('resolves a pending tap from the voice-status event', () => {
    // The pending test and the info->not_started / else->failed mapping moved into
    // surfaceForVoiceStatus (locked in voiceStatusSurface.test.ts); the handler passes whether a
    // tap is pending and writes the resolved state as an EVENT.
    expect(src).toMatch(/tapPending: micRequestStateRef\.current === 'pending'[\s\S]{0,200}if \(surface\.resolveTap\) \{[\s\S]{0,120}writeMicRequest\(\{ state: surface\.resolveTap, note: userMessage \}, 'event'\)/);
  });

  it('marks a declined tap not_started instead of leaving it pending', () => {
    // Written through writeMicRequest(…, 'tap'): only while still pending (see nextMicRequestState).
    expect(src).toMatch(/canStartListening=false[\s\S]{0,900}writeMicRequest\(\{ state: 'not_started'/);
  });

  it('catches a throwing startListening as an authoritative failure', () => {
    expect(src).toMatch(/startListening\('speak_button_gesture'\);[\s\S]{0,200}catch \(err\)[\s\S]{0,300}writeMicRequest\(\{ state: 'failed'/);
  });

  it('never concludes failure from elapsed time (founder ruling 2026-08-13)', () => {
    const timer = src.slice(src.indexOf('// Elapsed time qualifies the wait.'), src.indexOf('const isMicrophonePausedRef'));
    expect(timer).toContain('setMicPreparingLong(true)');
    expect(timer).not.toMatch(/setMicRequestState\(/);
  });

  it('shows the reason to the member under the button', () => {
    expect(src).toMatch(/data-testid="mic-request-note"/);
  });
});
