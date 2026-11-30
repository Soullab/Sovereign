import { NextRequest, NextResponse } from 'next/server';
import { checkAdminAuth, adminUnauthorized } from '@/lib/admin/adminAuth';
import { query } from '@/lib/db/postgres';
import {
  ASTROLOGY_STUDIO_RELEASE_GATES,
  ASTROLOGY_STUDIO_METRICS,
  ASTROLOGY_STUDIO_RELEASE_STATUSES,
  enforceMetricStatus,
  findForbiddenPayloadKeys,
  type AstrologyStudioGateId,
  type StewardshipStatus,
} from '@/lib/astrologyStudio/releaseEvidence';

// ASTRO-PRO-04 evidence frame. Contract: docs/programme/ASTROLOGY-STUDIO-RELEASE-EVIDENCE-01.md.
// GET: any admin role. POST: founder only. Structural evidence only (ASTRO-METRICS-PRIVACY-01).

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type ReleaseRow = {
  release_key: string;
  title: string;
  phase: string;
  candidate_sha: string;
  canonical_parent_sha: string;
  status: string;
  rollback_plan: string;
  migration_set: unknown;
  feature_flags: unknown;
  engine_identity: unknown;
  fixture_set: string | null;
  interpretation_identity: string | null;
  tradition_set: unknown;
  what_changed: string | null;
  remains_uncertain: string | null;
  falsifier: string | null;
  created_by: string | null;
  created_at: string;
};

type EvidenceRow = {
  gate_id: AstrologyStudioGateId;
  status: StewardshipStatus;
  evidence_type: string;
  summary: string;
  evidence_ref: string | null;
  payload: unknown;
  recorded_by: string | null;
  recorded_at: string;
};

type MetricRow = {
  metric_id: string;
  value: string | number | null;
  numerator: string | number | null;
  denominator: string | number | null;
  sample_count: string | number;
  status: StewardshipStatus;
  notes: string | null;
  window_start: string | null;
  window_end: string | null;
  calculated_at: string;
};

function status(value: unknown): StewardshipStatus {
  return value === 'green' || value === 'amber' || value === 'red' ? value : 'grey';
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function pgCode(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code?: unknown }).code ?? '')
    : '';
}

/** A short or unknown SHA never counts as a match (G9). */
function candidateMatches(runtimeSha: string, candidateSha: string): boolean {
  const a = runtimeSha.trim().toLowerCase();
  const b = candidateSha.trim().toLowerCase();
  if (a === 'unknown' || a.length < 7 || b.length < 7) return false;
  return a.startsWith(b) || b.startsWith(a);
}

function refusePrivacy(paths: string[]) {
  return NextResponse.json(
    {
      error: 'payload_not_structural',
      message: 'ASTRO-METRICS-PRIVACY-01: stewardship evidence must not carry birth data, charts, identities or conversation content.',
      fields: paths,
    },
    { status: 422 },
  );
}

