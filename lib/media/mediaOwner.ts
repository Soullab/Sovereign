/**
 * Media Studio ownership: whose projects a request may touch.
 *
 * Every media route scopes its queries by `practitioner_id`. That id must be the
 * practitioner record of the signed-in member making the request, resolved on the
 * server. It is never a constant and never taken from the request body.
 *
 * - No signed-in member → 401.
 * - Signed-in member with no active practitioner record → 403.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getCurrentPractitioner } from '@/lib/auth/getCurrentPractitioner';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';

export type MediaOwner =
  | { ok: true; memberId: string; practitionerId: string }
  | { ok: false; response: NextResponse };

export async function resolveMediaOwner(request: NextRequest): Promise<MediaOwner> {
  const identity = await getCurrentPractitioner(request);
  if (identity?.practitionerId) {
    return { ok: true, memberId: identity.memberId, practitionerId: identity.practitionerId };
  }

  const memberId = await getMemberIdFromRequest(request);
  if (!memberId) {
    return { ok: false, response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  }
  return {
    ok: false,
    response: NextResponse.json({ error: 'Media Studio is available to practitioners' }, { status: 403 }),
  };
}
