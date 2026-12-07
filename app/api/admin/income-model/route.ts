import { NextRequest, NextResponse } from 'next/server';
import { checkAdminAuth, adminUnauthorized } from '@/lib/admin/adminAuth';
import { MARKETING_WORKSPACE_ROLES } from '@/lib/admin/marketingWorkspaceRoles';
import { INCOME_PRESETS, parseIncomeInputs } from '@/lib/marketing/incomeModel';
import {
  createScenario,
  deleteScenario,
  listScenarios,
  updateScenario,
  SCENARIO_NAME_MAX,
  SCENARIO_NOTE_MAX,
  type Scenario,
  type ScenarioDraft,
  type WriteResult,
} from '@/lib/marketing/incomeModelState';
import { readIncomeActuals, type IncomeActuals } from '@/lib/marketing/incomeActuals';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Income model (SOULLAB-MARKETING-01 #2422). Same audience as the marketing roadmap:
 * internal planning is not for testers or practitioner admins. Actuals are production
 * aggregates only (counts, no member data). Saved scenarios are planning notes only.
 * Admin support is included by founder ruling 2026-12-05 ("Full marketing workspace", #2422).
 */
const INCOME_MODEL_ROLES = MARKETING_WORKSPACE_ROLES;

const NO_STORE = { 'Cache-Control': 'no-store' };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function bad(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status, headers: NO_STORE });
}

/**
 * LCC-1 (#2422): reading follows the same rule as the marketing roadmap
 * (app/api/admin/marketing-roadmap/route.ts). Saved scenarios and actuals are read by a
 * named person or not at all: the shared admin password identifies no one.
 */
function sharedPasswordRefused() {
  return bad('Sign in with your own founder, CTO or operations account. The shared admin password is not accepted here.', 403);
}

export async function GET(req: NextRequest) {
  const auth = await checkAdminAuth(req, INCOME_MODEL_ROLES);
  if (!auth.authed) return adminUnauthorized();
  if (auth.via !== 'member' || !auth.memberId) return sharedPasswordRefused();

  let scenarios: Scenario[] | null = null;
  let scenariosError: string | null = null;
  try {
    scenarios = await listScenarios();
  } catch (err) {
    console.error('[admin/income-model] scenarios read failed:', err);
    scenariosError = 'Saved scenarios could not be loaded.';
  }

  let actuals: IncomeActuals | null = null;
  let actualsError: string | null = null;
  try {
    actuals = await readIncomeActuals();
  } catch (err) {
    console.error('[admin/income-model] actuals read failed:', err);
    actualsError = 'Actuals could not be loaded.';
  }

  return NextResponse.json(
    {
      presets: INCOME_PRESETS,
      scenarios,
      scenariosError,
      actuals,
      actualsError,
      // Changes must be attributable to a person. The shared admin password identifies nobody.
      canEdit: auth.via === 'member' && !!auth.memberId,
      role: auth.role,
    },
    { headers: NO_STORE },
  );
}

type Body = Record<string, unknown>;

async function readBody(req: NextRequest): Promise<Body | null> {
  try {
    const b = await req.json();
    return b && typeof b === 'object' ? (b as Body) : null;
  } catch {
    return null;
  }
}

function parseDraft(body: Body): ScenarioDraft | string {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name) return 'Give the scenario a name.';
  if (name.length > SCENARIO_NAME_MAX) return `Keep the name under ${SCENARIO_NAME_MAX} characters.`;
  const note = body.note === undefined ? '' : body.note;
  if (typeof note !== 'string') return 'note must be text.';
  if (note.length > SCENARIO_NOTE_MAX) return `Keep the note under ${SCENARIO_NOTE_MAX} characters.`;
  const inputs = parseIncomeInputs(body.inputs);
  if (!inputs) return 'Every assumption must be a number of zero or more, within range.';
  return { name, note: note.trim(), inputs };
}

async function writer(req: NextRequest) {
  const auth = await checkAdminAuth(req, INCOME_MODEL_ROLES);
  if (!auth.authed) return { error: adminUnauthorized() };
  if (auth.via !== 'member' || !auth.memberId) {
    return { error: bad('Sign in with your own admin account to save scenarios. The shared password cannot.', 403) };
  }
  return { actor: { memberId: auth.memberId, role: auth.role } };
}

function respond(result: WriteResult) {
  if (result.ok) return NextResponse.json({ scenario: result.scenario }, { headers: NO_STORE });
  if (result.reason === 'not_found') return bad('That scenario no longer exists.', 404);
  return NextResponse.json(
    { error: 'Someone changed this scenario since you loaded it.', current: result.current },
    { status: 409, headers: NO_STORE },
  );
}

/** Create a scenario. */
export async function POST(req: NextRequest) {
  const w = await writer(req);
  if ('error' in w) return w.error;
  const body = await readBody(req);
  if (!body) return bad('Body must be JSON.');
  const draft = parseDraft(body);
  if (typeof draft === 'string') return bad(draft);
  try {
    const scenario = await createScenario(draft, w.actor);
    return NextResponse.json({ scenario }, { status: 201, headers: NO_STORE });
  } catch (err) {
    console.error('[admin/income-model] create failed:', err);
    return bad('The scenario could not be saved.', 500);
  }
}

/** Update a scenario: { id, expectedVersion, name, note, inputs }. */
export async function PUT(req: NextRequest) {
  const w = await writer(req);
  if ('error' in w) return w.error;
  const body = await readBody(req);
  if (!body) return bad('Body must be JSON.');
  if (typeof body.id !== 'string' || !UUID_RE.test(body.id)) return bad('id must be a scenario id.');
  if (typeof body.expectedVersion !== 'string') return bad('expectedVersion must be the version you last saw.');
  const draft = parseDraft(body);
  if (typeof draft === 'string') return bad(draft);
  try {
    return respond(await updateScenario(body.id, body.expectedVersion, draft, w.actor));
  } catch (err) {
    console.error('[admin/income-model] update failed:', err);
    return bad('The scenario could not be saved.', 500);
  }
}

/** Delete a scenario: { id, expectedVersion }. Soft delete. */
export async function DELETE(req: NextRequest) {
  const w = await writer(req);
  if ('error' in w) return w.error;
  const body = await readBody(req);
  if (!body) return bad('Body must be JSON.');
  if (typeof body.id !== 'string' || !UUID_RE.test(body.id)) return bad('id must be a scenario id.');
  if (typeof body.expectedVersion !== 'string') return bad('expectedVersion must be the version you last saw.');
  try {
    return respond(await deleteScenario(body.id, body.expectedVersion, w.actor));
  } catch (err) {
    console.error('[admin/income-model] delete failed:', err);
    return bad('The scenario could not be deleted.', 500);
  }
}
