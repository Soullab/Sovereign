'use client';
/* Restricted iframe presentation of the accepted Emergence Home (#1875, 2026-12-05).
   Same model as FieldV3Shell: the sandbox has an opaque origin, no forms, no top-level
   navigation and no device permissions. The iframe holds no routes; it names a slot, and
   only this parent turns an audited slot into a navigation. Destination routes apply
   their own admission, identity and consent checks. */
import { useEffect, useMemo, useRef } from 'react';
import { EMERGENCE_FIELD_HTML } from './emergenceFieldTemplate';

const routes = {
  // Home opens the explicit MAIA encounter route, never bare /maia (routeContract test).
  maia: '/maia/encounter?from=home',
  // Continue goes to Writer's Studio, which verifies the Work before opening it.
  continue: '/writers-studio?from=house',
  journal: '/journal?from=house',
  dream: '/dream?from=house',
  astrology: '/astrology?from=house',
  practices: '/practices',
  relationships: '/relationships?from=house',
  library: '/library?from=house',
  community: '/commons?from=house',
  explore: '/house',
  arrange: '/house',
  'my-studios': '/house',
} as const;
type Slot = keyof typeof routes;

export type EmergenceStudio = { key: string; label: string; href: string };
type Props = { firstName: string; work: string | null; studios: EmergenceStudio[]; nonce: string };

function scriptValue(value: unknown): string {
  // Member text (name, Work title) must not break out of the script literal.
  return JSON.stringify(value).replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

/** A studio href is server-built from the catalog or a Pro room grant; accept only same-site paths. */
function safePath(href: string): string | null {
  return typeof href === 'string' && href.startsWith('/') && !href.startsWith('//') && !href.includes('\\') ? href : null;
}

export function resolveEmergenceSlot(slot: unknown, studios: readonly EmergenceStudio[]): string | null {
  if (typeof slot !== 'string') return null;
  if (Object.prototype.hasOwnProperty.call(routes, slot)) return routes[slot as Slot];
  if (slot.startsWith('studio:')) {
    const studio = studios.find((s) => s.key === slot.slice(7));
    return studio ? safePath(studio.href) : null;
  }
  return null;
}

export function EmergenceFieldShell(props: Props) {
  const iframe = useRef<HTMLIFrameElement | null>(null);
  const fixture = useMemo(() => ({
    firstName: props.firstName,
    work: props.work,
    // Only keys and labels enter the iframe; hrefs stay in the parent.
    studios: props.studios.map(({ key, label }) => ({ key, label })),
    nonce: props.nonce,
  }), [props.firstName, props.work, props.studios, props.nonce]);
  const srcDoc = useMemo(
    () => EMERGENCE_FIELD_HTML.replace('/*__FIXTURE__*/null', () => scriptValue(fixture)),
    [fixture],
  );
  useEffect(() => {
    const handler = (event: MessageEvent) => {
      if (event.source !== iframe.current?.contentWindow || event.origin !== 'null') return;
      const data = event.data;
      if (!data || data.schema !== 'soullab.field.iframe-intent.v1' || data.nonce !== props.nonce) return;
      const target = resolveEmergenceSlot(data.slot, props.studios);
      if (target) window.location.assign(target);
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [props.nonce, props.studios]);
  return <main aria-label="Soullab Home" style={{ margin: 0, padding: 0, width: '100%', height: '100dvh', background: '#100d0a' }}>
    <iframe ref={iframe} title="Your Soullab Home" srcDoc={srcDoc}
      sandbox="allow-scripts" referrerPolicy="no-referrer"
      style={{ display: 'block', width: '100%', height: '100%', border: 0 }} />
  </main>;
}
