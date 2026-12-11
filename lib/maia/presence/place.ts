/**
 * MAIA place context — facts-only room orientation.
 *
 * A "place" is a declarative fact about where the member currently is in the
 * house. It is the ONLY room signal MAIA ever receives, and it travels ONLY
 * on a conversation request the member intentionally sends (it rides the
 * message POST body — there is no other transmission channel).
 *
 * Constitutionally forbidden here and everywhere in this layer:
 * dwell time, click history, scroll position, inferred emotional state,
 * inferred goals, unseen form contents, passive behavioral telemetry.
 * MAIA may say "You are in the Decisions room." She may never say
 * "You seem uncertain about this decision" from place data.
 *
 * The registry below is the single source of truth for governed rooms —
 * the rooms where the global MAIA handle appears and whose facts MAIA may
 * receive. Purposes are authored copy, consistent with the authored map in
 * lib/sovereign/platformKnowledge.ts (which stays the source of truth for
 * what MAIA says ABOUT rooms; this registry only names where the member IS).
 */

export interface MaiaPlaceContext {
  placeId: string;
  placeName: string;
  route: string;
  purpose?: string;
  objectType?: string;
  objectId?: string;
}

export interface GoverendRoom {
  placeId: string;
  placeName: string;
  /** Route prefix that identifies this room (longest match wins). */
  routePrefix: string;
  purpose: string;
  /**
   * When the quiet MAIA handle is ADVERTISED in this room. Eligibility and
   * affordance are deliberately separate concepts:
   *
   *   - being a governed room  → MAIA may be hosted here (permission)
   *   - handleVisibility       → MAIA is offered unprompted here (experience)
   *
   * 'room'   — the whole room advertises the handle (default).
   * 'none'   — the room NEVER advertises the House handle, in any state. It
   *            remains a governed room: MAIA may be hosted, and place facts
   *            still travel on a message the member intentionally sends. This
   *            is for rooms that own their own MAIA threshold, where a second,
   *            always-available relationship grammar would compete with it.
   *            Founder ruling 2026-09-06 (Journal): *House MAIA availability
   *            does not imply an ambient MAIA affordance in every room.*
   * 'object' — only while the member has a specific object open. A room-level
   *            surface (an index or feed) has no particular referent, so an
   *            unprompted handle there would say "MAIA is generally present
   *            in this room" rather than "bring THIS thing into conversation".
   *            The member can still reach MAIA from such a surface through an
   *            explicit in-room gesture (openMaiaWith) — this governs only
   *            what the room offers on its own.
   */
  handleVisibility?: 'room' | 'none' | 'object';
}

/**
 * Governed member rooms. Longest routePrefix wins when several match.
 * NOT listed (deliberately):
 * - `/now-what/*` — INTENTIONAL, GOVERNED isolation (Kelly Ruling 3,
 *   2026-07-17): no general member MAIA memory inside Now What?, no Now What?
 *   material outside its container. The future relationship model (whose MAIA
 *   is present in a practitioner-created environment, and whose continuity
 *   governs it) is a separate constitutional question — see
 *   docs/architecture/NOW_WHAT_MAIA_RELATIONSHIP_QUESTION_2026-07-17.md.
 *   Do not add these routes without that ruling.
 * - public/marketing/auth/onboarding surfaces — no member relationship there
 * - practitioner admin surfaces (labtools, stellium, founder) — not member rooms
 */
export const GOVERNED_ROOMS: readonly GoverendRoom[] = [
  { placeId: 'maia', placeName: 'MAIA', routePrefix: '/maia', purpose: 'The main conversation — the hallway of the house.' },
  // Journal owns its own MAIA threshold: `Reflect with MAIA` is offered only
  // on a KEPT entry. Founder ruling 2026-09-27 superseded the earlier one-shot
  // reflection law: once explicitly invited, MAIA may stay in a continuous but
  // transient Journal encounter until the member chooses to stop. The ambient
  // House handle remains suppressed because it would bypass that threshold
  // before Keep and create a second relationship grammar after Keep. Suppressed
  // throughout /journal, not merely on arrival (founder rulings 2026-09-06 + 09-27).
  { placeId: 'journal', placeName: 'Journal', routePrefix: '/journal', purpose: 'A private room for writing and reflection.', handleVisibility: 'none' },
  { placeId: 'ideas', placeName: 'Ideas', routePrefix: '/maia/ideas', purpose: 'A room for capturing and developing emerging thoughts.' },
  { placeId: 'moments', placeName: 'Marked Moments', routePrefix: '/maia/moments', purpose: 'The moments this member chose to keep from conversation.' },
  { placeId: 'anchor-history', placeName: 'Daily Anchors', routePrefix: '/maia/anchor', purpose: 'The member\'s daily anchors and their history.' },
  { placeId: 'guides', placeName: 'Guides', routePrefix: '/guides', purpose: 'Written guides and videos about how this place works.' },
  // Reflections is a MAIA-capable place, but only ONE kept reflection open on
  // screen gives "discuss this" a referent — see handleVisibility above. The
  // feed stays quiet (founder ruling 2026-09-04); whether MAIA should be
  // generally present across Reflections is a broader product question this
  // repair does not settle.
  { placeId: 'reflections', placeName: 'Reflections', routePrefix: '/reflections', purpose: 'The reflections this member chose to keep, and where they reopen one.', handleVisibility: 'object' },
  { placeId: 'studio', placeName: 'Studio', routePrefix: '/studio', purpose: 'A workspace where practitioners develop their practice, programs, and projects.' },
  { placeId: 'decisions', placeName: 'Decisions', routePrefix: '/studio/decisions', purpose: 'A room for naming and reflecting on decisions.' },
  { placeId: 'changes', placeName: 'Changes', routePrefix: '/studio/changes', purpose: 'A room for noticing and reflecting on transitions over time.' },
  { placeId: 'session-room', placeName: 'Session Room', routePrefix: '/studio/session-room', purpose: 'A live room for one-to-one sessions.' },
  { placeId: 'encounters', placeName: 'Encounters', routePrefix: '/studio/encounters', purpose: 'Records of live session encounters.' },
  { placeId: 'soul-portrait', placeName: 'Soul Portrait', routePrefix: '/soul-portrait', purpose: 'A member\'s soul portrait, offered individually with consent.' },
  // LISTEN-57 review-only: MAIA may be deliberately invited in this authenticated room.
  // This grants no microphone, automatic music, media entitlement or source rights.
  { placeId: 'listen', placeName: 'Listening Room', routePrefix: '/listen', purpose: 'Member-chosen listening and focus journeys.' },
  // The Home owns its MAIA threshold: the Emergence Home's own MAIA bar (and the classic House's
  // MAIA link). Founder decision 2026-12-11 (#1875, Jury A1): no second, ambient handle on top of it.
  { placeId: 'home', placeName: 'Home', routePrefix: '/home', purpose: 'The member landing threshold.', handleVisibility: 'none' },
  // Divination owns its own MAIA threshold: `Ask MAIA` on an Atlas symbol or
  // aspect, after the member reads and edits what MAIA will receive. Founder
  // ruling 2026-11-25: governed so that gesture opens MAIA over the page in the
  // same field, never the ambient House handle (same grammar as Journal). Only
  // the place facts travel, and only on a message the member chooses to send.
  { placeId: 'divination', placeName: 'Divination', routePrefix: '/oracle', purpose: 'A room for meeting a question through symbolic practice and study.', handleVisibility: 'none' },
] as const;

