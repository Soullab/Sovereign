/**
 * SESSION-ROOM-CONTROLS-TRUTHFUL — static guard · the Session Room's visible controls
 * (consent, Session Support, Sealed, "where transcription runs") stay true to what the
 * code does, and session speech stays out of operational logs.
 *
 * Census 2026-11-27 (code-read at clean-main-no-secrets 1f3b4df) found:
 *   F1 transcript text in [GateTelemetry] / stop / assembler logs
 *   F2 Session Support Off never reached the server; Stop always requested analysis
 *   F3 consent POST result ignored before capture began
 *   F4 Sealed sessions still wrote marker/count notes into the booking
 *   F5 "All transcription runs locally" while audio is uploaded to the server
 *   F7 chunk upload failures dropped silently
 *
 * ⛔ NOT claimed: this is a source-structural guard. It runs no browser, database,
 * Whisper or LLM, and is not a runtime or production witness.
 */
import { readFileSync } from 'fs';
import path from 'path';

const repoRoot = path.resolve(__dirname, '../../../..');
const read = (rel: string) => readFileSync(path.join(repoRoot, rel), 'utf8');

const stream = read('app/api/supervision/transcript/stream/route.ts');
const stop = read('app/api/supervision/session/stop/route.ts');
const assembler = read('lib/supervision/transcriptAssembler.ts');
const livePrompts = read('app/api/studio/scribe/live-prompts/route.ts');
const rc = read('lib/studio/RecordingContext.tsx');
const page = read('app/studio/session-room/page.tsx');

describe('Session Room — speech never enters operational logs (F1)', () => {
  it('GateTelemetry logs text length, not text', () => {
    const fn = stream.slice(stream.indexOf('function logChunkDecision'));
    const body = fn.slice(0, fn.indexOf('\n}\n'));
    expect(body).not.toMatch(/whisperText\?*\.slice\(/);
    expect(body).not.toMatch(/finalizedTextPreview\?*\.slice\(/);
    expect(body).toMatch(/whisperTextChars/);
  });

  it('stop-route flush logs and assembler phantom log carry no text excerpt', () => {
    expect(stop).not.toMatch(/finalText\.slice\(0,/);
    expect(assembler).not.toMatch(/phantom\.slice\(0,/);
  });
});

describe('Session Room — Session Support Off is enforced (F2)', () => {
  it('client persists sessionSupport on the audio session and does not force analysis', () => {
    expect(rc).toMatch(/sessionSupport: supportOn/);
    expect(rc).not.toMatch(/triggerAnalysis:\s*true/);
    expect(page).toMatch(/sessionSupport,\s*\n\s*\}\);/);
  });

  it('stop route refuses analysis when the stored session has Support Off', () => {
    expect(stop).toMatch(/sessionSupport === false/);
    expect(stop).toMatch(/body\.triggerAnalysis !== false && !supportOff/);
  });

  it('live prompts refuse with SUPPORT_OFF', () => {
    expect(livePrompts).toMatch(/code: 'SUPPORT_OFF'/);
    expect(livePrompts.indexOf("'SUPPORT_OFF'")).toBeLessThan(livePrompts.indexOf('generateSimple'));
  });
});

describe('Session Room — consent is a capture prerequisite (F3)', () => {
  it('consent response is checked before audio capture is set up', () => {
    const consentIdx = rc.indexOf("'/api/scribe/consent'");
    const checkIdx = rc.indexOf("consentData?.consentStatus !== 'confirmed'");
    const captureIdx = rc.indexOf('await setupAudioCapture(');
    expect(consentIdx).toBeGreaterThan(-1);
    expect(checkIdx).toBeGreaterThan(consentIdx);
    expect(captureIdx).toBeGreaterThan(checkIdx);
  });
});

describe('Session Room — Sealed writes no derived content to the booking (F4)', () => {
  it('practitionerNotes summary is omitted when sealed', () => {
    expect(rc).toMatch(/\.\.\.\(sealed \? \{\} : \{ practitionerNotes: summary \}\)/);
  });
});

describe('Session Room — copy matches the processing boundary (F5)', () => {
  it('does not claim transcription runs locally / on-device', () => {
    expect(page).not.toMatch(/All transcription runs locally/);
    expect(stream).not.toMatch(/stored locally on-device/);
  });
});

describe('Session Room — upload failures are surfaced (F7)', () => {
  it('chunk upload checks the response status', () => {
    expect(rc).toMatch(/if \(!uploadResp\.ok\)/);
    expect(page).toMatch(/ctx\.captureError/);
  });

  it('microphone refusal is surfaced and closes the just-opened sessions without analysis', () => {
    const block = rc.slice(rc.indexOf('} catch (captureErr)'), rc.indexOf('// 5. Wire chunk handler'));
    expect(block).toMatch(/setCaptureError\(/);
    expect(block).toMatch(/triggerAnalysis: false/);
    expect(block).toMatch(/\/api\/scribe\/stop/);
    expect(block).toMatch(/return;/);
  });
});
