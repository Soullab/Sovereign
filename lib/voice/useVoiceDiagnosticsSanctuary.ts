import { useEffect } from 'react';
import { setVoiceDiagnosticsSanctuary } from '@/lib/voice/voiceDiagnostics';

/**
 * Keeps the voice-diagnostics gate in step with a conversation's Sanctuary state.
 *
 * Set during render, not only in an effect: React runs child effects before parent effects,
 * so a voice child logging on mount, or on the render that turns Sanctuary on, would
 * otherwise send before the parent's effect had closed the gate.
 */
export function useVoiceDiagnosticsSanctuary(isSanctuary: boolean): void {
  setVoiceDiagnosticsSanctuary(isSanctuary);
  // Re-stated after mount for StrictMode, which runs the cleanup below once without re-rendering.
  useEffect(() => { setVoiceDiagnosticsSanctuary(isSanctuary); }, [isSanctuary]);
  // Unmount only, never on a change: a cleanup here on each change would reopen the gate
  // between the render that turns Sanctuary on and the child effects that follow it.
  // With no conversation mounted, the saved setting decides.
  useEffect(() => () => setVoiceDiagnosticsSanctuary(null), []);
}
