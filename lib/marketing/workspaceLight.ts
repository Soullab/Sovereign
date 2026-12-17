/**
 * The marketing workspace's light: which of its two looks shows, and when.
 *
 * Dune (limestone, sand, bronze; code name 'atelier') by day; Noir (graphite,
 * midnight blue, copper; code name 'instrument') at dusk and night. Driven by the
 * local clock only: nothing about the person is read, stored on a server or inferred. A person may pin either look; the pin lives in
 * this browser's localStorage and nowhere else.
 *
 * Weekly and seasonal shifts are a later step and deliberately absent here.
 */

export type WorkspaceLook = 'atelier' | 'instrument';
export type LightPhase = 'dawn' | 'day' | 'dusk' | 'night';
export type LookPreference = 'auto' | WorkspaceLook;

export const LOOK_PREFERENCE_KEY = 'soullab_marketing_workspace_look';

export const LOOK_PREFERENCE_OPTIONS: ReadonlyArray<{ value: LookPreference; label: string; note: string }> = [
  { value: 'auto', label: 'Follows the day', note: 'Dune by day, Noir at dusk and night' },
  { value: 'atelier', label: 'Always Dune', note: 'Limestone, sand and bronze' },
  { value: 'instrument', label: 'Always Noir', note: 'Graphite, midnight and copper' },
];

/** Local hour (0–23) to the phase of the day. */
export function phaseForHour(hour: number): LightPhase {
  if (hour >= 5 && hour < 7) return 'dawn';
  if (hour >= 7 && hour < 18) return 'day';
  if (hour >= 18 && hour < 21) return 'dusk';
  return 'night';
}

export function lookForPhase(phase: LightPhase): WorkspaceLook {
  return phase === 'dusk' || phase === 'night' ? 'instrument' : 'atelier';
}

export function parsePreference(raw: string | null | undefined): LookPreference {
  return raw === 'atelier' || raw === 'instrument' ? raw : 'auto';
}

export type ResolvedLight = { look: WorkspaceLook; phase: LightPhase };

/**
 * The look and phase to show. A pinned look keeps the real phase when it belongs
 * to that look (so a pinned Instrument still shows dusk at dusk), and otherwise
 * uses that look's plain phase (day for Atelier, night for Instrument).
 */
export function resolveLight(preference: LookPreference, now: Date): ResolvedLight {
  const phase = phaseForHour(now.getHours());
  if (preference === 'auto') return { look: lookForPhase(phase), phase };
  if (preference === lookForPhase(phase)) return { look: preference, phase };
  return { look: preference, phase: preference === 'atelier' ? 'day' : 'night' };
}

export function sameLight(a: ResolvedLight, b: ResolvedLight): boolean {
  return a.look === b.look && a.phase === b.phase;
}
