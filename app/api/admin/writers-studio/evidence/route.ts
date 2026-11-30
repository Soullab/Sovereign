import { NextRequest, NextResponse } from 'next/server';
import { checkAdminAuth, adminUnauthorized } from '@/lib/admin/adminAuth';
import { query, transaction } from '@/lib/db/postgres';
import {
  WRITER_STUDIO_RELEASE_GATES,
  WRITER_STUDIO_METRICS,
  RELEASE_STATUSES,
  HOLD_EVIDENCE_TYPE,
  HOLD_LIFTED_EVIDENCE_TYPE,
  FOUNDER_WITNESS_EVIDENCE_TYPE,
  advanceRequirements,
  effectiveEvidenceStatus,
  isFullSha,
  isHexSha,
  isImageId,
  matchRuntime,
  openHolds,
  overallState,
  validateEvidenceInput,
  type ReleaseFacts,
  type ReleaseStatus,
  type RuntimeMatch,
  type StewardshipStatus,
  type WriterStudioGateId,
} from '@/lib/writersStudio/releaseEvidence';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type ReleaseRow = {
  release_key: string;
  title: string;
  phase: string;
  candidate_sha: string;
  source_sha: string | null;
  image_id: string | null;
  canonical_parent_sha: string;
  status: string;
  rollback_plan: string;
  migration_set: unknown;
  feature_flags: unknown;
  what_changed: string | null;
  remains_uncertain: string | null;
  falsifier: string | null;
  created_by: string | null;
  created_at: string;
};

type EvidenceRow = {
  gate_id: WriterStudioGateId;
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

type Queryable = { query: typeof query };

const RELEASE_COLUMNS = `release_key, title, phase, candidate_sha, source_sha, image_id,
  canonical_parent_sha, status, rollback_plan, migration_set, feature_flags, what_changed,
  remains_uncertain, falsifier, created_by, created_at`;

/** Statuses a release is still being qualified in. */
const QUALIFYING: readonly string[] = ['draft', 'candidate', 'founder_witness'];

function status(value: unknown): StewardshipStatus {
  return value === 'green' || value === 'amber' || value === 'red' ? value : 'grey';
}

function runtimeSha(): string {
  return process.env.GIT_COMMIT ?? process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.NEXT_PUBLIC_BUILD_ID ?? 'unknown';
}

function pgCode(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code?: unknown }).code ?? '')
    : '';
}

/** Everything the rules need about ONE release, read from that release's own rows only. */
async function readReleaseEvidence(db: Queryable, release: ReleaseRow) {
  const gateRows = await db.query<EvidenceRow>(
    `SELECT DISTINCT ON (gate_id)
            gate_id, status, evidence_type, summary, evidence_ref, payload, recorded_by, recorded_at
       FROM writer_studio_release_evidence
      WHERE release_key = $1 AND evidence_type NOT IN ($2, $3)
      ORDER BY gate_id, recorded_at DESC`,
    [release.release_key, HOLD_EVIDENCE_TYPE, HOLD_LIFTED_EVIDENCE_TYPE],
  );
  const holdRows = await db.query<EvidenceRow>(
    `SELECT gate_id, status, evidence_type, summary, evidence_ref, payload, recorded_by, recorded_at
       FROM writer_studio_release_evidence
      WHERE release_key = $1 AND evidence_type IN ($2, $3)
      ORDER BY recorded_at ASC`,
    [release.release_key, HOLD_EVIDENCE_TYPE, HOLD_LIFTED_EVIDENCE_TYPE],
  );
  const witnessRows = await db.query<EvidenceRow>(
    `SELECT gate_id, status, evidence_type, summary, evidence_ref, payload, recorded_by, recorded_at
       FROM writer_studio_release_evidence
      WHERE release_key = $1 AND evidence_type = $2
      ORDER BY recorded_at DESC
      LIMIT 1`,
    [release.release_key, FOUNDER_WITNESS_EVIDENCE_TYPE],
  );
  const metricRows = await db.query<MetricRow>(
    `SELECT DISTINCT ON (metric_id)
            metric_id, value, numerator, denominator, sample_count, status, notes,
            window_start, window_end, calculated_at
       FROM writer_studio_metric_snapshots
      WHERE release_key = $1
      ORDER BY metric_id, calculated_at DESC`,
    [release.release_key],
  );
  return {
    gates: gateRows.rows,
    holds: holdRows.rows,
    founderWitness: witnessRows.rows[0] ?? null,
    metrics: metricRows.rows,
  };
}

