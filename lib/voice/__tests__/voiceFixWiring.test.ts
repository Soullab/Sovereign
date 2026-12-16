import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Source-level wiring checks for the 2026-12-14 web voice fix. The behaviour
 * itself is proven in the unit tests next to this file; these only confirm the
 * components actually call the helpers (a helper nobody calls fixes nothing).
 * They read text, so they prove the code says this, not what a device does.
 */
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const CC = read('components/voice/ContinuousConversation.tsx');
const OC = read('components/OracleConversation.tsx');

const between = (src: string, from: string, to: string): string => {
  const a = src.indexOf(from);
  expect(a).toBeGreaterThan(-1);
  const b = src.indexOf(to, a);
  expect(b).toBeGreaterThan(a);
  return src.slice(a, b);
};

describe('ContinuousConversation wiring', () => {
  it('fix 4: onerror telemetry sends an allowlisted `code`, never `error`', () => {
    expect(CC).toMatch(/logVoiceEvent\('voice_transcribe_error',\s*\{\s*code:\s*toRecognitionErrorCode\(errorCode\)\s*\}\)/);
    expect(CC).not.toMatch(/logVoiceEvent\('voice_transcribe_error',\s*\{\s*error:/);
  });

  it('fix 3: the fatal branch reports to the parent with the refusal status', () => {
    const fatal = between(CC, 'if (action.fatal) {', 'Network error in speech recognition');
    expect(fatal).toContain('recognitionRefusalStatus(');
    expect(fatal).toContain('reportVoiceStatusFnRef.current?.(');
    // never re-armed automatically
    expect(fatal).toContain('wantsContinuousConversationRef.current = false');
    expect(fatal).not.toContain('scheduleMicRetry');
    // the mic indicator must not stay on when MAIA is not listening
    expect(fatal).toContain('releaseMicStreamFnRef.current?.()');
  });

  it('fix 1: the web start goes through runWebStartAttempt and arms only after the grant', () => {
    const start = between(CC, 'const startListening = useCallback(', 'requestRestart — THE single authority');
    expect(start).toContain('runWebStartAttempt(');
    expect(start).toMatch(/grantMic:[\s\S]{0,400}initializeAudioMonitoring\(/);
    expect(start).toMatch(/armTimeout:\s*\(\)\s*=>\s*armStartTimeout\(attemptToken\)/);
    // the old unconditional arm (before the platform decision) is gone: the timer is armed
    // for native only up front, and for web only through the grantMic-then-arm sequence
    const calls = start.match(/armStartTimeout\(attemptToken\)/g) ?? [];
    expect(calls).toHaveLength(2);
    expect(start).toContain('if (shouldUseNative) armStartTimeout(attemptToken);');
    // a timed-out attempt is invalidated so it cannot start
    expect(start).toContain('startAttemptsRef.current.invalidate()');
  });

  it('fix 2: the arming timeout and the track loss both go through the bounded retry decision', () => {
    expect(CC).toMatch(/decideMicLossResponse\('MIC_ARMING_TIMEOUT'/);
    expect(CC).toMatch(/decideMicLossResponse\(reasonCode,\s*micRetryBudgetRef\.current/); // reasonCode MIC_TRACK_ENDED for track_ended
    expect(CC).toContain('micRetryBudgetRef.current.reset()');
  });

  it('fix 6: onend does not tell the parent "stopped" up front; the hold decides', () => {
    const head = between(CC, 'const handleEnd = (recycle', 'Android Chrome bounded recovery');
    expect(head).not.toContain('onRecordingStateChange?.(false)');
    expect(CC).toContain('listeningHoldRef.current.begin(');
    expect(CC).toContain('listeningHoldRef.current.confirm()');
    expect(CC).toContain('listeningHoldRef.current.stopNow()');
  });
});

describe('ContinuousConversation security-review wiring', () => {
  const stopBody = () => between(CC, 'const stopListening = useCallback(', '// Toggle listening');
  const unmountBody = () => between(CC, '// Cleanup on unmount', '// Visual states');

  it('1: stopListening cancels the attempt, the arming timer, the retry and the hold', () => {
    const b = stopBody();
    expect(b).toContain('startAttemptsRef.current.cancelAll()');
    expect(b).toMatch(/clearTimeout\(armingTimeoutRef\.current\)/);
    expect(b).toContain('micRetrySchedulerRef.current.cancel()');
    expect(b).toContain('listeningHoldRef.current.cancel()');
    expect(b).toMatch(/micStateRef\.current === 'ARMING'/); // leaves ARMING
  });

  it('1: the arming timer itself refuses to run for a stale attempt', () => {
    expect(CC).toMatch(/if \(!startAttemptsRef\.current\.isCurrent\(token\) \|\| micStateRef\.current !== 'ARMING'\) return;/);
  });

  it('2: unmount marks the component unmounted before stopping, and retry/unconfirmed honour it', () => {
    const b = unmountBody();
    expect(b).toContain('mountedRef.current = false');
    expect(b.indexOf('mountedRef.current = false')).toBeLessThan(b.indexOf('stopListening()'));
    expect(CC).toContain('isMounted: () => mountedRef.current');
    expect(between(CC, 'restartUnconfirmedFnRef.current = () => {', 'scheduleMicRetry, releaseMicStream')).toContain('if (!mountedRef.current) return;');
  });

  it('3: initializeAudioMonitoring releases a stream granted to a stale attempt', () => {
    const b = between(CC, 'const initializeAudioMonitoring = useCallback(', 'Ensure native speech recognition is ready');
    expect(b).toContain('releaseStreamIfStale(');
    expect(b).toContain("return 'stale'");
  });

  it('5: both give-up paths release the mic stream and audio context', () => {
    expect(between(CC, 'restartUnconfirmedFnRef.current = () => {', 'scheduleMicRetry, releaseMicStream')).toContain('releaseMicStream()');
    expect(between(CC, "response?.action === 'give_up'", 'startFromUserTapRef.current = false;')).toContain('releaseMicStream()');
  });

  it('6: a member tap restarts the session retry budget; retries do not', () => {
    expect(between(CC, 'const requestRestart = useCallback(', 'requestRestartFnRef.current = requestRestart')).toContain('micRetryBudgetRef.current.resetSession()');
  });

  it('4: a user tap during a hung grant supersedes it instead of being swallowed', () => {
    const b = between(CC, 'const requestRestart = useCallback(', 'requestRestartFnRef.current = requestRestart');
    expect(b).toContain('shouldSupersedePendingAttempt(');
    expect(b).toContain('myRestartId');
  });
});

describe('ContinuousConversation correctness-review wiring', () => {
  it('B: every retry decision is told whether the member is in hands-free', () => {
    const parts = CC.split('decideMicLossResponse(').slice(1);   // slice(1): text before the first call
    const calls = parts.filter((p) => !p.startsWith(' ') && !p.startsWith('\n'));
    expect(calls.length).toBeGreaterThanOrEqual(3);
    for (const c of calls) expect(c.slice(0, 160)).toContain('handsFree');
  });

  it('C: the scheduler reports declines, and a retry whose start throws is reported to the member', () => {
    expect(CC).toContain('onDeclined:');
    const catchBlock = between(CC, "console.warn('🎙️ [RESTART] startListening threw:'", 'requestRestartFnRef.current = requestRestart');
    expect(catchBlock).toMatch(/isUserTap \|\| source === 'capture_recovery'/);
  });

  it('D: the "conditions changed" branch and the early "already restarting" return do not report a stale stop', () => {
    expect(CC).toContain('listeningHoldRef.current.stopIfStillHeld(isRecordingRef.current)');
    const early = between(CC, "[onend] Already restarting, skipping", 'CRITICAL FIX: Only restart if');
    expect(early).toContain('recycle.planned = listeningHoldRef.current.held');
  });

  it('E: an unconfirmed restart spends the retry budget before it gives up', () => {
    const b = between(CC, 'restartUnconfirmedFnRef.current = () => {', 'scheduleMicRetry, releaseMicStream');
    expect(b).toContain("decideMicLossResponse('MIC_RESTART_UNCONFIRMED'");
    expect(b.indexOf("decideMicLossResponse('MIC_RESTART_UNCONFIRMED'")).toBeLessThan(b.indexOf('MIC_RESTART_UNCONFIRMED\','));
  });

  it('F: a failed start leaves ARMING (a refused grant must not block the next restart)', () => {
    const c = between(CC, "Failed to start listening:", 'Ensure starting flag is always reset');
    expect(c).toMatch(/\(micStateRef\.current as MicState\) === 'ARMING'[\s\S]{0,120}setMicState\('IDLE'/);
  });
});

describe('ContinuousConversation final security batch wiring', () => {
  const decline = () => between(CC, 'declineReason: () => {', 'onDeclined: (reason)');

  it('M1: at fire time a retry needs hands-free; setHandsFree(false) cancels the scheduler', () => {
    expect(decline()).toMatch(/handsFreeActiveRef\.current && listeningModeRef\.current === 'HANDS_FREE'/);
    expect(decline()).toContain("return 'not_wanted'");
    const sh = between(CC, 'setHandsFree: (active: boolean) => {', 'onInterruptionStart:');
    expect(sh).toMatch(/if \(!active\) micRetrySchedulerRef\.current\.cancel\(\)/);
  });

  it('L4: a retry declines while the page is hidden, and says so', () => {
    expect(decline()).toMatch(/document\.visibilityState === 'hidden'[\s\S]{0,40}return 'hidden'/);
    expect(between(CC, 'onDeclined: (reason)', 'restart: () =>')).toContain("reason === 'hidden'");
  });

  it('M2: a start that fails after a grant releases the stream (clearToRetryable and the startListening catch)', () => {
    expect(between(CC, 'const clearToRetryable = (', 'if (session.shouldRecreate)')).toContain('releaseMicStream()');
    expect(between(CC, 'Failed to start listening:', 'Ensure starting flag is always reset')).toMatch(/useNativeSpeechRef\.current[\s\S]{0,80}releaseMicStream\(\)/);
  });

  it('M2 / L1: the fail-closed capture-loss path (incl. a track-ended give-up) releases the stream', () => {
    const b = between(CC, 'Every non-authorized loss', 'describeCaptureLoss(cause');
    expect(b).toContain('releaseMicStream()');
    expect(b.indexOf('releaseMicStream()')).toBeLessThan(b.indexOf('reportVoiceStatus('));
  });
});

describe('OracleConversation wiring', () => {
  it('(b) the speak-tap branches write through nextMicRequestState, not unconditionally', () => {
    const tap = between(OC, 'setMicRequestState(\'pending\');', 'GEOMETRY INVARIANT');
    expect(tap).toContain("'tap'");
    expect(tap).not.toMatch(/\n\s*setMicRequestState\('(failed|not_started)'\);/);
  });

  it('(c) the note clears when listening genuinely starts', () => {
    expect(OC).toMatch(/if \(isListening\) \{ setMicRequestState\('idle'\);[^}]*setMicRequestNote\(null\)/);
  });

  it('the parent status handler uses the shared surface decision', () => {
    expect(OC).toContain("from '@/lib/voice/voiceStatusSurface'");
    expect(between(OC, 'onVoiceStatus={(', 'onTranscriptSalvage=')).toContain('surfaceForVoiceStatus(');
  });
});