export async function GET(req: NextRequest) {
  const auth = await checkAdminAuth(req);
  if (!auth.authed) return adminUnauthorized();

  const runtimeSha =
    process.env.GIT_COMMIT ??
    process.env.VERCEL_GIT_COMMIT_SHA ??
    process.env.NEXT_PUBLIC_BUILD_ID ??
    'unknown';

  const releases = await query<ReleaseRow>(
    `SELECT release_key, title, phase, candidate_sha, canonical_parent_sha, status,
            rollback_plan, migration_set, feature_flags, engine_identity, fixture_set,
            interpretation_identity, tradition_set, what_changed,
            remains_uncertain, falsifier, created_by, created_at
       FROM astrology_studio_releases
      ORDER BY created_at DESC
      LIMIT 12`,
  );

  const current = releases.rows[0] ?? null;

  let evidence: EvidenceRow[] = [];
  let metrics: MetricRow[] = [];
  let founderWitness: EvidenceRow | null = null;
  if (current) {
    const evidenceResult = await query<EvidenceRow>(
      `SELECT DISTINCT ON (gate_id)
              gate_id, status, evidence_type, summary, evidence_ref, payload,
              recorded_by, recorded_at
         FROM astrology_studio_release_evidence
        WHERE release_key = $1
        ORDER BY gate_id, recorded_at DESC`,
      [current.release_key],
    );
    evidence = evidenceResult.rows;

    const founderWitnessResult = await query<EvidenceRow>(
      `SELECT gate_id, status, evidence_type, summary, evidence_ref, payload,
              recorded_by, recorded_at
         FROM astrology_studio_release_evidence
        WHERE release_key = $1 AND evidence_type = 'founder_witness'
        ORDER BY recorded_at DESC
        LIMIT 1`,
      [current.release_key],
    );
    founderWitness = founderWitnessResult.rows[0] ?? null;

    const metricResult = await query<MetricRow>(
      `SELECT DISTINCT ON (metric_id)
              metric_id, value, numerator, denominator, sample_count, status, notes,
              window_start, window_end, calculated_at
         FROM astrology_studio_metric_snapshots
        WHERE release_key = $1
        ORDER BY metric_id, calculated_at DESC`,
      [current.release_key],
    );
    metrics = metricResult.rows;
  }

  const evidenceByGate = new Map(evidence.map((item) => [item.gate_id, item]));
  const metricById = new Map(metrics.map((item) => [item.metric_id, item]));

  return NextResponse.json({
    runtime: {
      sha: runtimeSha,
      environment: process.env.NODE_ENV ?? 'unknown',
      candidateMatch: current ? candidateMatches(runtimeSha, current.candidate_sha) : null,
      observedAt: new Date().toISOString(),
    },
    currentRelease: current,
    recentReleases: releases.rows,
    gates: ASTROLOGY_STUDIO_RELEASE_GATES.map((gate) => ({
      ...gate,
      evidence: evidenceByGate.get(gate.id) ?? null,
      status: evidenceByGate.get(gate.id)?.status ?? 'grey',
    })),
    metrics: ASTROLOGY_STUDIO_METRICS.map((definition) => ({
      ...definition,
      snapshot: metricById.get(definition.id) ?? null,
      status: metricById.get(definition.id)?.status ?? 'grey',
    })),
    founderWitness,
  });
}

