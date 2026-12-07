import { NextRequest, NextResponse } from 'next/server';
import { checkAdminAuth, adminUnauthorized } from '@/lib/admin/adminAuth';
import { MARKETING_WORKSPACE_ROLES } from '@/lib/admin/marketingWorkspaceRoles';
import {
  ROADMAP,
  ROADMAP_STANDING,
  PLANNING_STATUSES,
  findRoadmapStudio,
  findRoadmapTask,
  type PlanningStatus,
} from '@/lib/marketing/strategicRoadmap2027';
import {
  applyRoadmapChange,
  readRoadmapState,
  type RoadmapChange,
  type RoadmapState,
} from '@/lib/marketing/roadmapState';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Internal strategy is not for testers or practitioner admins. The write path stores
 * planning notes only (roadmap checkmarks and Studio planning statuses) and touches no
 * member data. See lib/marketing/roadmapState.ts. Audience: the marketing workspace
 * (founder, cto, operations, admin_support; founder ruling 2026-12-05, #2422).
 */
const MARKETING_ROADMAP_ROLES = MARKETING_WORKSPACE_ROLES;

const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * MKT-CC-02: this route is reachable from the public internet (Caddy exempts exactly
 * /admin/marketing-roadmap and /api/admin/marketing-roadmap from the LAN/Tailscale-only
 * admin rule). So it accepts personal member sessions only: the shared admin password
 * identifies no one and must not be guessable from outside, for reading or writing.
 */
function sharedPasswordRefused() {
  return NextResponse.json(
    { error: 'Sign in with your own founder, CTO or operations account. The shared admin password is not accepted here.' },
    { status: 403, headers: { 'Cache-Control': 'no-store' } },
  );
}

export async function GET(req: NextRequest) {
  const auth = await checkAdminAuth(req, MARKETING_ROADMAP_ROLES);
  if (!auth.authed) return adminUnauthorized();
  if (auth.via !== 'member' || !auth.memberId) return sharedPasswordRefused();

  // Shared progress fails loudly: the page says it's unavailable rather than showing
  // an empty board that looks like "nothing done".
  let state: RoadmapState | null = null;
  let stateError: string | null = null;
  try {
    state = await readRoadmapState();
  } catch (err) {
    console.error('[admin/marketing-roadmap] state read failed:', err);
    stateError = 'Shared progress could not be loaded.';
  }

  return NextResponse.json(
    {
      standing: ROADMAP_STANDING,
      roadmap: ROADMAP,
      state,
      stateError,
      // Changes must be attributable to a person. The shared admin password identifies nobody.
      canEdit: auth.via === 'member' && !!auth.memberId,
      role: auth.role,
    },
    { headers: NO_STORE },
  );
}

function bad(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status, headers: NO_STORE });
}

export async function PATCH(req: NextRequest) {
  const auth = await checkAdminAuth(req, MARKETING_ROADMAP_ROLES);
  if (!auth.authed) return adminUnauthorized();
  if (auth.via !== 'member' || !auth.memberId) return sharedPasswordRefused();

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return bad('Body must be JSON.');
  }

  const { kind, id, expectedVersion, via } = body;
  if (typeof id !== 'string') return bad('id is required.');
  if (expectedVersion !== null && typeof expectedVersion !== 'string') {
    return bad('expectedVersion must be the version you last saw, or null.');
  }
  if (via !== undefined && via !== 'browser-import') return bad('Unknown via.');

  let change: RoadmapChange;
  if (kind === 'task') {
    const task = findRoadmapTask(id);
    if (!task) return bad('Unknown task id.');
    if (typeof body.done !== 'boolean') return bad('done must be true or false.');
    change = { kind, id, title: task.text, done: body.done, expectedVersion, via };
  } else if (kind === 'studio') {
    const studio = findRoadmapStudio(id);
    if (!studio) return bad('Unknown Studio id.');
    if (!PLANNING_STATUSES.includes(body.status as PlanningStatus)) return bad('Unknown planning status.');
    change = { kind, id, title: `Studio planning status: ${studio.name}`, status: body.status as PlanningStatus, expectedVersion, via };
  } else {
    return bad('kind must be task or studio.');
  }

  try {
    const result = await applyRoadmapChange(change, { memberId: auth.memberId, role: auth.role });
    if (!result.ok) {
      return NextResponse.json(
        { error: 'Someone changed this since you loaded it.', current: result.current },
        { status: 409, headers: NO_STORE },
      );
    }
    return NextResponse.json({ entry: result.entry }, { headers: NO_STORE });
  } catch (err) {
    console.error('[admin/marketing-roadmap] write failed:', err);
    return bad('The change could not be saved.', 500);
  }
}
