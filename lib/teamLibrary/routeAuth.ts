/**
 * Shared access decision for the Team Library pilot routes (MKA-10).
 *
 * Same contract as the WU-1/WU-2 routes: individually signed-in people only (the shared
 * admin password is refused), 404 for everyone while TEAM_LIBRARY_ENABLED is off, readers are
 * the founder and admin_support, and founder-only acts answer 403 to anyone else.
 */
import { NextRequest, NextResponse } from 'next/server';

import { adminUnauthorized, checkAdminAuth } from '@/lib/admin/adminAuth';

import { TEAM_LIBRARY_AUDIENCE } from './audience';
import { teamLibraryEnabled } from './flag';
import { canReadTeamLibrary } from './readers';

export const NO_STORE = { 'Cache-Control': 'no-store' };
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

export function notFound() {
  return json({ error: 'Not found' }, 404);
}

export interface Who {
  memberId: string;
  role: string;
  isFounder: boolean;
}

/** Returns the signed-in person, or the response to send instead. */
export async function teamLibraryAccess(req: NextRequest, need: 'read' | 'founder'): Promise<Who | NextResponse> {
  if (!teamLibraryEnabled()) return notFound();
  const auth = await checkAdminAuth(req, TEAM_LIBRARY_AUDIENCE);
  if (!auth.authed) {
    const res = adminUnauthorized();
    res.headers.set('Cache-Control', 'no-store');
    return res;
  }
  if (auth.via !== 'member' || !auth.memberId) {
    return json({ error: 'The Team Library requires an individual sign-in; the shared admin password is not accepted.' }, 403);
  }
  if (!canReadTeamLibrary(auth.role)) return json({ error: 'The Team Library is open to the founder and the Soullab team.' }, 403);
  const isFounder = auth.role === 'founder';
  if (need === 'founder' && !isFounder) return json({ error: 'Only the founder can do this in the Team Library.' }, 403);
  return { memberId: auth.memberId, role: auth.role, isFounder };
}
