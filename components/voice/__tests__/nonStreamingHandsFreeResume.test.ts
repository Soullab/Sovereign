import fs from 'node:fs';
import path from 'node:path';

const source = fs.readFileSync(
  path.join(process.cwd(), 'components/OracleConversation.tsx'),
  'utf8',
);

describe('non-streaming hands-free resume after MAIA speech', () => {
  it('does not gate restart on stale voiceSession presentation state', () => {
    const start = source.indexOf("console.log('✅ [NON-STREAM] Cooldown complete - NOW releasing mic')");
    const end = source.indexOf('}, cooldownMs); // Wait for echo suppression cooldown', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const block = source.slice(start, end);

    expect(block).not.toContain('voiceSession.state.capabilities.canStartListening');
    expect(block).not.toContain("voiceSession.state.phase === 'listening'");
  });

  it('restores durable voice intent before releasing the mic, then requests restart', () => {
    const start = source.indexOf("console.log('✅ [NON-STREAM] Cooldown complete - NOW releasing mic')");
    const end = source.indexOf('}, cooldownMs); // Wait for echo suppression cooldown', start);
    const block = source.slice(start, end);

    expect(block).toContain('resumeHandsFreeAfterVoiceTurn()');
    expect(block).toContain('isProcessingRef.current = false');
    expect(block).toContain('isRespondingRef.current = false');
    expect(block).toContain('isAudioPlayingRef.current = false');
    expect(block).toContain('isMicrophonePausedRef.current = false');
    expect(block).toContain("voiceSession.methods.startListening('non_stream_restart_attempt')");

    const restore = block.indexOf('resumeHandsFreeAfterVoiceTurn()');
    const release = block.indexOf('setIsMicrophonePaused(false)');
    expect(restore).toBeGreaterThan(-1);
    expect(release).toBeGreaterThan(restore);
  });
});

describe('one hands-free rule for every way a reply can end', () => {
  const rule = source.slice(source.indexOf('const resumeHandsFreeAfterVoiceTurn = () => {')).split('\n  };')[0];

  it('restores hands-free only when the member was speaking and has not left voice', () => {
    expect(rule).toMatch(/if \(!lastSendWasVoiceRef\.current\) return;[\s\S]*setIsHandsFreeMode\(true\);[\s\S]*setHandsFree\(true\)/);
  });

  it.each([
    ['streaming voice', 'const restartMicWithRetry = () => {'],
    ['streamed reply', '// Resume mic after cooldown — single clean attempt, no retry loop'],
    ['non-streamed reply', "console.log('✅ [NON-STREAM] Cooldown complete - NOW releasing mic')"],
    ['silent reply', "commitOracleTurn('voice_no_tts');"],
  ])('%s restores hands-free before the mic is released', (_name, anchor) => {
    const start = source.indexOf(anchor);
    expect(start).toBeGreaterThan(-1);
    const block = source.slice(start, start + 1500);
    const restore = block.indexOf('resumeHandsFreeAfterVoiceTurn()');
    expect(restore).toBeGreaterThan(-1);
    expect(block.indexOf('setIsMicrophonePaused(false)')).toBeGreaterThan(restore);
  });

  it('reads hands-free live from the microphone component, never from a stale snapshot', () => {
    const child = fs.readFileSync(path.join(process.cwd(), 'components/voice/ContinuousConversation.tsx'), 'utf8');
    expect(child).toContain('get isHandsFree() { return handsFreeActiveRef.current; }');
  });
});

describe('explicit voice exit revokes durable auto-listen intent', () => {
  it('clears voice intent on holoflower exit and mic-off toggle', () => {
    const holoflowerStart = source.indexOf("console.log('🔇 Stopping voice via holoflower (USER EXIT MODE)...')");
    const holoflowerBlock = source.slice(holoflowerStart, holoflowerStart + 420);
    expect(holoflowerStart).toBeGreaterThan(-1);
    expect(holoflowerBlock).toContain('lastSendWasVoiceRef.current = false');

    const micOffStart = source.indexOf('// Turn mic OFF - user explicitly toggling off');
    const micOffBlock = source.slice(micOffStart, micOffStart + 320);
    expect(micOffStart).toBeGreaterThan(-1);
    expect(micOffBlock).toContain('lastSendWasVoiceRef.current = false');
  });
});

describe('every deliberate exit keeps the microphone closed after MAIA finishes', () => {
  it.each([
    ['installed app stop', 'pwaVoice.userWantsToStop();'],
    ['emergency stop', '// Mute the microphone - user emergency stop'],
    ['switch to text', 'title="Switch to text'],
    ['voice bar stop', '          onStop={() => {'],
  ])('%s clears voice intent', (_name, anchor) => {
    const at = source.indexOf(anchor);
    expect(at).toBeGreaterThan(-1);
    expect(source.slice(Math.max(0, at - 500), at + 260)).toContain('lastSendWasVoiceRef.current = false');
  });
});

describe('desktop Safari playback completion authority', () => {
  it('does not depend only on HTMLAudioElement.onended', () => {
    const start = source.indexOf("const resolvePlayback = (reason: 'ended' | 'timeupdate' | 'probe' | 'pause')");
    const end = source.indexOf('// 🔥 CRITICAL: Reset states after successful audio playback', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const block = source.slice(start, end);

    expect(block).toContain('audio.ontimeupdate');
    expect(block).toContain('completionProbeId = setInterval');
    expect(block).toContain("resolvePlayback('probe')");
    expect(block).toContain("resolvePlayback('pause')");
    expect(block).toContain("audio.onended = () => resolvePlayback('ended')");
    expect(block).toContain('estimatedMp3Seconds');
    expect(block).toContain('Number.isFinite(audio.duration)');
    expect(block).toContain('armPlaybackCeiling()');
    expect(block).toContain('if (settled) return');
  });
});
