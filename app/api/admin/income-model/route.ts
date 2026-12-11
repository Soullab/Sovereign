import { NextRequest, NextResponse } from 'next/server';
import { checkAdminAuth, adminUnauthorized, type AdminRole } from '@/lib/admin/adminAuth';
import { MARKETING_WORKSPACE_ROLES } from '@/lib/admin/marketingWorkspaceRoles';
import {
  FOUNDER_FINANCE_KEYS,
  parseScenarioInputs,
  withoutFounderFinance,
  type IncomePreset,
} from '@/lib/marketing/incomeModel';
import { INCOME_PRESETS } from '@/lib/marketing/incomeModelPresets';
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

/**
 * LCC-2 (founder ruling MKT-D6, 2026-12-05): the founder's own finances (income goal,
 * fixed costs, amount invested) are founder-only. Only the `founder` role sees them;
 * CTO and operations see the rest of the model, including the cost to serve a member.
 * The figures are removed here, on the server, from every response: the page hiding
 * them is presentation, not the boundary.
 */
const FOUNDER_FINANCE_ROLE: AdminRole = 'founder';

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

function forReader(s: Scenario, founderFinance: boolean): Scenario {
  return founderFinance ? s : { ...s, inputs: withoutFounderFinance(s.inputs) };
}

function presetsFor(founderFinance: boolean): IncomePreset[] {
  return INCOME_PRESETS.map((p) => (founderFinance ? p : { ...p, inputs: withoutFounderFinance(p.inputs) }));
}

export async function GET(req: NextRequest) {
  const auth = await checkAdminAuth(req, INCOME_MODEL_ROLES);
  if (!auth.authed) return adminUnauthorized();
  if (auth.via !== 'member' || !auth.memberId) return sharedPasswordRefused();
  const founderFinance = auth.role === FOUNDER_FINANCE_ROLE;

  let scenarios: Scenario[] | null = null;
  let scenariosError: string | null = null;
  try {
    scenarios = (await listScenarios()).map((s) => forReader(s, founderFinance));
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
      presets: presetsFor(founderFinance),
      scenarios,
      scenariosError,
      actuals,
      actualsError,
      // Changes must be attributable to a person. The shared admin password identifies nobody.
      canEdit: auth.via === 'member' && !!auth.memberId,
      role: auth.role,
      founderFinance,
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

/** Non-founder drafts never carry founder figures, whatever the client sent. */
function parseDraft(body: Body, founderFinance: boolean): ScenarioDraft | string {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name) return 'Give the scenario a name.';
  if (name.length > SCENARIO_NAME_MAX) return `Keep the name under ${SCENARIO_NAME_MAX} characters.`;
  const note = body.note === undefined ? '' : body.note;
  if (typeof note !== 'string') return 'note must be text.';
  if (note.length > SCENARIO_NOTE_MAX) return `Keep the note under ${SCENARIO_NOTE_MAX} characters.`;
  const raw = body.inputs && typeof body.inputs === 'object' ? (body.inputs as Record<string, unknown>) : null;
  const inputs = parseScenarioInputs(raw && !founderFinance ? withoutFounderFinanceRaw(raw) : raw);
  if (!inputs) return 'Every assumption must be a number of zero or more, within range.';
  return { name, note: note.trim(), inputs };
}

/** Drop founder keys before validation, so a stale or crafted value is ignored, not rejected. */
function withoutFounderFinanceRaw(raw: Record<string, unknown>): Record<string, unknown> {
  const rest = { ...raw };
  for (const k of FOUNDER_FINANCE_KEYS) delete rest[k];
  return rest;
}

async function writer(req: NextRequest) {
  const auth = await checkAdminAuth(req, INCOME_MODEL_ROLES);
  if (!auth.authed) return { error: adminUnauthorized() };
  if (auth.via !== 'member' || !auth.memberId) {
    return { error: bad('Sign in with your own admin account to save scenarios. The shared password cannot.', 403) };
  }
  return {
    actor: { memberId: auth.memberId, role: auth.role },
    founderFinance: auth.role === FOUNDER_FINANCE_ROLE,
  };
}

function respond(result: WriteResult, founderFinance: boolean, status = 200) {
  if (result.ok) {
    return NextResponse.json({ scenario: forReader(result.scenario, founderFinance) }, { status, headers: NO_STORE });
  }
  if (result.reason === 'not_found') return bad('That scenario no longer exists.', 404);
  if (result.reason === 'founder_only') {
    return bad('This scenario holds the founder’s own figures, so only the founder can delete it.', 403);
  }
  return NextResponse.json(
    {
      error: 'Someone changed this scenario since you loaded it.',
      current: result.current ? forReader(result.current, founderFinance) : null,
    },
    { status: 409, headers: NO_STORE },
  );
}

/** Create a scenario. */
export async function POST(req: NextRequest) {
  const w = await writer(req);
  if ('error' in w) return w.error;
  const body = await readBody(req);
  if (!body) return bad('Body must be JSON.');
  const draft = parseDraft(body, w.founderFinance);
  if (typeof draft === 'string') return bad(draft);
  try {
    const scenario = await createScenario(draft, w.actor);
    return respond({ ok: true, scenario }, w.founderFinance, 201);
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
  const draft = parseDraft(body, w.founderFinance);
  if (typeof draft === 'string') return bad(draft);
  try {
    const result = await updateScenario(body.id, body.expectedVersion, draft, w.actor, {
      keepFounderFinance: !w.founderFinance,
    });
    return respond(result, w.founderFinance);
  } catch (err) {
    console.error('[admin/income-model] update failed:', err);
    return bad('The scenario could not be saved.', 500);
  }
}

/**
 * Delete a scenario: { id, expectedVersion }. Soft delete. Founder only (founder
 * ruling, 2026-12-05, "Yes, founder only"): one refusal for every scenario, so a
 * refusal never reveals which scenarios hold the founder's figures.
 */
export async function DELETE(req: NextRequest) {
  const w = await writer(req);
  if ('error' in w) return w.error;
  if (!w.founderFinance) return bad('Only the founder can delete saved scenarios.', 403);
  const body = await readBody(req);
  if (!body) return bad('Body must be JSON.');
  if (typeof body.id !== 'string' || !UUID_RE.test(body.id)) return bad('id must be a scenario id.');
  if (typeof body.expectedVersion !== 'string') return bad('expectedVersion must be the version you last saw.');
  try {
    const result = await deleteScenario(body.id, body.expectedVersion, w.actor, {
      protectFounderFinance: false, // only the founder reaches this line
    });
    return respond(result, w.founderFinance);
  } catch (err) {
    console.error('[admin/income-model] delete failed:', err);
    return bad('The scenario could not be deleted.', 500);
  }
}
