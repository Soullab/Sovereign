import type { NextRequest } from 'next/server';
import { checkAdminAuth, type AdminRole } from '@/lib/admin/adminAuth';

/**
 * Shared admin gate for the monitoring surface (/admin/* dashboards and their APIs).
 *
 * Two ways in, in this order:
 *   1. The shared password in LABTOOLS_ADMIN_PASSWORD, presented via the `x-admin-password`
 *      header (or `Authorization: Bearer <pw>`). Checked first, without a DB lookup, exactly as
 *      before. Fails closed when the env var is unset.
 *   2. A VERIFIED member session (x-session-token header or the maia_session cookie) whose
 *      member holds a founder-equivalent admin_role. Delegated to checkAdminAuth()
 *      (lib/admin/adminAuth.ts), the gate the rest of /admin already uses: the session must be
 *      unexpired and unrevoked, a bare x-member-id is never trusted, and every attempt is
 *      written to admin_access_log.
 *
 * Why (2) exists: the dashboards' client sends the password only when it has been typed into
 * this browser (adminFetch -> localStorage). A founder signed in with their own admin session
 * got 401 on Security, Opus Pulse, Agent Monitor and Command Center although the pages
 * themselves loaded. Observed in production on fc1dadb76, 2026-11-30.
 *
 * Role scope: the password grants founder-equivalent access, so the session path admits only
 * the founder-equivalent roles below. It does not widen these routes to every admin_role
 * (tester, operations, practitioner_admin), which checkAdminAuth's default would.
 *
 * ASYNC: callers MUST `await` this. `!isAdminRequest(req)` without await is `!Promise` -> false
 * -> the request would pass. A static guard test
 * (app/api/admin/__tests__/isAdminRequest-session.test.ts) refuses any un-awaited call site.
 */
export const SESSION_ADMIN_ROLES: AdminRole[] = ['founder', 'cto'];

export function isAdminPasswordRequest(req: NextRequest): boolean {
  const adminPassword = process.env.LABTOOLS_ADMIN_PASSWORD;
  if (!adminPassword) return false;

  const authHeader = req.headers.get('x-admin-password') ?? req.headers.get('authorization');
  if (!authHeader) return false;

  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : authHeader;
  return token === adminPassword;
}

export async function isAdminRequest(req: NextRequest): Promise<boolean> {
  if (isAdminPasswordRequest(req)) return true;

  // Only consult the session store when the request carries a session token at all, so an
  // anonymous request still costs no DB round-trip.
  const hasSessionToken =
    !!req.headers.get('x-session-token') || !!req.cookies?.get('maia_session')?.value;
  if (!hasSessionToken) return false;

  const result = await checkAdminAuth(req, SESSION_ADMIN_ROLES);
  return result.authed;
}
