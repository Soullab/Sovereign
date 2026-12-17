import { NextRequest, NextResponse } from 'next/server';
import { checkAdminAuth, adminUnauthorized } from '@/lib/admin/adminAuth';
import { MARKETING_WORKSPACE_ROLES } from '@/lib/admin/marketingWorkspaceRoles';
import {
  GROWTH_METRICS,
  GROWTH_NOT_TARGETS,
  GROWTH_RHYTHM,
  GROWTH_STANDING,
  findGrowthMetric,
  isValidGrowthValue,
} from '@/lib/marketing/writersGrowth';
import { applyGrowthChange, readGrowthState, type GrowthState } from '@/lib/marketing/writersGrowthState';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Writer's Studio growth panel (MKT-CC-02 R1). Same audience as the roadmap it extends:
 * the marketing workspace (founder, CTO, operations, admin support). Planning targets and
 * observed counts only; no member data, and no costs, compensation, debt or cash (those
 * stay founder-only, outside this surface).
 */
const GROWTH_ROLES = MARKETING_WORKSPACE_ROLES;

const NO_STORE = { 'Cache-Control': 'no-store' };

function bad(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status, headers: NO_STORE });
}

/**
 * LCC-1 (#2422): reading follows the same rule as the roadmap this panel sits on
 * (app/api/admin/marketing-roadmap/route.ts). Shared planning figures are read by a named
 * person or not at all: the shared admin password identifies no one.
 */
function sharedPasswordRefused() {
  return bad('Sign in with your own founder, CTO or operations account. The shared admin password is not accepted here.', 403);
}

export async function GET(req: NextRequest) {
  const auth = await checkAdminAuth(req, GROWTH_ROLES);
  if (!auth.authed) return adminUnauthorized();
  if (auth.via !== 'member' || !auth.memberId) return sharedPasswordRefused();

  // Fail loudly: an unreadable board must not look like an empty one.
  let state: GrowthState | null = null;
  let stateError: string | null = null;
  try {
    state = await readGrowthState();
  } catch (err) {
    console.error('[admin/marketing-roadmap/growth] state read failed:', err);
    stateError = 'Growth figures could not be loaded.';
  }

  return NextResponse.json(
    {
      standing: GROWTH_STANDING,
      metrics: GROWTH_METRICS,
      rhythm: GROWTH_RHYTHM,
      notTargets: GROWTH_NOT_TARGETS,
      state,
      stateError,
      // Changes must be attributable to a person. The shared admin password identifies nobody.
      canEdit: auth.via === 'member' && !!auth.memberId,
    },
    { headers: NO_STORE },
  );
}

export async function PATCH(req: NextRequest) {
  const auth = await checkAdminAuth(req, GROWTH_ROLES);
  if (!auth.authed) return adminUnauthorized();
  if (auth.via !== 'member' || !auth.memberId) {
    return bad('Sign in with your own admin account to change growth figures. The shared password cannot.', 403);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return bad('Body must be JSON.');
  }

  const { id, target, actual, expectedVersion } = body;
  if (typeof id !== 'string') return bad('id is required.');
  const metric = findGrowthMetric(id);
  if (!metric) return bad('Unknown metric id.');
  if (expectedVersion !== null && typeof expectedVersion !== 'string') {
    return bad('expectedVersion must be the version you last saw, or null.');
  }
  if (!isValidGrowthValue(metric, target)) return bad('target must be a non-negative number in range, or null.');
  if (!isValidGrowthValue(metric, actual)) return bad('actual must be a non-negative number in range, or null.');

  try {
    const result = await applyGrowthChange(
      { id, title: `Writer's growth: ${metric.label}`, target, actual, expectedVersion },
      { memberId: auth.memberId, role: auth.role },
    );
    if (!result.ok) {
      return NextResponse.json(
        { error: 'Someone changed this since you loaded it.', current: result.current },
        { status: 409, headers: NO_STORE },
      );
    }
    return NextResponse.json({ entry: result.entry }, { headers: NO_STORE });
  } catch (err) {
    console.error('[admin/marketing-roadmap/growth] write failed:', err);
    return bad('The change could not be saved.', 500);
  }
}
