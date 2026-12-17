import { NextRequest, NextResponse } from 'next/server';
import { checkAdminAuth, adminUnauthorized } from '@/lib/admin/adminAuth';
import { MARKETING_WORKSPACE_ROLES } from '@/lib/admin/marketingWorkspaceRoles';
import {
  TEAM_ROLES_STANDING,
  TEAM_ROLE_FIELDS,
  TEAM_ROLE_MAX_CHARS,
  TEAM_SEASON,
  TEAM_SEASON_NEEDS,
  parseAnswers,
} from '@/lib/marketing/teamRoles';
import { readTeamRoles, saveOwnTeamRole, type TeamRoleEntry } from '@/lib/marketing/teamRolesState';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Team roles on the marketing roadmap (#2422). Same audience as the marketing workspace.
 *
 * Reachable from the public internet (Caddy exempts this exact path from the LAN/Tailscale-only
 * admin rule). So, like the other marketing routes, it accepts personal member sessions only:
 * the shared admin password identifies no one, and every answer belongs to a named person.
 *
 * Each person reads everyone's answers and writes only their own: the row is keyed by the
 * authenticated member id, never by anything in the request.
 */
const NO_STORE = { 'Cache-Control': 'no-store' };

function bad(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status, headers: NO_STORE });
}

function sharedPasswordRefused() {
  return bad('Sign in with your own account. The shared admin password is not accepted here.', 403);
}

export async function GET(req: NextRequest) {
  const auth = await checkAdminAuth(req, MARKETING_WORKSPACE_ROLES);
  if (!auth.authed) return adminUnauthorized();
  if (auth.via !== 'member' || !auth.memberId) return sharedPasswordRefused();

  // Fail loudly: an unreadable board must not look like an empty team.
  let entries: TeamRoleEntry[] | null = null;
  let stateError: string | null = null;
  try {
    entries = await readTeamRoles(auth.memberId);
  } catch (err) {
    console.error('[admin/marketing-roadmap/team] read failed:', err);
    stateError = 'Team roles could not be loaded.';
  }

  return NextResponse.json(
    {
      standing: TEAM_ROLES_STANDING,
      season: TEAM_SEASON,
      needs: TEAM_SEASON_NEEDS,
      fields: TEAM_ROLE_FIELDS,
      maxChars: TEAM_ROLE_MAX_CHARS,
      entries,
      stateError,
    },
    { headers: NO_STORE },
  );
}

export async function PUT(req: NextRequest) {
  const auth = await checkAdminAuth(req, MARKETING_WORKSPACE_ROLES);
  if (!auth.authed) return adminUnauthorized();
  if (auth.via !== 'member' || !auth.memberId) return sharedPasswordRefused();

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return bad('Body must be JSON.');
  }

  const answers = parseAnswers(body.answers);
  if (!answers) return bad(`answers must hold the four answers as text, each at most ${TEAM_ROLE_MAX_CHARS} characters.`);
  const { expectedVersion } = body;
  if (expectedVersion !== null && typeof expectedVersion !== 'string') {
    return bad('expectedVersion must be the version you last saw, or null.');
  }

  try {
    const result = await saveOwnTeamRole(answers, expectedVersion, { memberId: auth.memberId, role: auth.role });
    if (!result.ok) {
      return NextResponse.json(
        { error: 'Your role was changed elsewhere since you loaded it.', current: result.current },
        { status: 409, headers: NO_STORE },
      );
    }
    return NextResponse.json({ entry: result.entry }, { headers: NO_STORE });
  } catch (err) {
    console.error('[admin/marketing-roadmap/team] write failed:', err);
    return bad('Your role could not be saved.', 500);
  }
}
