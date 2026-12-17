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
import { MAX_ADDED_ROWS, applyRoadmapEdit, countAddedEdits, readEditHistory, readRoadmapEdits } from '@/lib/marketing/roadmapEdits';
import { isAddedTaskId, taskKey, validateEdit, type EditMap } from '@/lib/marketing/roadmapEditsMerge';
import {
  SUGGESTION_KINDS,
  SUGGESTION_LIMITS,
  SUGGESTION_MAX_CHARS,
  SUGGESTION_STATUSES,
  createSuggestion,
  isUuid,
  listSuggestions,
  setSuggestionStatus,
  type SuggestionKind,
  type SuggestionStatus,
} from '@/lib/marketing/suggestions';
import { validateStrategyEdit } from '@/lib/marketing/strategyEditsMerge';
import { applyDecisionLink, readDecisionLinks, readDreamTeamColab, visibleLinks } from '@/lib/marketing/dreamTeamColab';

/** Plan corrections and strategy corrections share storage, versioning and history. */
function validateAnyEdit(key: string, value: unknown) {
  return key.startsWith('strategy:') ? validateStrategyEdit(ROADMAP, key, value) : validateEdit(ROADMAP.plan, key, value);
}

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

  // Team suggestions: everyone in the workspace sees them all.
  if (req.nextUrl.searchParams.get('view') === 'suggestions') {
    try {
      return NextResponse.json(
        { suggestions: await listSuggestions(), isFounder: auth.role === 'founder', limits: SUGGESTION_LIMITS },
        { headers: NO_STORE },
      );
    } catch (err) {
      console.error('[admin/marketing-roadmap] suggestions read failed:', err);
      return bad('Suggestions could not be loaded.', 500);
    }
  }

  // One item's history of corrections: roles and times only.
  const historyKey = req.nextUrl.searchParams.get('history');
  if (historyKey !== null) {
    const known = validateAnyEdit(historyKey, null);
    if (!known.ok && !/^(task|strategy:[a-z]+):added-/.test(historyKey)) return bad('Unknown item.');
    try {
      return NextResponse.json({ history: await readEditHistory(historyKey) }, { headers: NO_STORE });
    } catch (err) {
      console.error('[admin/marketing-roadmap] history read failed:', err);
      return bad('The history could not be loaded.', 500);
    }
  }

  // The Dream Team channel in Co-Lab and the plan's links to its decisions. Served here, not on
  // a new path, because Caddy lets only named workspace paths through from the internet.
  if (req.nextUrl.searchParams.get('colab') !== null) {
    try {
      const colab = await readDreamTeamColab(auth.memberId);
      const links = visibleLinks(await readDecisionLinks(), colab);
      return NextResponse.json({ colab, links }, { headers: NO_STORE });
    } catch (err) {
      console.error('[admin/marketing-roadmap] colab read failed:', err);
      return bad('Co-Lab could not be reached just now.', 500);
    }
  }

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

  // Team corrections: if they can't be read, the page shows the written plan and says so,
  // and editing stays off so nobody corrects a plan they can't see corrected.
  let edits: EditMap | null = null;
  let editsError: string | null = null;
  try {
    edits = await readRoadmapEdits();
  } catch (err) {
    console.error('[admin/marketing-roadmap] edits read failed:', err);
    editsError = 'Team corrections could not be loaded; showing the plan as written.';
  }

  return NextResponse.json(
    {
      standing: ROADMAP_STANDING,
      roadmap: ROADMAP,
      state,
      stateError,
      edits,
      editsError,
      // Changes must be attributable to a person. The shared admin password identifies nobody.
      canEdit: auth.via === 'member' && !!auth.memberId,
      role: auth.role,
    },
    { headers: NO_STORE },
  );
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

  if (kind === 'edit') {
    const check = validateAnyEdit(id, body.value);
    if (!check.ok) return bad(check.error);
    try {
      // A bound on what the team can add, so the plan stays a plan.
      if (expectedVersion === null && /(^task|:[a-z]+):added-/.test(id) && (await countAddedEdits()) >= MAX_ADDED_ROWS) {
        return bad(`The plan already holds ${MAX_ADDED_ROWS} added items. Retire or correct existing ones instead.`);
      }
      const result = await applyRoadmapEdit(
        { key: id, label: check.label, value: check.value, expectedVersion },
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
      console.error('[admin/marketing-roadmap] edit failed:', err);
      return bad('The change could not be saved.', 500);
    }
  }

  if (kind === 'decision-link') {
    // Co-Lab holds the decision, the roadmap holds the plan: this stores a pointer only.
    const decisionId = body.decisionId;
    if (decisionId !== null && (typeof decisionId !== 'string' || !UUID_RE.test(decisionId))) {
      return bad('decisionId must be a decision id, or null to unlink.');
    }
    let title = findRoadmapTask(id)?.text;
    if (!title && isAddedTaskId(id)) {
      try {
        const added = (await readRoadmapEdits())[taskKey(id)]?.value as { added?: boolean; retired?: boolean; text?: string } | null | undefined;
        if (added?.added && !added.retired) title = added.text;
      } catch (err) {
        console.error('[admin/marketing-roadmap] added task read failed:', err);
        return bad('The link could not be saved.', 500);
      }
    }
    if (!title) return bad('Unknown task id.');
    try {
      const result = await applyDecisionLink(
        { taskId: id, taskTitle: title, decisionId: decisionId as string | null, expectedVersion },
        { memberId: auth.memberId, role: auth.role },
      );
      if (!result.ok && 'refused' in result) return bad(result.refused, 403);
      if (!result.ok) {
        return NextResponse.json(
          { error: 'Someone changed this since you loaded it.', current: result.current },
          { status: 409, headers: NO_STORE },
        );
      }
      return NextResponse.json({ entry: result.entry }, { headers: NO_STORE });
    } catch (err) {
      console.error('[admin/marketing-roadmap] decision link failed:', err);
      return bad('The link could not be saved.', 500);
    }
  }

  let change: RoadmapChange;
  if (kind === 'task') {
    let title = findRoadmapTask(id)?.text;
    // A task the team added can be ticked like any other once it exists.
    if (!title && isAddedTaskId(id)) {
      try {
        const added = (await readRoadmapEdits())[taskKey(id)]?.value as { added?: boolean; retired?: boolean; text?: string } | null | undefined;
        // A retired task is not ticked; bring it back first.
        if (added?.added && !added.retired) title = added.text;
      } catch (err) {
        console.error('[admin/marketing-roadmap] added task read failed:', err);
        return bad('The change could not be saved.', 500);
      }
    }
    if (!title) return bad('Unknown task id.');
    if (typeof body.done !== 'boolean') return bad('done must be true or false.');
    change = { kind, id, title, done: body.done, expectedVersion, via };
  } else if (kind === 'studio') {
    const studio = findRoadmapStudio(id);
    if (!studio) return bad('Unknown Studio id.');
    if (!PLANNING_STATUSES.includes(body.status as PlanningStatus)) return bad('Unknown planning status.');
    change = { kind, id, title: `Studio planning status: ${studio.name}`, status: body.status as PlanningStatus, expectedVersion, via };
  } else {
    return bad('kind must be task, studio, edit or decision-link.');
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

/** Suggestions: { action: 'suggest', kind, body } by anyone in the workspace; { action: 'status', id, status } by the founder. */
export async function POST(req: NextRequest) {
  const auth = await checkAdminAuth(req, MARKETING_ROADMAP_ROLES);
  if (!auth.authed) return adminUnauthorized();
  if (auth.via !== 'member' || !auth.memberId) return sharedPasswordRefused();

  if (!(req.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) {
    return bad('Content-Type must be application/json.', 415);
  }
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return bad('Body must be JSON.');
  }
  if (!body || typeof body !== 'object') return bad('Body must be JSON.');

  if (body.action === 'suggest') {
    if (!SUGGESTION_KINDS.includes(body.kind as SuggestionKind)) return bad('Choose a kind for your suggestion.');
    const text = typeof body.body === 'string' ? body.body.trim() : '';
    if (text.length < 1) return bad('Write your suggestion first.');
    if (text.length > SUGGESTION_MAX_CHARS) return bad(`Suggestions can be up to ${SUGGESTION_MAX_CHARS} characters.`);
    if (text.includes('\u0000')) return bad('Your suggestion contains a character that cannot be saved.');
    try {
      const suggestion = await createSuggestion(auth.memberId, body.kind as SuggestionKind, text);
      if (!suggestion) return bad("You've shared 20 suggestions this hour. Please share more a little later.", 429);
      return NextResponse.json({ suggestion }, { headers: NO_STORE });
    } catch (err) {
      console.error('[admin/marketing-roadmap] suggestion save failed:', err);
      return bad('Your suggestion could not be saved.', 500);
    }
  }

  if (body.action === 'status') {
    if (auth.role !== 'founder') {
      return NextResponse.json({ error: 'Only the founder sets a suggestion status.' }, { status: 403, headers: NO_STORE });
    }
    if (!isUuid(body.id)) return bad('Unknown suggestion.');
    if (!SUGGESTION_STATUSES.includes(body.status as SuggestionStatus)) return bad('Unknown status.');
    try {
      const suggestion = await setSuggestionStatus(body.id, body.status as SuggestionStatus, auth.memberId);
      if (!suggestion) return bad('Unknown suggestion.', 404);
      return NextResponse.json({ suggestion }, { headers: NO_STORE });
    } catch (err) {
      console.error('[admin/marketing-roadmap] suggestion status failed:', err);
      return bad('The status could not be saved.', 500);
    }
  }

  return bad('action must be suggest or status.');
}
