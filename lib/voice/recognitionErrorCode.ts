/**
 * Web Speech recognition error → telemetry code.
 *
 * The browser's `error` string is only ever one of the standard codes below, but it
 * arrives from the page's runtime, so it is mapped through a FIXED allowlist rather
 * than forwarded: anything else is 'other'. Free text never reaches telemetry.
 * Sent as `code` (an allowed, code-word key in voiceTurnEvents); the earlier
 * `error` key is not allowed and was dropped.
 */
export const RECOGNITION_ERROR_CODES = [
  'no-speech',
  'aborted',
  'audio-capture',
  'network',
  'not-allowed',
  'service-not-allowed',
  'bad-grammar',
  'language-not-supported',
] as const;

export type RecognitionErrorCode = (typeof RECOGNITION_ERROR_CODES)[number] | 'other';

export function toRecognitionErrorCode(raw: unknown): RecognitionErrorCode {
  if (typeof raw !== 'string') return 'other';
  return (RECOGNITION_ERROR_CODES as readonly string[]).includes(raw)
    ? (raw as RecognitionErrorCode)
    : 'other';
}