function toFacts(
  release: ReleaseRow,
  evidence: Awaited<ReturnType<typeof readReleaseEvidence>>,
  runtimeMatch: RuntimeMatch,
): ReleaseFacts {
  return {
    status: release.status,
    sourceSha: release.source_sha,
    imageId: release.image_id,
    rollbackPlan: release.rollback_plan,
    gateStatus: Object.fromEntries(evidence.gates.map((row) => [row.gate_id, status(row.status)])),
    founderWitnessStatus: evidence.founderWitness ? status(evidence.founderWitness.status) : null,
    metricStatus: Object.fromEntries(evidence.metrics.map((row) => [row.metric_id, status(row.status)])),
    runtimeMatch,
    openHolds: openHolds(evidence.holds),
  };
}

export async function GET(req: NextRequest) {
  const auth = await checkAdminAuth(req);
  if (!auth.authed) return adminUnauthorized();

  const sha = runtimeSha();
  const releases = await query<ReleaseRow>(
    `SELECT ${RELEASE_COLUMNS}
       FROM writer_studio_releases
      ORDER BY created_at DESC
      LIMIT 12`,
  );

  // D1 — what is running is decided by identity, never by recency.
  const running = releases.rows.find((row) => matchRuntime(sha, row.source_sha) === 'MATCH') ?? null;
  const qualifying = releases.rows.find((row) => QUALIFYING.includes(row.status)) ?? null;
  const focus = qualifying ?? running;
  const candidate = qualifying && qualifying.release_key !== running?.release_key ? qualifying : null;

  const focusMatch: RuntimeMatch = focus ? matchRuntime(sha, focus.source_sha) : 'UNBOUND';
  const evidence = focus ? await readReleaseEvidence({ query }, focus) : null;
  const facts = focus && evidence ? toFacts(focus, evidence, focusMatch) : null;

  const evidenceByGate = new Map((evidence?.gates ?? []).map((item) => [item.gate_id, item]));
  const metricById = new Map((evidence?.metrics ?? []).map((item) => [item.metric_id, item]));

  return NextResponse.json({
    runtime: {
      sha,
      environment: process.env.NODE_ENV ?? 'unknown',
      match: running ? 'MATCH' : focus ? focusMatch : 'UNBOUND',
      observedAt: new Date().toISOString(),
    },
    runningRelease: running,
    candidateRelease: candidate,
    currentRelease: focus,
    recentReleases: releases.rows,
    overall: overallState(facts),
    openHolds: facts?.openHolds ?? [],
    gates: WRITER_STUDIO_RELEASE_GATES.map((gate) => ({
      ...gate,
      evidence: evidenceByGate.get(gate.id) ?? null,
      status: evidenceByGate.get(gate.id)?.status ?? 'grey',
    })),
    metrics: WRITER_STUDIO_METRICS.map((definition) => ({
      ...definition,
      snapshot: metricById.get(definition.id) ?? null,
      status: metricById.get(definition.id)?.status ?? 'grey',
    })),
    founderWitness: evidence?.founderWitness ?? null,
  });
}