export async function POST(req: NextRequest) {
  const auth = await checkAdminAuth(req, ['founder']);
  if (!auth.authed) return adminUnauthorized();

  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  const action = body?.action;
  const recorder = auth.memberId ?? auth.role;

  if (action === 'create_release') {
    const releaseKey = String(body?.releaseKey ?? '').trim();
    const title = String(body?.title ?? '').trim();
    const phase = String(body?.phase ?? '').trim();
    const candidateSha = String(body?.candidateSha ?? '').trim();
    const canonicalParentSha = String(body?.canonicalParentSha ?? '').trim();
    const rollbackPlan = String(body?.rollbackPlan ?? '').trim();
    const releaseStatus = String(body?.status ?? 'candidate').trim();
    if (!releaseKey || !title || !phase || !candidateSha || !canonicalParentSha || !rollbackPlan) {
      return NextResponse.json({ error: 'missing_release_fields' }, { status: 400 });
    }
    if (!(ASTROLOGY_STUDIO_RELEASE_STATUSES as readonly string[]).includes(releaseStatus)) {
      return NextResponse.json({ error: 'invalid_release_status' }, { status: 400 });
    }
    const forbidden = findForbiddenPayloadKeys({
      engineIdentity: body?.engineIdentity,
      featureFlags: body?.featureFlags,
      traditionSet: body?.traditionSet,
    });
    if (forbidden.length) return refusePrivacy(forbidden);
    try {
      await query(
        `INSERT INTO astrology_studio_releases
          (release_key, title, phase, candidate_sha, canonical_parent_sha, status,
           rollback_plan, migration_set, feature_flags, engine_identity, fixture_set,
           interpretation_identity, tradition_set, what_changed,
           remains_uncertain, falsifier, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10::jsonb,$11,$12,$13::jsonb,$14,$15,$16,$17)`,
        [
          releaseKey, title, phase, candidateSha, canonicalParentSha, releaseStatus, rollbackPlan,
          JSON.stringify(body?.migrationSet ?? []),
          JSON.stringify(body?.featureFlags ?? {}),
          JSON.stringify(body?.engineIdentity ?? {}),
          body?.fixtureSet ?? null,
          body?.interpretationIdentity ?? null,
          JSON.stringify(body?.traditionSet ?? []),
          body?.whatChanged ?? null,
          body?.remainsUncertain ?? null,
          body?.falsifier ?? null,
          recorder,
        ],
      );
    } catch (error) {
      if (pgCode(error) === '23505') {
        return NextResponse.json(
          { error: 'release_identity_already_exists', message: 'Create a new release key for a new candidate SHA; evidence never inherits across heads.' },
          { status: 409 },
        );
      }
      throw error;
    }
    return NextResponse.json({ ok: true, releaseKey });
  }

  if (action === 'advance_release') {
    const releaseKey = String(body?.releaseKey ?? '').trim();
    const releaseStatus = String(body?.status ?? '').trim();
    if (!releaseKey || !(ASTROLOGY_STUDIO_RELEASE_STATUSES as readonly string[]).includes(releaseStatus)) {
      return NextResponse.json({ error: 'invalid_release_advance' }, { status: 400 });
    }
    const result = await query(
      `UPDATE astrology_studio_releases
          SET status = $2,
              what_changed = COALESCE($3, what_changed),
              remains_uncertain = COALESCE($4, remains_uncertain),
              falsifier = COALESCE($5, falsifier)
        WHERE release_key = $1`,
      [
        releaseKey,
        releaseStatus,
        body?.whatChanged ?? null,
        body?.remainsUncertain ?? null,
        body?.falsifier ?? null,
      ],
    );
    if (!result.rowCount) return NextResponse.json({ error: 'release_not_found' }, { status: 404 });
    return NextResponse.json({ ok: true, releaseKey, status: releaseStatus });
  }

  if (action === 'record_evidence') {
    const releaseKey = String(body?.releaseKey ?? '').trim();
    const gateId = String(body?.gateId ?? '').trim() as AstrologyStudioGateId;
    const summary = String(body?.summary ?? '').trim();
    const evidenceType = String(body?.evidenceType ?? '').trim();
    if (!releaseKey || !ASTROLOGY_STUDIO_RELEASE_GATES.some((gate) => gate.id === gateId) || !summary || !evidenceType) {
      return NextResponse.json({ error: 'invalid_evidence' }, { status: 400 });
    }
    const forbidden = findForbiddenPayloadKeys(body?.payload ?? {});
    if (forbidden.length) return refusePrivacy(forbidden);
    try {
      await query(
        `INSERT INTO astrology_studio_release_evidence
          (release_key, gate_id, status, evidence_type, summary, evidence_ref, payload, recorded_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)`,
        [
          releaseKey, gateId, status(body?.status), evidenceType, summary,
          body?.evidenceRef ?? null,
          JSON.stringify(body?.payload ?? {}),
          recorder,
        ],
      );
    } catch (error) {
      if (pgCode(error) === '23503') return NextResponse.json({ error: 'release_not_found' }, { status: 404 });
      throw error;
    }
    return NextResponse.json({ ok: true });
  }

  if (action === 'record_metric') {
    const releaseKey = String(body?.releaseKey ?? '').trim();
    const metricId = String(body?.metricId ?? '').trim();
    if (!releaseKey || !ASTROLOGY_STUDIO_METRICS.some((metric) => metric.id === metricId)) {
      return NextResponse.json({ error: 'invalid_metric' }, { status: 400 });
    }
    const value = numberOrNull(body?.value);
    const numerator = numberOrNull(body?.numerator);
    const denominator = numberOrNull(body?.denominator);
    const sampleCount = numberOrNull(body?.sampleCount) ?? 0;
    const metricStatus = enforceMetricStatus(metricId, status(body?.status), {
      value, numerator, denominator, sampleCount,
    });
    try {
      await query(
        `INSERT INTO astrology_studio_metric_snapshots
          (release_key, metric_id, window_start, window_end, value, numerator,
           denominator, sample_count, status, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          releaseKey, metricId, body?.windowStart ?? null, body?.windowEnd ?? null,
          value, numerator, denominator, sampleCount, metricStatus, body?.notes ?? null,
        ],
      );
    } catch (error) {
      if (pgCode(error) === '23503') return NextResponse.json({ error: 'release_not_found' }, { status: 404 });
      throw error;
    }
    return NextResponse.json({ ok: true, status: metricStatus });
  }

  return NextResponse.json({ error: 'unsupported_action' }, { status: 400 });
}
