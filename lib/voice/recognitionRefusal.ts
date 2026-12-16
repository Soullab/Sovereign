/**
 * What a member is told when speech recognition refuses to run.
 *
 * ContinuousConversation is mounted sr-only on the web, so a fatal refusal that only
 * set its own banner was invisible: the button went back to "Tap to Speak" and the
 * member saw nothing. The refusal is now reported to the parent at a non-info level.
 *
 * Wording is honest about what we know. "Speech Recognition" is named ONLY when the
 * microphone was granted in the same attempt (so the refusal can only be the speech
 * service); otherwise the microphone is named.
 *
 * Copy approved by the founder 2026-12-14 (with the background-pause note).
 */
import { toRecognitionErrorCode } from './recognitionErrorCode';

export const RECOGNITION_REFUSAL_COPY = {
  micGranted:
    "Safari isn't allowing speech recognition. You can check Settings → Privacy & Security → Speech Recognition, then tap to try again.",
  micNotGranted:
    "MAIA can't reach the microphone. Check microphone permission, then tap to try again.",
} as const;

/** Permission-style codes whose wording depends on whether the mic was granted. */
export function isRecognitionRefusal(code: string): boolean {
  return code === 'not-allowed' || code === 'service-not-allowed' || code === 'audio-capture';
}

export interface RecognitionRefusalStatus {
  level: 'error';
  cause: string;
  userMessage: string;
  recoverable: true;
}

export function recognitionRefusalStatus(input: {
  code: string;
  micGrantedThisAttempt: boolean;
  /** Message for a fatal that is not a permission refusal (e.g. repeated network loss). */
  fallbackMessage: string;
}): RecognitionRefusalStatus {
  const safe = toRecognitionErrorCode(input.code);
  // audio-capture is the browser failing to capture audio: a microphone problem, never the
  // speech service, so it always uses the microphone wording.
  const speechServiceRefused =
    (input.code === 'not-allowed' || input.code === 'service-not-allowed') && input.micGrantedThisAttempt;
  const userMessage = isRecognitionRefusal(input.code)
    ? speechServiceRefused
      ? RECOGNITION_REFUSAL_COPY.micGranted
      : RECOGNITION_REFUSAL_COPY.micNotGranted
    : input.fallbackMessage;
  return {
    level: 'error',
    cause: `RECOGNITION_${safe.toUpperCase().replace(/-/g, '_')}`,
    userMessage,
    recoverable: true,
  };
}
