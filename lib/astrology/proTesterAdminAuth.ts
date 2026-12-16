/**
 * ASTRO-PRO-04 (#1893) — who may open and close Astrology Studio tester access.
 *
 * Reading the standings: any admin who can read the Beta Testers roster.
 * Writing (lookup, grant, revoke): the founder only. "Founder" means the
 * member id proven by a verified session (checkAdminAuth path 1) equals
 * ASTRO_PRO_FOUNDER_MEMBER_ID, which must be a valid UUID. Being an admin is
 * not enough. The shared admin password carries no member id, so it can read
 * but never write. Anything unclear fails closed.
 */
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { checkAdminAuth, adminUnauthorized } from '@/lib/admin/adminAuth';

export const PRO_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function validFounderId(): string | null {
  const id = process.env.ASTRO_PRO_FOUNDER_MEMBER_ID;
  return typeof id === 'string' && PRO_UUID.test(id) ? id : null;
}

export type ProAdminGate =
  | { ok: true; founderMemberId: string | null }
  | { ok: false; response: NextResponse };

/** Admin gate for reading. `founderMemberId` is set only when the caller is the verified founder. */
export async function requireProAdmin(req: NextRequest): Promise<ProAdminGate> {
  const auth = await checkAdminAuth(req);
  if (!auth.authed) return { ok: false, response: adminUnauthorized() };
  const founder = validFounderId();
  const isFounder =
    founder !== null && auth.via === 'member' && typeof auth.memberId === 'string' && auth.memberId === founder;
  return { ok: true, founderMemberId: isFounder ? founder : null };
}

/** Founder gate for writing. 401 when not an admin at all, 403 when an admin but not the founder. */
export async function requireProFounder(
  req: NextRequest,
): Promise<{ ok: true; founderMemberId: string } | { ok: false; response: NextResponse }> {
  const gate = await requireProAdmin(req);
  if (!gate.ok) return gate;
  if (!gate.founderMemberId) {
    return { ok: false, response: NextResponse.json({ error: 'Founder only' }, { status: 403 }) };
  }
  return { ok: true, founderMemberId: gate.founderMemberId };
}
