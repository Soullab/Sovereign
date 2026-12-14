/**
 * Client diagnostic telemetry receiver.
 *
 * Accepts fire-and-forget events from the browser when known broken states
 * are detected (redirect loops, voice pipeline boundaries). Strict event
 * allowlist — no arbitrary client claims. No PII beyond truncated UA.
 *
 * Dispatch:
 *   redirect_loop_detected  → onboarding_events (via trackOnboarding)
 *   voice_*                 → server console.log (docker logs), and
 *   voice_* / ios_voice_*   → voice_turn_events, content-free, signed-in member only, 30 days
 *                             (lib/voice/voiceTurnEvents.ts; founder direction 2026-12-13)
 *
 * Always returns 204 — telemetry never blocks user flow.
 */

import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const ALLOWED_EVENTS = new Set([
  'redirect_loop_detected',
  // Web voice path (Web Speech API lifecycle, in spec order)
  'voice_mic_granted',
  'voice_listening_started',
  'voice_audio_started',
  'voice_speech_started',
  'voice_transcribe_sent',
  'voice_transcribe_result',
  'voice_transcribe_error',
  'voice_recognition_ended',
  // Synthesized fallback signal — fires when listening_started arrived
  // but no transcribe_result followed within timeout (Android Chrome scope).
  'voice_silent_after_listening',
  // Observed Android Chrome failure mode: audio_started fires, speech_started
  // never does, recognition_ended — recognizer's VAD never triggered.
  'voice_audio_no_speech',
  // Stage 3 — Android Chrome voice fallback (MediaRecorder → local Whisper).
  'voice_capture_milestone',
  'voice_fallback_recording_started',
  'voice_fallback_transcribe_sent',
  'voice_fallback_transcribe_result',
  'voice_fallback_failed',
  // Native iOS voice path (@capacitor-community/speech-recognition)
  'ios_voice_permission_requested',
  'ios_voice_permission_granted',
  'ios_voice_permission_denied',
  'ios_voice_listening_started',
  'ios_voice_partial_result_received',
  'ios_voice_final_result_received',
  'ios_voice_result_empty',
  'ios_voice_error',
  'ios_voice_listening_stopped',
  // ── Capture-liveness witness (lib/voice/micLiveness.ts) ─────────────────
  // Fire when the capture path dies without the recognition object reporting
  // anything — the silent-death case the older vocabulary could not express.
  'voice_status_surfaced',
  'voice_transcript_salvaged',
  'voice_capture_lost',
  'voice_track_listeners_attached',
  // ── TTS playback witness (lib/voice/StreamingAudioQueue.ts) ─────────────
  // Capture had telemetry; playback had none. Without these a whole session
  // of "choppy, cut off, repeated the beginning" produces a silent log.
  'voice_playback_started',
  'voice_playback_interrupted',
  'voice_playback_retry',
  'voice_playback_resumed',
  'voice_playback_ended',
  'voice_playback_failed',
  // ── V5 commit / silence-timer boundary ─────────────────────────────────
  // lib/hooks/useVoiceInput.ts + components/voice/ContinuousConversation.tsx.
  // Distinguishes "the timer never armed" from "it armed and the interim was
  // not carried at fire time" — indistinguishable without these.
  'voice_result_interim',
  'voice_result_final',
  'voice_silence_timer_armed',
  'voice_silence_timer_fired',
  'voice_turn_commit_requested',
  'voice_turn_committed',
  'voice_result_after_commit',
  // Add Meeting Audio — listening posture telemetry. Aggregate signal only,
  // used to determine whether the native desktop meeting-app gap is real
  // before considering a companion app. Doctrine: participation before
  // infrastructure (see project_maia_ux_doctrine + project_add_meeting_audio_posture).
  'meeting_audio_unsupported',
  'meeting_audio_toggle_enabled',
  'meeting_audio_picker_cancelled',
  'meeting_audio_no_track',
  'meeting_audio_self_capture_blocked',
  'meeting_audio_blocked_feedback',
  // ── VOICE-CAPTURE-01B-OBS dispatch provenance ─────────────────────────
  // components/voice/ContinuousConversation.tsx. Distinguishes "the dedup
  // guard suppressed it" from "a second, unguarded send boundary dispatched
  // the same utterance" — the census found 8 onTranscript call sites and
  // only 1 behind the guards. Metadata is counts/booleans only.
  'voice_dedup_blocked',
  'voice_transcript_dispatched',
  // ── TURN-01 floor and pause witness ───────────────────────────────────
  // Emitted by the client since TURN-01 but never admitted here, so they were
  // silently dropped (telemetry-receiver-vocabulary test). They are the events
  // that show whether a pause was held or a member continued after one.
  'voice_partial_summary',
  'voice_turn_pause_continued',
  'voice_floor_held',
  'voice_explicit_yield',
  'voice_explicit_yield_ignored',
] as const);

