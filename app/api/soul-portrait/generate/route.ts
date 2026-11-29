export const dynamic = 'force-dynamic';

/**
 * POST /api/soul-portrait/generate  — practitioner (owner) only.
 *
 * Generates a Soul Portrait DRAFT from birth data and stores it as a pending,
 * unpublished `soul_portraits` row owned by the caller. Returns a private preview
 * URL. Records NO consent. Enables NO Mentor. Publishes nothing. Not a client path.
 *
 * `background: true` in the body returns 202 { jobId, statusUrl } once the request
 * is validated, and generation runs on; GET statusUrl reads the outcome. Without it
 * the request waits for the draft, as before — which a long Year Ahead can outlast.
 *
 * Auth: real session (getMemberIdFromRequest). Owner = the generating member.
 */

import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { generateSoulPortrait } from '@/lib/soulPortrait/generator/generatePortrait';
import { createDraftPortrait } from '@/lib/soulPortrait/portraitStore';
import { subjectIsInColab } from '@/lib/soulPortrait/subjectScope';
import { resolveCurrentTeamId, COLAB_TEAM_COOKIE } from '@/lib/team/colabTeams';
import { cookies } from 'next/headers';
import { proMemberAllowed, proPreviewEnabled } from '@/lib/astrology/proAccess';
import { isProChartSource, loadProChartBirth } from '@/lib/soulPortrait/proChartSource';
import { PORTRAIT_THEMES, type PortraitMode, type PortraitThemeKey } from '@/lib/soulPortrait/schema';
import { startGenerateJob, type GenerateOutcome } from '@/lib/soulPortrait/generateJobs';

const MODES: PortraitMode[] = ['self', 'parent-child', 'gift', 'legacy'];

function slugify(name: string): string {
  const base = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'portrait';
  return `${base}-${randomUUID().slice(0, 8)}`;
}

