/**
 * Team Library authority ladder (WU-1, Soullab/Sovereign#2422).
 *
 * Authority states are HUMAN declarations. Nothing in the Team Library infers, proposes
 * or sets a state from document content: an imported document always starts as
 * 'working', whatever its text claims about itself.
 *
 * Founder-only states: 'foundational', 'current' and 'superseded' declare what Soullab
 * has decided. Only a founder may set them, or move a source out of them (founder rulings, #2422). WU-1 routes are
 * founder-only anyway; this rule is kept here so WU-2's team role cannot widen it by
 * accident.
 */

export const AUTHORITY_STATES = [
  'foundational',
  'current',
  'working',
  'exploratory',
  'historical',
  'superseded',
] as const;

export type AuthorityState = (typeof AUTHORITY_STATES)[number];

export const DEFAULT_AUTHORITY_STATE: AuthorityState = 'working';

export const FOUNDER_ONLY_STATES: ReadonlySet<AuthorityState> = new Set<AuthorityState>([
  'foundational',
  'current',
  'superseded',
]);

export function isAuthorityState(value: unknown): value is AuthorityState {
  return typeof value === 'string' && (AUTHORITY_STATES as readonly string[]).includes(value);
}

export type AuthorityChangeRefusal =
  | 'invalid_state'
  | 'not_permitted'
  | 'successor_required'
  | 'successor_not_allowed'
  | 'successor_is_self'
  | 'successor_missing'
  | 'successor_superseded';

export interface AuthorityChangeRequest {
  /** The admin role of the acting session. */
  actorRole: string;
  sourceId: string;
  /** The source's state now: leaving a founder-only state is a founder act too. */
  currentState?: string | null;
  nextState: unknown;
  supersededById?: string | null;
  /** The successor row, when one was named and found; null when named but not found. */
  successor?: { id: string; authority_state: string } | null;
}

/**
 * Decide whether an authority change may proceed. Pure: it reads nothing and writes
 * nothing, so every rule is testable on its own.
 */
export function checkAuthorityChange(
  req: AuthorityChangeRequest,
): { ok: true; state: AuthorityState; supersededById: string | null } | { ok: false; reason: AuthorityChangeRefusal } {
  if (!isAuthorityState(req.nextState)) return { ok: false, reason: 'invalid_state' };
  const state = req.nextState;

  const leavingFounderState = isAuthorityState(req.currentState) && FOUNDER_ONLY_STATES.has(req.currentState);
  if ((FOUNDER_ONLY_STATES.has(state) || leavingFounderState) && req.actorRole !== 'founder') {
    return { ok: false, reason: 'not_permitted' };
  }

  const named = req.supersededById ?? null;
  if (state !== 'superseded') {
    if (named) return { ok: false, reason: 'successor_not_allowed' };
    return { ok: true, state, supersededById: null };
  }

  if (!named) return { ok: false, reason: 'successor_required' };
  if (named === req.sourceId) return { ok: false, reason: 'successor_is_self' };
  if (!req.successor) return { ok: false, reason: 'successor_missing' };
  if (req.successor.authority_state === 'superseded') {
    return { ok: false, reason: 'successor_superseded' };
  }
  return { ok: true, state, supersededById: named };
}
