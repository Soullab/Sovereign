'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  LOOK_PREFERENCE_KEY,
  parsePreference,
  resolveLight,
  sameLight,
  type LookPreference,
  type ResolvedLight,
} from '@/lib/marketing/workspaceLight';

/** How often the clock is looked at. The light itself changes only a few times a day. */
const CHECK_EVERY_MS = 60_000;

/** True while someone is typing or choosing: the light waits rather than shifting under them. */
function personIsMidTask(): boolean {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * The workspace's current look, from the local clock and this browser's pin.
 *
 * - The first paint after load uses the clock directly (`ready` turns on gentle
 *   transitions only after that, so opening the page never animates).
 * - While the page is open, a change of phase waits until nobody is typing.
 * - With reduced motion, the look never changes on its own during a visit; the next
 *   visit shows the new phase.
 * - A pin applies at once: it is the person's own act.
 */
export function useWorkspaceLight() {
  const [preference, setPreferenceState] = useState<LookPreference>('auto');
  const [light, setLight] = useState<ResolvedLight>({ look: 'atelier', phase: 'day' });
  const [ready, setReady] = useState(false);
  const prefRef = useRef<LookPreference>('auto');

  useEffect(() => {
    let stored: LookPreference = 'auto';
    try {
      stored = parsePreference(window.localStorage.getItem(LOOK_PREFERENCE_KEY));
    } catch {
      /* storage unavailable: follow the day */
    }
    prefRef.current = stored;
    setPreferenceState(stored);
    setLight(resolveLight(stored, new Date()));
    const frame = window.requestAnimationFrame(() => setReady(true));

    const timer = window.setInterval(() => {
      if (prefersReducedMotion() || personIsMidTask()) return;
      const next = resolveLight(prefRef.current, new Date());
      setLight((cur) => (sameLight(cur, next) ? cur : next));
    }, CHECK_EVERY_MS);

    return () => {
      window.cancelAnimationFrame(frame);
      window.clearInterval(timer);
    };
  }, []);

  const setPreference = useCallback((next: LookPreference) => {
    prefRef.current = next;
    setPreferenceState(next);
    setLight(resolveLight(next, new Date()));
    try {
      if (next === 'auto') window.localStorage.removeItem(LOOK_PREFERENCE_KEY);
      else window.localStorage.setItem(LOOK_PREFERENCE_KEY, next);
    } catch {
      /* storage unavailable: the pin lasts for this visit only */
    }
  }, []);

  return { light, preference, setPreference, ready };
}
