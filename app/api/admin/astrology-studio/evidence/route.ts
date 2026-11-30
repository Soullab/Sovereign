import { NextRequest, NextResponse } from 'next/server';
import { checkAdminAuth, adminUnauthorized } from '@/lib/admin/adminAuth';
import { query } from '@/lib/db/postgres';
import {
  ASTROLOGY_STUDIO_RELEASE_GATES,
  ASTROLOGY_STUDIO_METRICS,
  ASTROLOGY_STUDIO_RELEASE_STATUSES,
  MAX_TEXT_LENGTH,
  deriveOverall,
  enforceMetricStatus,
  findForbiddenContent,
  greenGateRefusal,
  isSnapshotStale,
  normalizeMetricEvidence,
  releaseAdvanceRefusal,
  shaMatches,
  validateMetricEvidence,
  type AstrologyStudioGateId,
  type StewardshipStatus,
} from '@/lib/astrologyStudio/releaseEvidence';

// ASTRO-PRO-04 evidence frame. Contract: docs/programme/ASTROLOGY-STUDIO-RELEASE-EVIDENCE-01.md.
// GET: founder, cto, operations. POST: founder only. Structural evidence only (ASTRO-METRICS-PRIVACY-01).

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
  id: string;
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

class InputError extends Error {
  constructor(public code: string, public status = 400, public fields: string[] = []) {
    super(code);
  }
}

function runtimeSha(): string {
  return process.env.GIT_COMMIT ?? process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.NEXT_PUBLIC_BUILD_ID ?? 'unknown';
}

function status(value: unknown): StewardshipStatus {
  return value === 'green' || value === 'amber' || value === 'red' ? value : 'grey';
}

/** Optional text field: must be a string when present; capped; never an object. */
function text(body: Record<string, unknown>, key: string, required = false): string | null {
  const raw = body[key];
  if (raw === undefined || raw === null || raw === '') {
    if (required) throw new InputError(`missing_${key}`);
    return null;
  }
  if (typeof raw !== 'string') throw new InputError(`${key}_must_be_string`);
  const value = raw.trim();
  if (!value && required) throw new InputError(`missing_${key}`);
  if (value.length > MAX_TEXT_LENGTH) throw new InputError(`${key}_too_long`);
  return value || null;
}

/** Optional JSON field: must be the given shape when present. */
function json(body: Record<string, unknown>, key: string, shape: 'object' | 'array'): unknown {
  const raw = body[key];
  if (raw === undefined || raw === null) return shape === 'array' ? [] : {};
  const ok = shape === 'array' ? Array.isArray(raw) : typeof raw === 'object' && !Array.isArray(raw);
  if (!ok) throw new InputError(`${key}_must_be_${shape}`);
  return raw;
}

function count(body: Record<string, unknown>, key: string): number | null {
  const raw = body[key];
  if (raw === undefined || raw === null || raw === '') return null;
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
  if (!Number.isFinite(n)) throw new InputError(`${key}_must_be_number`);
  return n;
}

function timestamp(body: Record<string, unknown>, key: string): string | null {
  const raw = body[key];
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string' || !Number.isFinite(Date.parse(raw))) throw new InputError(`${key}_must_be_iso_timestamp`);
  return new Date(raw).toISOString();
}

/** ASTRO-METRICS-PRIVACY-01: scan every caller-supplied value before it reaches the database. */
function refuseContent(values: Record<string, unknown>) {
  const found = findForbiddenContent(values);
  if (found.length) throw new InputError('payload_not_structural', 422, found);
}

async function loadRelease(releaseKey: string): Promise<ReleaseRow> {
  const result = await query<ReleaseRow>(
    `SELECT * FROM astrology_studio_releases WHERE release_key = $1`,
    [releaseKey],
  );
  const release = result.rows[0];
  if (!release) throw new InputError('release_not_found', 404);
  return release;
}

