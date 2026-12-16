import {
  RECOGNITION_REFUSAL_COPY,
  isRecognitionRefusal,
  recognitionRefusalStatus,
} from '../recognitionRefusal';
import { classifyRecognitionError } from '../webSpeechLifecycle';

/**
 * Fix 3 — a fatal recognition refusal is told to the parent at a non-info level
 * (the child is mounted sr-only; its own banner is invisible). The wording names
 * Speech Recognition only when the mic was granted in that same attempt.
 * Copy is DRAFT, for founder review.
 */
describe('recognitionRefusalStatus', () => {
  it('8: audio-capture is a microphone problem and never names Speech Recognition, granted or not', () => {
    for (const micGrantedThisAttempt of [true, false]) {
      const s = recognitionRefusalStatus({ code: 'audio-capture', micGrantedThisAttempt, fallbackMessage: 'x' });
      expect(s.userMessage).toBe(RECOGNITION_REFUSAL_COPY.micNotGranted);
      expect(s.userMessage).not.toMatch(/Speech Recognition/);
    }
  });

  it.each(['not-allowed', 'service-not-allowed'])(
    '%s with the mic granted names Speech Recognition',
    (code) => {
      const s = recognitionRefusalStatus({ code, micGrantedThisAttempt: true, fallbackMessage: 'x' });
      expect(s.userMessage).toBe(RECOGNITION_REFUSAL_COPY.micGranted);
      expect(s.userMessage).toMatch(/Speech Recognition/);
      expect(s.level).not.toBe('info');
      expect(s.recoverable).toBe(true);
    },
  );

  it.each(['not-allowed', 'service-not-allowed', 'audio-capture'])(
    '%s without a mic grant names the microphone, not Speech Recognition',
    (code) => {
      const s = recognitionRefusalStatus({ code, micGrantedThisAttempt: false, fallbackMessage: 'x' });
      expect(s.userMessage).toBe(RECOGNITION_REFUSAL_COPY.micNotGranted);
      expect(s.userMessage).toMatch(/microphone/i);
      expect(s.userMessage).not.toMatch(/Speech Recognition/);
      expect(s.level).not.toBe('info');
    },
  );

  it('draft copy is the plain wording from the brief', () => {
    expect(RECOGNITION_REFUSAL_COPY.micGranted).toBe(
      "Safari isn't allowing speech recognition. You can check Settings → Privacy & Security → Speech Recognition, then tap to try again.",
    );
    expect(RECOGNITION_REFUSAL_COPY.micNotGranted).toBe(
      "MAIA can't reach the microphone. Check microphone permission, then tap to try again.",
    );
  });

  it('the cause is a short code word safe for telemetry', () => {
    const s = recognitionRefusalStatus({ code: 'service-not-allowed', micGrantedThisAttempt: true, fallbackMessage: 'x' });
    expect(s.cause).toBe('RECOGNITION_SERVICE_NOT_ALLOWED');
    expect(s.cause).toMatch(/^[A-Za-z0-9_.:-]{1,40}$/);
    // free text never becomes a cause
    const odd = recognitionRefusalStatus({ code: 'something I typed', micGrantedThisAttempt: true, fallbackMessage: 'fb' });
    expect(odd.cause).toBe('RECOGNITION_OTHER');
    expect(odd.userMessage).toBe('fb');
  });

  it('a fatal that is not a permission refusal keeps its own message (e.g. repeated network loss)', () => {
    const c = classifyRecognitionError('network', 2);
    expect(c.fatal).toBe(true);
    const s = recognitionRefusalStatus({ code: 'network', micGrantedThisAttempt: true, fallbackMessage: c.userMessage! });
    expect(s.userMessage).toBe(c.userMessage);
    expect(s.level).toBe('error');
  });

  it('isRecognitionRefusal covers the permission-style codes only', () => {
    expect(isRecognitionRefusal('not-allowed')).toBe(true);
    expect(isRecognitionRefusal('service-not-allowed')).toBe(true);
    expect(isRecognitionRefusal('audio-capture')).toBe(true);
    expect(isRecognitionRefusal('no-speech')).toBe(false);
    expect(isRecognitionRefusal('network')).toBe(false);
  });

  it('the refusals the classifier calls fatal are exactly the ones surfaced (no silent fatal)', () => {
    for (const code of ['not-allowed', 'service-not-allowed']) {
      expect(classifyRecognitionError(code, 0).fatal).toBe(true);
      expect(isRecognitionRefusal(code)).toBe(true);
    }
  });
});
