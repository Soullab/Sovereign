/**
 * Whether Astrology Studio should offer "Speak your question" (the microphone).
 * Mirrors the transcription route's own gate (app/api/voice/transcribe-simple/route.ts):
 * that route answers 410 unless one of these switches is exactly "true". Evaluated on
 * the server when the page renders, so the browser never has to ask for the microphone
 * or upload audio to find out. Reading answers aloud is separate and unaffected.
 */
export function proVoiceInputAvailable(env: Readonly<Record<string, string | undefined>>): boolean {
  return env.ALLOW_AUDIO_UPLOADS === 'true' || env.ALLOW_AUDIO_TRANSCRIPTION === 'true';
}