async function loadLatest(releaseKey: string) {
  const evidence = await query<EvidenceRow>(
    `SELECT DISTINCT ON (gate_id)
            id, gate_id, status, evidence_type, summary, evidence_ref, payload,
            recorded_by, recorded_at
       FROM astrology_studio_release_evidence
      WHERE release_key = $1
      ORDER BY gate_id, recorded_at DESC`,
    [releaseKey],
  );
  const witness = await query<EvidenceRow>(
    `SELECT id, gate_id, status, evidence_type, summary, evidence_ref, payload,
            recorded_by, recorded_at
       FROM astrology_studio_release_evidence
      WHERE release_key = $1 AND evidence_type = 'founder_witness'
      ORDER BY recorded_at DESC
      LIMIT 1`,
    [releaseKey],
  );
  const metrics = await query<MetricRow>(
    `SELECT DISTINCT ON (metric_id)
            metric_id, value, numerator, denominator, sample_count, status, notes,
            window_start, window_end, calculated_at
       FROM astrology_studio_metric_snapshots
      WHERE release_key = $1
      ORDER BY metric_id, calculated_at DESC`,
    [releaseKey],
  );
  return { evidence: evidence.rows, founderWitness: witness.rows[0] ?? null, metrics: metrics.rows };
}

function assemble(latest: Awaited<ReturnType<typeof loadLatest>> | null, now = new Date()) {
  const evidenceByGate = new Map((latest?.evidence ?? []).map((item) => [item.gate_id, item]));
  const metricById = new Map((latest?.metrics ?? []).map((item) => [item.metric_id, item]));
  const gates = ASTROLOGY_STUDIO_RELEASE_GATES.map((gate) => ({
    ...gate,
    evidence: evidenceByGate.get(gate.id) ?? null,
    status: evidenceByGate.get(gate.id)?.status ?? ('grey' as StewardshipStatus),
  }));
  const metrics = ASTROLOGY_STUDIO_METRICS.map((definition) => {
    const snapshot = metricById.get(definition.id) ?? null;
    const stale = snapshot ? isSnapshotStale(snapshot.window_start, snapshot.window_end, now) : false;
    // Stale evidence never shows as current; a stale RED stays RED until superseded.
    const recorded = snapshot?.status ?? 'grey';
    const shown: StewardshipStatus = stale && recorded !== 'red' ? 'grey' : recorded;
    return { ...definition, snapshot, stale, status: shown };
  });
  return { gates, metrics };
}

