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
  // It carries no text until secure first-message transfer qualifies (U2–U5, #1819).
  maia: '/maia/encounter?from=home',
  // Explore opens the full House. Arrange opens it with Arrange my House already open (the House reads the flag once).
  explore: '/house',
  arrange: '/house?arrange=1',
  'my-studios': '/house',
} as const;
type Slot = keyof typeof routes;

/** A place the server listed for this member: its catalog or Pro-room key, label and href.
 *  `terms` are the catalog's own search words for the place (never member data). */
export type EmergencePlace = { key: string; label: string; href: string; terms?: readonly string[] };
/** The member's most recent declared Work, with the server-built Writer's Studio address. */
export type EmergenceWork = { title: string; href: string };
/** `skyOpens`: the astrology room admits this member (the same check proxy.ts applies). */
export type EmergenceDoors = { here: readonly EmergencePlace[]; studios: readonly EmergencePlace[]; work: EmergenceWork | null; skyOpens: boolean };
type Props = { firstName: string; work: EmergenceWork | null; here: EmergencePlace[]; studios: EmergencePlace[]; skyOpens: boolean; nonce: string };

// The sky line in the footer opens the member's astrology, for a member the room admits.
const SKY_ROUTE = '/astrology?from=house';

function scriptValue(value: unknown): string {
  // Member text (name, Work title) must not break out of the script literal.
  return JSON.stringify(value).replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

/** Hrefs are server-built from the catalog, a Pro room grant or the member's own Work; accept only same-site paths. */
function safePath(href: unknown): string | null {
  return typeof href === 'string' && href.startsWith('/') && !href.startsWith('//') && !href.includes('\\') ? href : null;
}

function listed(places: readonly EmergencePlace[], key: string): string | null {
  const place = places.find((p) => p.key === key);
  return place ? safePath(place.href) : null;
}

export function resolveEmergenceSlot(slot: unknown, doors: EmergenceDoors): string | null {
  if (typeof slot !== 'string') return null;
  if (Object.prototype.hasOwnProperty.call(routes, slot)) return routes[slot as Slot];
  if (slot === 'astrology') return doors.skyOpens ? SKY_ROUTE : null;
  if (slot === 'continue') return doors.work ? safePath(doors.work.href) : null;
  if (slot.startsWith('here:')) return listed(doors.here, slot.slice(5));
  if (slot.startsWith('studio:')) return listed(doors.studios, slot.slice(7));
  return null;
}

export function EmergenceFieldShell(props: Props) {
  const iframe = useRef<HTMLIFrameElement | null>(null);
  const fixture = useMemo(() => ({
    firstName: props.firstName,
    work: props.work ? props.work.title : null,
    // Only keys, labels and catalog search words enter the iframe; hrefs and ids stay in the parent.
    here: props.here.map(({ key, label, terms }) => ({ key, label, terms: terms ? [...terms] : [] })),
    studios: props.studios.map(({ key, label }) => ({ key, label })),
    skyOpens: props.skyOpens,
    nonce: props.nonce,
  }), [props.firstName, props.work, props.here, props.studios, props.skyOpens, props.nonce]);
  const srcDoc = useMemo(
    () => EMERGENCE_FIELD_HTML.replace('/*__FIXTURE__*/null', () => scriptValue(fixture)),
    [fixture],
  );
  useEffect(() => {
    const doors: EmergenceDoors = { here: props.here, studios: props.studios, work: props.work, skyOpens: props.skyOpens };
    const handler = (event: MessageEvent) => {
      if (event.source !== iframe.current?.contentWindow || event.origin !== 'null') return;
      const data = event.data;
      if (!data || data.schema !== 'soullab.field.iframe-intent.v1' || data.nonce !== props.nonce) return;
      const target = resolveEmergenceSlot(data.slot, doors);
      if (target) window.location.assign(target);
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [props.nonce, props.here, props.studios, props.work, props.skyOpens]);
  return <main aria-label="Soullab Home" style={{ margin: 0, padding: 0, width: '100%', height: '100dvh', background: '#100d0a' }}>
    <iframe ref={iframe} title="Your Soullab Home" srcDoc={srcDoc}
      sandbox="allow-scripts" referrerPolicy="no-referrer"
      style={{ display: 'block', width: '100%', height: '100%', border: 0 }} />
  </main>;
}