/** Full conversation surfaces — the handle/sheet is suppressed here (the page IS the relationship surface). */
export const FULL_CONVERSATION_ROUTES = ['/maia', '/maia/encounter', '/studio/maia', '/field/talk'] as const;

/** Resolve the governed room for a pathname, or null when the route is not governed. Longest prefix wins. */
export function resolveGovernedRoom(pathname: string): GoverendRoom | null {
  if (!pathname) return null;
  let best: GoverendRoom | null = null;
  for (const room of GOVERNED_ROOMS) {
    if (pathname === room.routePrefix || pathname.startsWith(room.routePrefix + '/')) {
      if (!best || room.routePrefix.length > best.routePrefix.length) best = room;
    }
  }
  return best;
}

/** True when the pathname is a full conversation surface (suppress handle/sheet). */
export function isFullConversationRoute(pathname: string): boolean {
  return FULL_CONVERSATION_ROUTES.some(r => pathname === r);
}

/**
 * Whether the quiet MAIA handle should be OFFERED here — an experiential
 * decision, distinct from whether MAIA may be hosted here at all (that is
 * governed-room membership plus the runtime member/session gate, resolved in
 * MaiaPresence). A room can be fully MAIA-capable and still not advertise.
 *
 * Never widens eligibility: an ungoverned route or a full conversation surface
 * is false regardless of what place is registered.
 */
export function isMaiaHandleVisible(pathname: string, place: MaiaPlaceContext | null): boolean {
  const room = resolveGovernedRoom(pathname);
  if (!room) return false;
  if (isFullConversationRoute(pathname)) return false;
  if (room.handleVisibility === 'none') return false;
  if (room.handleVisibility === 'object') {
    return Boolean(place?.objectType && place?.objectId);
  }
  return true;
}

/** Derive a facts-only place context from a pathname via the registry. */
export function placeFromPathname(pathname: string): MaiaPlaceContext | null {
  const room = resolveGovernedRoom(pathname);
  if (!room) return null;
  return {
    placeId: room.placeId,
    placeName: room.placeName,
    route: pathname,
    purpose: room.purpose,
  };
}

// ─── Server-side validation + prompt rendering ────────────────────────────────

const MAX_FIELD = 200;

/**
 * Validate an incoming `place` object from the request body. Returns a
 * sanitized copy or null. Strict allowlist of fields; everything else is
 * dropped. Never throws — an invalid place simply yields no place context.
 */
export function validatePlaceContext(raw: unknown): MaiaPlaceContext | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  const str = (v: unknown): string | undefined =>
    typeof v === 'string' && v.trim().length > 0 && v.length <= MAX_FIELD ? v.trim() : undefined;

  const placeId = str(p.placeId);
  const placeName = str(p.placeName);
  const route = str(p.route);
  if (!placeId || !placeName || !route) return null;
  if (!route.startsWith('/')) return null;

  return {
    placeId,
    placeName,
    route,
    purpose: str(p.purpose),
    objectType: str(p.objectType),
    objectId: str(p.objectId),
  };
}

/**
 * Render the PLACE prompt block. Present-tense orientation only — explicitly
 * instructs MAIA not to infer why the member is there.
 */
export function buildPlaceAddendum(place: MaiaPlaceContext): string {
  const lines = [
    `🚪 PLACE — where the member currently is (facts only)`,
    ``,
    `The member is currently in: ${place.placeName} (${place.route}).`,
  ];
  if (place.purpose) lines.push(`This room's purpose: ${place.purpose}`);
  if (place.objectType && place.objectId) {
    lines.push(`They have a specific ${place.objectType} open (id: ${place.objectId}). You know only that it is open — not its contents.`);
  }
  lines.push(
    ``,
    `You may use this to answer grounded questions about where they are and how rooms relate. You do NOT know why they entered this room, how long they have been here, or what they have done here — never infer or imply any of that. Do not mention the room unprompted; respond to what the member actually says.`,
  );
  return lines.join('\n');
}