export async function GET(req: NextRequest) {
  // Stewardship readers only: testers and practitioner admins do not read release evidence.
  const auth = await checkAdminAuth(req, ['founder', 'cto', 'operations']);
  if (!auth.authed) return adminUnauthorized();

  try {
    const sha = runtimeSha();
    const releases = await query<ReleaseRow>(
      `SELECT * FROM astrology_studio_releases ORDER BY created_at DESC LIMIT 12`,
    );
    const current = releases.rows[0] ?? null;
    const latest = current ? await loadLatest(current.release_key) : null;
    const { gates, metrics } = assemble(latest);
    const runtimeMatchesCandidate = current ? shaMatches(sha, current.candidate_sha) : false;
    const witnessStatus = latest?.founderWitness?.status ?? 'grey';

    return NextResponse.json({
      runtime: {
        sha,
        environment: process.env.NODE_ENV ?? 'unknown',
        candidateMatch: current ? runtimeMatchesCandidate : null,
        observedAt: new Date().toISOString(),
      },
      overall: deriveOverall({
        releaseStatus: current?.status ?? null,
        runtimeMatchesCandidate,
        witnessStatus,
        gateStatuses: gates.map((g) => g.status),
        metricStatuses: metrics.map((m) => m.status),
        hardRedMetricStatuses: metrics.filter((m) => m.hardRed).map((m) => m.status),
      }),
      currentRelease: current,
      recentReleases: releases.rows,
      gates,
      metrics,
      founderWitness: latest?.founderWitness ?? null,
    });
  } catch (error) {
    console.error('[admin/astrology-studio/evidence] read failed', (error as { code?: string })?.code ?? 'unknown');
    return NextResponse.json({ error: 'evidence_unavailable' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await checkAdminAuth(req, ['founder']);
  if (!auth.authed) return adminUnauthorized();

  const parsed = await req.json().catch(() => null);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }
  const body = parsed as Record<string, unknown>;
  const recorder = auth.memberId ?? auth.role;

  try {
    switch (body.action) {
      case 'create_release': return await createRelease(body, recorder);
      case 'advance_release': return await advanceRelease(body, recorder);
      case 'record_evidence': return await recordEvidence(body, recorder);
      case 'record_metric': return await recordMetric(body);
      default: return NextResponse.json({ error: 'unsupported_action' }, { status: 400 });
    }
  } catch (error) {
    if (error instanceof InputError) {
      return NextResponse.json(
        error.fields.length
          ? {
              error: error.code,
              message: 'ASTRO-METRICS-PRIVACY-01: stewardship evidence must not carry birth data, charts, identities or conversation content.',
              fields: error.fields,
            }
          : { error: error.code },
        { status: error.status },
      );
    }
    console.error('[admin/astrology-studio/evidence] write failed', (error as { code?: string })?.code ?? 'unknown');
    return NextResponse.json({ error: 'evidence_write_failed' }, { status: 500 });
  }
}

async function createRelease(body: Record<string, unknown>, recorder: string) {
  const fields = {
    releaseKey: text(body, 'releaseKey', true),
    title: text(body, 'title', true),
    phase: text(body, 'phase', true),
    candidateSha: text(body, 'candidateSha', true),
    canonicalParentSha: text(body, 'canonicalParentSha', true),
    rollbackPlan: text(body, 'rollbackPlan', true),
    fixtureSet: text(body, 'fixtureSet'),
    interpretationIdentity: text(body, 'interpretationIdentity'),
    whatChanged: text(body, 'whatChanged'),
    remainsUncertain: text(body, 'remainsUncertain'),
    falsifier: text(body, 'falsifier'),
    migrationSet: json(body, 'migrationSet', 'array'),
    featureFlags: json(body, 'featureFlags', 'object'),
    engineIdentity: json(body, 'engineIdentity', 'object'),
    traditionSet: json(body, 'traditionSet', 'array'),
  };
  const releaseStatus = text(body, 'status') ?? 'candidate';
  // A release is created as a declaration, never directly as beta or released.
  if (!['draft', 'candidate'].includes(releaseStatus)) throw new InputError('create_status_must_be_draft_or_candidate');
  refuseContent(fields);

  try {
    await query(
      `INSERT INTO astrology_studio_releases
        (release_key, title, phase, candidate_sha, canonical_parent_sha, status,
         rollback_plan, migration_set, feature_flags, engine_identity, fixture_set,
         interpretation_identity, tradition_set, what_changed,
         remains_uncertain, falsifier, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10::jsonb,$11,$12,$13::jsonb,$14,$15,$16,$17)`,
      [
        fields.releaseKey, fields.title, fields.phase, fields.candidateSha, fields.canonicalParentSha,
        releaseStatus, fields.rollbackPlan,
        JSON.stringify(fields.migrationSet), JSON.stringify(fields.featureFlags),
        JSON.stringify(fields.engineIdentity), fields.fixtureSet, fields.interpretationIdentity,
        JSON.stringify(fields.traditionSet), fields.whatChanged, fields.remainsUncertain,
        fields.falsifier, recorder,
      ],
    );
    await query(
      `INSERT INTO astrology_studio_release_status_events (release_key, from_status, to_status, runtime_sha, changed_by)
       VALUES ($1, NULL, $2, $3, $4)`,
      [fields.releaseKey, releaseStatus, runtimeSha(), recorder],
    );
  } catch (error) {
    if ((error as { code?: string })?.code === '23505') {
      throw new InputError('release_key_already_exists', 409);
    }
    throw error;
  }
  return NextResponse.json({ ok: true, releaseKey: fields.releaseKey });
}

async function advanceRelease(body: Record<string, unknown>, recorder: string) {
  const releaseKey = text(body, 'releaseKey', true)!;
  const target = text(body, 'status', true)!;
  if (!(ASTROLOGY_STUDIO_RELEASE_STATUSES as readonly string[]).includes(target)) {
    throw new InputError('invalid_release_status');
  }
  const updates = {
    whatChanged: text(body, 'whatChanged'),
    remainsUncertain: text(body, 'remainsUncertain'),
    falsifier: text(body, 'falsifier'),
  };
  refuseContent(updates);

  const release = await loadRelease(releaseKey);
  const latest = await loadLatest(releaseKey);
  const { gates, metrics } = assemble(latest);
  const sha = runtimeSha();
  const refusal = releaseAdvanceRefusal(target, {
    runtimeMatchesCandidate: shaMatches(sha, release.candidate_sha),
    witnessStatus: latest.founderWitness?.status ?? 'grey',
    gateStatuses: gates.map((g) => g.status),
    metricStatuses: metrics.map((m) => m.status),
  });
  if (refusal) throw new InputError(refusal, 409);

  await query(
    `UPDATE astrology_studio_releases
        SET status = $2,
            what_changed = COALESCE($3, what_changed),
            remains_uncertain = COALESCE($4, remains_uncertain),
            falsifier = COALESCE($5, falsifier)
      WHERE release_key = $1`,
    [releaseKey, target, updates.whatChanged, updates.remainsUncertain, updates.falsifier],
  );
  await query(
    `INSERT INTO astrology_studio_release_status_events (release_key, from_status, to_status, runtime_sha, changed_by)
     VALUES ($1, $2, $3, $4, $5)`,
    [releaseKey, release.status, target, sha, recorder],
  );
  return NextResponse.json({ ok: true, releaseKey, status: target });
}

async function recordEvidence(body: Record<string, unknown>, recorder: string) {
  const releaseKey = text(body, 'releaseKey', true)!;
  const gateId = text(body, 'gateId', true) as AstrologyStudioGateId;
  if (!ASTROLOGY_STUDIO_RELEASE_GATES.some((gate) => gate.id === gateId)) throw new InputError('invalid_gate');
  const fields = {
    evidenceType: text(body, 'evidenceType', true),
    summary: text(body, 'summary', true),
    evidenceRef: text(body, 'evidenceRef'),
    resolvesEvidenceId: text(body, 'resolvesEvidenceId'),
    payload: json(body, 'payload', 'object') as Record<string, unknown>,
  };
  refuseContent(fields);
  const requested = status(body.status);

  const release = await loadRelease(releaseKey);
  if (requested === 'green') {
    const latest = await query<{ id: string; status: StewardshipStatus }>(
      `SELECT id, status FROM astrology_studio_release_evidence
        WHERE release_key = $1 AND gate_id = $2
        ORDER BY recorded_at DESC LIMIT 1`,
      [releaseKey, gateId],
    );
    const payloadSha = fields.payload.candidateSha;
    const refusal = greenGateRefusal({
      gateId,
      evidenceRef: fields.evidenceRef,
      payloadCandidateSha: typeof payloadSha === 'string' ? payloadSha : null,
      releaseCandidateSha: release.candidate_sha,
      runtimeMatchesCandidate: shaMatches(runtimeSha(), release.candidate_sha),
      latest: latest.rows[0] ?? null,
      resolvesEvidenceId: fields.resolvesEvidenceId,
    });
    if (refusal) throw new InputError(refusal, 409);
  }

  const payload = fields.resolvesEvidenceId
    ? { ...fields.payload, resolvesEvidenceId: fields.resolvesEvidenceId }
    : fields.payload;
  await query(
    `INSERT INTO astrology_studio_release_evidence
      (release_key, gate_id, status, evidence_type, summary, evidence_ref, payload, recorded_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)`,
    [releaseKey, gateId, requested, fields.evidenceType, fields.summary, fields.evidenceRef, JSON.stringify(payload), recorder],
  );
  return NextResponse.json({ ok: true, status: requested });
}

async function recordMetric(body: Record<string, unknown>) {
  const releaseKey = text(body, 'releaseKey', true)!;
  const metricId = text(body, 'metricId', true)!;
  if (!ASTROLOGY_STUDIO_METRICS.some((metric) => metric.id === metricId)) throw new InputError('invalid_metric');
  const notes = text(body, 'notes');
  refuseContent({ notes });
  const windowStart = timestamp(body, 'windowStart');
  const windowEnd = timestamp(body, 'windowEnd');
  if (windowStart && windowEnd && windowEnd < windowStart) throw new InputError('window_end_before_start');

  const raw = {
    value: count(body, 'value'),
    numerator: count(body, 'numerator'),
    denominator: count(body, 'denominator'),
    sampleCount: count(body, 'sampleCount') ?? 0,
  };
  const invalid = validateMetricEvidence(metricId, raw);
  if (invalid) throw new InputError(invalid);
  const evidence = normalizeMetricEvidence(metricId, raw);
  const metricStatus = enforceMetricStatus(metricId, status(body.status), evidence);

  await loadRelease(releaseKey);
  await query(
    `INSERT INTO astrology_studio_metric_snapshots
      (release_key, metric_id, window_start, window_end, value, numerator,
       denominator, sample_count, status, notes)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [
      releaseKey, metricId, windowStart, windowEnd, evidence.value, evidence.numerator,
      evidence.denominator, evidence.sampleCount, metricStatus, notes,
    ],
  );
  return NextResponse.json({ ok: true, status: metricStatus });
}