export async function POST(req: NextRequest) {
  const auth = await checkAdminAuth(req, ['founder']);
  if (!auth.authed) return adminUnauthorized();

  // D4 — evidence and advancement are attributable acts of the founder's own verified session.
  // The shared admin password is founder-equivalent elsewhere; it is not here.
  if (auth.via !== 'member' || auth.role !== 'founder' || !auth.memberId) {
    return NextResponse.json(
      { error: 'founder_session_required', message: 'Release evidence must be recorded from a signed-in founder session.' },
      { status: 403 },
    );
  }
  const actor = auth.memberId;

  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  const action = body?.action;

  if (action === 'create_release') {
    const releaseKey = String(body?.releaseKey ?? '').trim();
    const title = String(body?.title ?? '').trim();
    const phase = String(body?.phase ?? '').trim();
    const sourceSha = String(body?.sourceSha ?? '').trim().toLowerCase();
    const canonicalParentSha = String(body?.canonicalParentSha ?? '').trim().toLowerCase();
    const rollbackPlan = String(body?.rollbackPlan ?? '').trim();
    const imageId = body?.imageId == null ? null : String(body.imageId).trim();
    if (!releaseKey || !title || !phase || !rollbackPlan) {
      return NextResponse.json({ error: 'missing_release_fields' }, { status: 400 });
    }
    if (!isFullSha(sourceSha)) {
      return NextResponse.json({ error: 'source_sha_must_be_full', message: 'Bind a release to the full 40-character commit SHA.' }, { status: 422 });
    }
    if (!isHexSha(canonicalParentSha)) {
      return NextResponse.json({ error: 'invalid_canonical_parent_sha' }, { status: 422 });
    }
    if (imageId !== null && !isImageId(imageId)) {
      return NextResponse.json({ error: 'invalid_image_id' }, { status: 422 });
    }
    const narrative = validateEvidenceInput({ summary: body?.whatChanged, notes: body?.remainsUncertain });
    const falsifier = validateEvidenceInput({ summary: body?.falsifier });
    for (const check of [narrative, falsifier]) {
      if (!check.ok) return NextResponse.json({ error: 'evidence_not_structural', field: check.field, reason: check.reason }, { status: 422 });
    }
    try {
      await query(
        `INSERT INTO writer_studio_releases
          (release_key, title, phase, candidate_sha, source_sha, image_id, canonical_parent_sha, status,
           rollback_plan, migration_set, feature_flags, what_changed, remains_uncertain, falsifier, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'candidate',$8,$9::jsonb,$10::jsonb,$11,$12,$13,$14)`,
        [
          releaseKey, title, phase, sourceSha.slice(0, 12), sourceSha, imageId, canonicalParentSha,
          rollbackPlan,
          JSON.stringify(body?.migrationSet ?? []),
          JSON.stringify(body?.featureFlags ?? {}),
          body?.whatChanged ?? null,
          body?.remainsUncertain ?? null,
          body?.falsifier ?? null,
          actor,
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
    return NextResponse.json({ ok: true, releaseKey, status: 'candidate' });
  }

  if (action === 'bind_image') {
    const releaseKey = String(body?.releaseKey ?? '').trim();
    const imageId = String(body?.imageId ?? '').trim();
    if (!releaseKey || !isImageId(imageId)) {
      return NextResponse.json({ error: 'invalid_image_binding' }, { status: 400 });
    }
    const result = await query(
      `UPDATE writer_studio_releases SET image_id = $2 WHERE release_key = $1 AND image_id IS NULL`,
      [releaseKey, imageId],
    );
    if (!result.rowCount) {
      return NextResponse.json({ error: 'release_not_found_or_image_already_bound' }, { status: 409 });
    }
    return NextResponse.json({ ok: true, releaseKey, imageId });
  }

  if (action === 'advance_release') {
    const releaseKey = String(body?.releaseKey ?? '').trim();
    const to = String(body?.status ?? '').trim() as ReleaseStatus;
    if (!releaseKey || !(RELEASE_STATUSES as readonly string[]).includes(to)) {
      return NextResponse.json({ error: 'invalid_release_advance' }, { status: 400 });
    }
    for (const field of ['whatChanged', 'remainsUncertain', 'falsifier'] as const) {
      const check = validateEvidenceInput({ summary: body?.[field] });
      if (!check.ok) return NextResponse.json({ error: 'evidence_not_structural', field, reason: check.reason }, { status: 422 });
    }

    // D2 — evaluate and change inside one transaction, with the release row locked,
    // so evidence cannot shift between the check and the write.
    const outcome = await transaction(async (tx) => {
      const locked = await tx.query<ReleaseRow>(
        `SELECT ${RELEASE_COLUMNS} FROM writer_studio_releases WHERE release_key = $1 FOR UPDATE`,
        [releaseKey],
      );
      const release = locked.rows[0];
      if (!release) return { kind: 'not_found' as const };
      const evidence = await readReleaseEvidence(tx as Queryable, release);
      const facts = toFacts(release, evidence, matchRuntime(runtimeSha(), release.source_sha));
      const unmet = advanceRequirements(facts, to);
      if (unmet.length) return { kind: 'refused' as const, from: release.status, unmet };

      await tx.query(
        `UPDATE writer_studio_releases
            SET status = $2,
                what_changed = COALESCE($3, what_changed),
                remains_uncertain = COALESCE($4, remains_uncertain),
                falsifier = COALESCE($5, falsifier)
          WHERE release_key = $1`,
        [releaseKey, to, body?.whatChanged ?? null, body?.remainsUncertain ?? null, body?.falsifier ?? null],
      );
      await tx.query(
        `INSERT INTO writer_studio_release_transitions (release_key, from_status, to_status, requirements, actor)
         VALUES ($1,$2,$3,$4::jsonb,$5)`,
        [
          releaseKey, release.status, to,
          JSON.stringify({
            runtimeMatch: facts.runtimeMatch,
            gateStatus: facts.gateStatus,
            founderWitnessStatus: facts.founderWitnessStatus,
            openHolds: facts.openHolds,
            imageId: facts.imageId,
          }),
          actor,
        ],
      );
      return { kind: 'advanced' as const, from: release.status };
    });

    if (outcome.kind === 'not_found') {
      return NextResponse.json({ error: 'release_not_found' }, { status: 404 });
    }
    if (outcome.kind === 'refused') {
      return NextResponse.json(
        { error: 'release_requirements_unmet', releaseKey, from: outcome.from, to, unmet: outcome.unmet },
        { status: 409 },
      );
    }
    return NextResponse.json({ ok: true, releaseKey, from: outcome.from, status: to });
  }

  if (action === 'record_evidence') {
    const releaseKey = String(body?.releaseKey ?? '').trim();
    const gateId = String(body?.gateId ?? '').trim() as WriterStudioGateId;
    const summary = String(body?.summary ?? '').trim();
    const evidenceType = String(body?.evidenceType ?? '').trim();
    if (!releaseKey || !WRITER_STUDIO_RELEASE_GATES.some((gate) => gate.id === gateId) || !summary || !/^[a-z][a-z0-9_]{0,63}$/.test(evidenceType)) {
      return NextResponse.json({ error: 'invalid_evidence' }, { status: 400 });
    }
    const check = validateEvidenceInput({ summary, payload: body?.payload, evidenceRef: body?.evidenceRef });
    if (!check.ok) {
      return NextResponse.json({ error: 'evidence_not_structural', field: check.field, reason: check.reason }, { status: 422 });
    }
    const isHoldRow = evidenceType === HOLD_EVIDENCE_TYPE || evidenceType === HOLD_LIFTED_EVIDENCE_TYPE;
    if (isHoldRow && !body?.evidenceRef) {
      return NextResponse.json({ error: 'hold_requires_authority_reference', message: 'A hold or its lifting must cite the GitHub record that governs it.' }, { status: 422 });
    }
    const requested = evidenceType === HOLD_EVIDENCE_TYPE ? 'red' : status(body?.status);
    const recorded = effectiveEvidenceStatus(evidenceType, requested);
    try {
      await query(
        `INSERT INTO writer_studio_release_evidence
          (release_key, gate_id, status, evidence_type, summary, evidence_ref, payload, recorded_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)`,
        [releaseKey, gateId, recorded, evidenceType, summary, body?.evidenceRef ?? null, JSON.stringify(body?.payload ?? {}), actor],
      );
    } catch (error) {
      if (pgCode(error) === '23503') return NextResponse.json({ error: 'release_not_found' }, { status: 404 });
      throw error;
    }
    return NextResponse.json({ ok: true, status: recorded, downgraded: recorded !== requested });
  }

  if (action === 'record_metric') {
    const releaseKey = String(body?.releaseKey ?? '').trim();
    const metricId = String(body?.metricId ?? '').trim();
    if (!releaseKey || !WRITER_STUDIO_METRICS.some((metric) => metric.id === metricId)) {
      return NextResponse.json({ error: 'invalid_metric' }, { status: 400 });
    }
    const check = validateEvidenceInput({ notes: body?.notes });
    if (!check.ok) {
      return NextResponse.json({ error: 'evidence_not_structural', field: check.field, reason: check.reason }, { status: 422 });
    }
    for (const field of ['value', 'numerator', 'denominator'] as const) {
      const v = body?.[field];
      if (v != null && !Number.isFinite(Number(v))) return NextResponse.json({ error: 'metric_not_numeric', field }, { status: 422 });
    }
    try {
      await query(
        `INSERT INTO writer_studio_metric_snapshots
          (release_key, metric_id, window_start, window_end, value, numerator,
           denominator, sample_count, status, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          releaseKey, metricId, body?.windowStart ?? null, body?.windowEnd ?? null,
          body?.value ?? null, body?.numerator ?? null, body?.denominator ?? null,
          Number(body?.sampleCount ?? 0), status(body?.status), body?.notes ?? null,
        ],
      );
    } catch (error) {
      if (pgCode(error) === '23503') return NextResponse.json({ error: 'release_not_found' }, { status: 404 });
      throw error;
    }
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: 'unsupported_action' }, { status: 400 });
}
