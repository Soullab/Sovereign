/**
 * Mic tap outcomes — what a member is told when tapping Speak did not lead to
 * a live microphone.
 *
 * Context: OracleConversation shows "Preparing to listen…" after a tap and
 * leaves that state only on a live mic or an event that says why not. Until
 * this module existed, several exits in ContinuousConversation ended a tap
 * silently (guard refusals, start errors swallowed behind a fire-and-forget
 * handle, the 2 s arming timeout setting an error inside an sr-only
 * component). The member saw "Still preparing…" indefinitely.
 *
 * Founder ruling 2026-08-13 is preserved: nothing here is driven by elapsed
 * time in the parent. Every status below is emitted by a real event.
 *
 * - `info`  → the tap did not START activation (not a failure). The parent
 *             shows "Tap to Speak" again with the reason.
 * - `warning` → activation was attempted and ended without a live mic.
 *             The parent shows "Tap to try again" with the reason.
 */

export type MicTapStatus = {
  level: 'info' | 'warning';
  cause: string;
  userMessage: string;
  recoverable: true;
};

/** A tap the restart policy or authority guard declined to act on. */
export function tapNotStartedStatus(reason: string | undefined | null): MicTapStatus {
  const r = String(reason || 'unknown');
  const lower = r.toLowerCase();
  let userMessage = "MAIA isn't ready to listen yet. Tap again in a moment.";
  if (lower.includes('speaking')) {
    userMessage = 'MAIA is still speaking. Tap again when she finishes.';
  } else if (lower.includes('processing')) {
    userMessage = 'MAIA is still thinking. Tap again in a moment.';
  }
  return { level: 'info', cause: `MIC_TAP_NOT_STARTED_${r}`, userMessage, recoverable: true };
}

/** Wording for a start attempt that threw. Codes come from ContinuousConversation. */
export function startFailureMessage(code: string | undefined | null): string {
  switch (code) {
    case 'MICROPHONE_UNAVAILABLE':
      return 'Microphone access failed. Allow this site to use the microphone, then tap to try again.';
    case 'VOICE_UNAVAILABLE':
      return "Voice input isn't available in this browser. You can type, or tap to try again.";
    default:
      return 'The microphone did not start. Tap to try again.';
  }
}
