import { RECOGNITION_ERROR_CODES, toRecognitionErrorCode } from '../recognitionErrorCode';
import { contentFreeMetadata } from '../voiceTurnEvents';

/**
 * Fix 4 — the recognition error reaches telemetry as `code`, from a fixed
 * allowlist. The old `{ error: ... }` key is not an allowed key and was dropped.
 */
describe('toRecognitionErrorCode', () => {
  it('passes exactly the standard Web Speech codes', () => {
    expect([...RECOGNITION_ERROR_CODES].sort()).toEqual([
      'aborted', 'audio-capture', 'bad-grammar', 'language-not-supported',
      'network', 'no-speech', 'not-allowed', 'service-not-allowed',
    ]);
    for (const c of RECOGNITION_ERROR_CODES) expect(toRecognitionErrorCode(c)).toBe(c);
  });

  it('maps everything else to other — never free text', () => {
    for (const bad of [
      'unknown', '', 'NotAllowedError', 'not-allowed because I said something private',
      'Not-Allowed', ' not-allowed', '/Users/someone/path', undefined, null, 42, {}, ['no-speech'],
    ]) {
      expect(toRecognitionErrorCode(bad as unknown)).toBe('other');
    }
  });

  it('survives the server-side content-free filter under the key `code`', () => {
    for (const c of [...RECOGNITION_ERROR_CODES, 'other']) {
      expect(contentFreeMetadata({ code: toRecognitionErrorCode(c) })).toEqual({ code: c });
    }
  });

  it('whereas the old `error` key is dropped by that filter (the defect)', () => {
    expect(contentFreeMetadata({ error: 'not-allowed' })).toEqual({});
  });
});
