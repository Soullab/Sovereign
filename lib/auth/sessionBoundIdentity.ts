import type { NextRequest } from 'next/server';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';

/**
 * Session-bound member identity for routes that still receive a `userId` in the
 * request body (#1819).
 *
 * ⛔ NOT a new auth authority. The single authority remains
 * `getMemberIdFromRequest` (maia_session cookie or x-session-token header, both
 * checked against `auth_sessions`). This module only applies the AUTH-01-D rule
 * from `app/api/sovereign/app/maia/route.ts` to the body field:
 *
 *   · member identity comes only from the verified session;
 *   · a body `userId` is a claim — it never selects a member;
 *   · a claim that names a different member than the verified session is
 *     refused (`identity_mismatch`), never silently re-pointed;
 *   · no verified session ⇒ no member (guest), whatever the body says.
 */

export type SessionBoundIdentity =
  | { ok: true; memberId: string | null }
  | { ok: false; reason: 'identity_mismatch' };

function isGuestMarker(claim: string): boolean {
  return claim === '' || claim === 'guest' || claim.startsWith('anon:');
}

/** Pure decision: the verified session id against the body claim. */
export function bindClaimToSession(
  verifiedMemberId: string | null,
  claimedUserId: unknown,
): SessionBoundIdentity {
  const claim = typeof claimedUserId === 'string' ? claimedUserId.trim() : '';
  if (verifiedMemberId && !isGuestMarker(claim) && claim !== verifiedMemberId) {
    return { ok: false, reason: 'identity_mismatch' };
  }
  return { ok: true, memberId: verifiedMemberId };
}

/** Resolve the member for this request from its verified session only. */
export async function resolveSessionBoundIdentity(
  req: NextRequest,
  claimedUserId: unknown,
): Promise<SessionBoundIdentity> {
  const verifiedMemberId = await getMemberIdFromRequest(req);
  return bindClaimToSession(verifiedMemberId, claimedUserId);
}