export async function POST(request: NextRequest) {
  const memberId = await getMemberIdFromRequest(request);
  if (!memberId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const name = String(body?.name || '').trim();
  const bd = body?.birthData;
  const mode: PortraitMode = MODES.includes(body?.mode) ? body.mode : 'gift';
  // Sender-chosen visual theme. Unknown/missing → undefined (renders as classic).
  const theme: PortraitThemeKey | undefined =
    typeof body?.theme === 'string' && body.theme in PORTRAIT_THEMES ? (body.theme as PortraitThemeKey) : undefined;

  // Optional Year Ahead source: pasted 12-month transit report. Held in memory for
  // this request only — the generator extracts transit FACTS and the raw text is
  // never stored or forwarded (interpretive prose is Henry Seltzer / Astrograph
  // copyright; see lib/soulPortrait/generator/transitReportParser.ts).
  const transitReport = body?.transitReport ? String(body.transitReport) : undefined;
  if (transitReport && transitReport.length > 300_000) {
    return NextResponse.json({ error: 'transit report too large (300KB max)' }, { status: 400 });
  }

  // A portrait begun from a Pro chart names the chart, not its birth details:
  // the server reads them (lib/soulPortrait/proChartSource.ts).
  const proChartSource = body?.proChartSource;
  if (proChartSource !== undefined && !isProChartSource(proChartSource)) {
    return NextResponse.json({ error: 'unknown Pro chart' }, { status: 400 });
  }

  if (!name) return NextResponse.json({ error: 'name is required' }, { status: 400 });
  if (proChartSource === undefined && (!bd?.date || !bd?.time || typeof bd?.location?.lat !== 'number' || typeof bd?.location?.lng !== 'number' || !bd?.location?.timezone)) {
    return NextResponse.json(
      { error: 'birthData requires date (YYYY-MM-DD), time (HH:MM), and location {lat, lng, timezone}' },
      { status: 400 },
    );
  }

  // Optional Pro calculator: only for a member who holds Pro Astrology access,
  // so the portrait describes the same chart they were reading in Pro.
  const calculator: 'standard' | 'pro' =
    body?.calculator === 'pro' || proChartSource !== undefined ? 'pro' : 'standard';

  // Year Ahead from our own ephemeris instead of a pasted report
  // (lib/soulPortrait/generator/transitGenerator.ts). Pro only: it reads the
  // same Pro chart the portrait is drawn from. A pasted report, if any, wins.
  const calculateTransits = body?.transitSource === 'calculated' && !transitReport;
  if (calculateTransits && calculator !== 'pro') {
    return NextResponse.json({ error: 'Calculated transits need a Pro chart' }, { status: 400 });
  }
  if (calculator === 'pro' && !(proPreviewEnabled(process.env) && await proMemberAllowed(memberId, process.env))) {
    return NextResponse.json({ error: 'Pro Astrology access required' }, { status: 403 });
  }
  let birthData = proChartSource === undefined
    ? { date: bd.date, time: bd.time, location: bd.location }
    : null;
  if (proChartSource !== undefined) {
    const loaded = await loadProChartBirth(memberId, proChartSource);
    if (!loaded.ok) return NextResponse.json({ error: loaded.error }, { status: loaded.status });
    birthData = loaded.birthData;
  }

  // Optional subject linkage to a studio_people client. REFUSAL: a practitioner may only
  // link a subject that lives in their own Co-Lab (studio_people is Co-Lab-scoped).
  // Validated BEFORE generation so a rejected subject never triggers the generator.
  const subjectPersonId = body?.subjectPersonId ? String(body.subjectPersonId) : null;
  if (subjectPersonId) {
    const jar = await cookies();
    const cookieTeam = jar.get(COLAB_TEAM_COOKIE)?.value ?? request.headers.get('x-colab-team-id') ?? null;
    const teamId = await resolveCurrentTeamId(memberId, cookieTeam);
    if (!(await subjectIsInColab(subjectPersonId, teamId))) {
      return NextResponse.json({ error: 'subject not found in your Co-Lab' }, { status: 400 });
    }
  }

  const work = (): Promise<GenerateOutcome> => generateAndStore({
    memberId, body, name, mode, theme, birthData: birthData!, transitReport, calculator,
    calculateTransits, subjectPersonId,
  });

  // Background: return a job id at once and let the page ask for the outcome
  // (lib/soulPortrait/generateJobs.ts). Every refusal above still answers
  // directly, before any generation starts.
  if (body?.background === true) {
    const jobId = startGenerateJob(memberId, work);
    return NextResponse.json({ jobId, statusUrl: `/api/soul-portrait/generate/${jobId}` }, { status: 202 });
  }

  const outcome = await work();
  return NextResponse.json(outcome.body, { status: outcome.status });
}

async function generateAndStore(args: {
  memberId: string;
  body: any;
  name: string;
  mode: PortraitMode;
  theme: PortraitThemeKey | undefined;
  birthData: { date: string; time: string; location: any };
  transitReport: string | undefined;
  calculator: 'standard' | 'pro';
  calculateTransits: boolean;
  subjectPersonId: string | null;
}): Promise<GenerateOutcome> {
  const { memberId, body, name, mode, theme, birthData, transitReport, calculator, calculateTransits, subjectPersonId } = args;
  try {
    const { portrait: draft, provenance } = await generateSoulPortrait({
      name,
      slug: slugify(name),
      mode,
      theme,
      birthData,
      birthPlace: body?.birthPlace ? String(body.birthPlace) : undefined,
      age: typeof body?.age === 'number' ? body.age : undefined,
      pronouns: body?.pronouns ? String(body.pronouns) : undefined,
      isMinor: body?.isMinor === true,
      transitReport,
      calculator,
      calculatedTransits: calculateTransits ? {} : undefined,
    });

    const stored = await createDraftPortrait({
      slug: draft.person.slug,
      ownerMemberId: memberId,
      subjectMemberId: body?.subjectMemberId ? String(body.subjectMemberId) : null,
      subjectPersonId,
      mode,
      isMinor: body?.isMinor === true,
      subjectAge: typeof body?.age === 'number' ? body.age : undefined,
      immutableText: draft,
      generationProvider: provenance.provider,
      generationModel: provenance.model,
    });

    console.log(`[soul-portrait/generate] draft created { id: ${stored.id}, ownerPrefix: ${memberId.slice(0, 8)}, provider: ${provenance.provider}, model: ${provenance.model} }`);
    return {
      status: 201,
      body: { id: stored.id, slug: stored.slug, previewUrl: `/soul-portrait/preview/${stored.id}` },
    };
  } catch (err: any) {
    if (err?.message === 'generator_incomplete_output') {
      return { status: 502, body: { error: 'The draft came back incomplete — please try again.' } };
    }
    if (err?.message === 'transit_report_unparseable') {
      return {
        status: 400,
        body: { error: 'No transit data found in the pasted report — check it contains lines like "Transiting Pluto in opposition with natal Jupiter" with dates, or clear the field to generate Part I only.' },
      };
    }
    if (err?.message === 'calculated_transits_empty') {
      return {
        status: 422,
        body: { error: 'No slow-planet transits fall in the next 12 months for this chart — generate Part I only.' },
      };
    }
    if (err?.message === 'year_ahead_incomplete_output' || String(err?.message || '').startsWith('year_ahead_manufactured_transit')) {
      return {
        status: 502,
        body: { error: 'The Year Ahead came back incomplete — please try again. (Part I was not saved; nothing was published.)' },
      };
    }
    console.error('[soul-portrait/generate] error', err);
    return { status: 500, body: { error: 'Generation failed' } };
  }
}