type AllowedEvent = typeof ALLOWED_EVENTS extends Set<infer T> ? T : never;

interface ClientPayload {
  event: AllowedEvent;
  path?: string;
  /** Set by a Sanctuary surface: such an event is neither logged nor kept. */
  sanctuary?: boolean;
  metadata?: Record<string, string | number | boolean | null>;
}

export async function POST(req: NextRequest) {
  // Static export bypass for Capacitor builds
  if (process.env.CAPACITOR_BUILD === '1') {
    return new NextResponse(null, { status: 204 });
  }

  let payload: ClientPayload;
  try {
    payload = await req.json();
  } catch {
    return new NextResponse(null, { status: 204 });
  }

  if (!payload?.event || !ALLOWED_EVENTS.has(payload.event)) {
    return new NextResponse(null, { status: 204 });
  }

  const memberId = req.cookies.get('maia_member_id')?.value
    || req.headers.get('x-member-id')
    || null;

  // Truncate metadata to bounded sizes — defense in depth
  const safeMetadata: Record<string, string | number | boolean | null> = {};
  if (payload.metadata && typeof payload.metadata === 'object') {
    for (const [k, v] of Object.entries(payload.metadata)) {
      if (typeof k !== 'string' || k.length > 64) continue;
      if (v === null || typeof v === 'boolean' || typeof v === 'number') {
        safeMetadata[k] = v;
      } else if (typeof v === 'string') {
        safeMetadata[k] = v.slice(0, 200);
      }
    }
  }

  if (payload.event === 'redirect_loop_detected') {
    try {
      const { trackOnboarding } = await import('@/lib/onboarding/telemetry');
      trackOnboarding({
        event: 'redirect_loop_detected',
        memberId,
        path: typeof payload.path === 'string' ? payload.path.slice(0, 80) : null,
        metadata: safeMetadata,
      });
    } catch {
      // never throw from telemetry
    }
  } else {
    // Sanctuary keeps only a timestamp and duration (canon), so a voice event marked as
    // Sanctuary is neither logged nor kept (security review 2026-12-14).
    const meta = payload.metadata && typeof payload.metadata === 'object' ? payload.metadata as Record<string, unknown> : {};
    if (payload.sanctuary === true || meta.sanctuary === true || meta.conversationalSpace === 'sanctuary') {
      return new NextResponse(null, { status: 204 });
    }
    const isVoice = payload.event.startsWith('voice_') || payload.event.startsWith('ios_voice_');
    let verifiedMemberId: string | null = null;
    let voiceTurnEvents: typeof import('@/lib/voice/voiceTurnEvents') | null = null;
    if (isVoice) {
      try {
        const [{ getMemberIdIfAuthenticated }, voiceModule] = await Promise.all([
          import('@/lib/auth/session'), import('@/lib/voice/voiceTurnEvents'),
        ]);
        voiceTurnEvents = voiceModule;
        verifiedMemberId = await getMemberIdIfAuthenticated().catch(() => null);
      } catch {
        // never throw from telemetry
      }
    }
    // Server-side log (visible via `docker logs maia-sovereign`): the verified member or none,
    // never the caller's claim; voice metadata is logged content-free, as it is kept.
    console.log('[client-telemetry]', JSON.stringify({
      event: payload.event,
      member_id: isVoice ? verifiedMemberId : null,
      path: typeof payload.path === 'string' ? payload.path.slice(0, 80) : null,
      metadata: isVoice && voiceTurnEvents ? voiceTurnEvents.contentFreeMetadata(payload.metadata) : safeMetadata,
      ts: new Date().toISOString(),
    }));
    // A container swap discards that log, so speak-mode events are also kept, content-free,
    // for a session-verified member only (recordVoiceTurnEvent skips a null member).
    if (isVoice && voiceTurnEvents && verifiedMemberId) {
      try {
        const { query } = await import('@/lib/db/postgres');
        await voiceTurnEvents.recordVoiceTurnEvent(query, {
          event: payload.event,
          memberId: verifiedMemberId,
          userAgent: req.headers.get('user-agent'),
          metadata: payload.metadata,
        });
      } catch {
        // never throw from telemetry
      }
    }
  }

  return new NextResponse(null, { status: 204 });
}
