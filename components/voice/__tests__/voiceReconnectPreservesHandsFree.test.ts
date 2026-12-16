import fs from 'node:fs';
import path from 'node:path';

const source = fs.readFileSync(
  path.join(process.cwd(), 'components/OracleConversation.tsx'),
  'utf8',
);

describe('recoverable voice reconnect preserves hands-free intent', () => {
  // The cause check moved into lib/voice/voiceStatusSurface.ts (surfaceForVoiceStatus), which
  // returns `reconnecting` for VOICE_RECONNECTING_AFTER_GAP; the handler branches on it. The
  // cause rule itself is locked in lib/voice/__tests__/voiceStatusSurface.test.ts.
  it('does not disable hands-free for the bounded reconnect', () => {
    const start = source.indexOf('if (surface.reconnecting) {');
    expect(start).toBeGreaterThan(-1);
    const end = source.indexOf('if (surface.handsFreeOff) {', start);
    expect(end).toBeGreaterThan(start);
    const block = source.slice(start, end);
    expect(block).toContain('setIsListening(false)');
    expect(block).toContain('setIsActivating(true)');
    expect(block).toContain('return;');
    expect(block).not.toContain('setIsHandsFreeMode(false)');
  });

  it('still disables hands-free after a terminal voice failure', () => {
    const start = source.indexOf('if (surface.handsFreeOff) {');
    expect(start).toBeGreaterThan(-1);
    const block = source.slice(start, start + 240);
    expect(block).toContain('setIsHandsFreeMode(false)');
    expect(block).toContain('setIsActivating(false)');
    expect(block).toContain('setIsListening(false)');
  });
});
