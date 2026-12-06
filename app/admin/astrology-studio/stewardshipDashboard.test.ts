import fs from 'node:fs';
import path from 'node:path';
import {
  ASTROLOGY_STUDIO_METRICS,
  ASTROLOGY_STUDIO_RELEASE_GATES,
  ASTROLOGY_FOUNDER_WITNESS_STEPS,
  deriveOverall,
  enforceMetricStatus,
  findForbiddenContent,
  gateRecordRefusal,
  readTimeGateStatus,
  isSnapshotStale,
  normalizeMetricEvidence,
  releaseAdvanceRefusal,
  shaMatches,
  validateMetricEvidence,
} from '@/lib/astrologyStudio/releaseEvidence';
import { matchRule } from '@/config/accessMatrix';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const page = read('app/admin/astrology-studio/page.tsx');
const migration = read('database/migrations/20261130000001_astrology_studio_release_evidence.sql');
const rollback = read('database/migrations/20261130000001_astrology_studio_release_evidence_rollback.rollback');

describe('Astrology Studio stewardship dashboard boundary (ASTRO-PRO-04)', () => {
  it('lives under the admin surface, reads only the admin evidence endpoint, and takes the server verdict', () => {
    expect(page).toContain("adminFetch('/api/admin/astrology-studio/evidence'");
    expect(page).toContain('Astrology Studio Stewardship');
    expect(page).toContain('Meaningful Return');
    expect(page).toContain('Grey means insufficient evidence, not pass.');
    expect(page).toContain('Not applicable — no billing');
    expect(page).toContain("payload?.overall ?? 'grey'");
    expect(page).not.toMatch(/\/api\/astrology\//);
  });

  it('is admin-gated in the access matrix', () => {
    expect(matchRule('/api/admin/astrology-studio/evidence')?.rolesAnyOf).toEqual(['admin']);
    expect(matchRule('/admin/astrology-studio')?.rolesAnyOf).toContain('admin');
  });

  it('stores structural evidence only: no birth, chart, identity or conversation columns', () => {
    for (const table of [
      'astrology_studio_releases',
      'astrology_studio_release_evidence',
      'astrology_studio_metric_snapshots',
      'astrology_studio_release_status_events',
    ]) {
      expect(migration).toContain(`CREATE TABLE IF NOT EXISTS ${table}`);
    }
    const ddl = migration.replace(/--.*$/gm, '').replace(/COMMENT ON[\s\S]*$/m, '');
    expect(ddl).not.toMatch(/birth|latitude|longitude|natal|placement|member_id|chart_id|partner/i);
    expect(ddl).not.toMatch(/prompt_|response_|conversation|transcript|reflection_text/i);
    expect(migration).not.toMatch(/REFERENCES\s+(members|astrology_pro_|astro_pro_)/i);
  });

  it('enforces append-only in the database and has a refusing rollback', () => {
    expect(migration).not.toMatch(/ON DELETE CASCADE/);
    for (const table of ['astrology_studio_release_evidence', 'astrology_studio_metric_snapshots', 'astrology_studio_release_status_events']) {
      expect(migration).toMatch(new RegExp(`BEFORE UPDATE OR DELETE ON ${table}\\s+FOR EACH ROW EXECUTE FUNCTION astrology_studio_refuse_mutation`));
    }
    expect(migration).toMatch(/CHECK \(numerator IS NULL OR denominator IS NULL OR numerator <= denominator\)/);
    for (const table of ['astrology_studio_releases', 'astrology_studio_release_evidence', 'astrology_studio_metric_snapshots', 'astrology_studio_release_status_events']) {
      expect(migration).toMatch(new RegExp(`BEFORE TRUNCATE ON ${table}\\s+FOR EACH STATEMENT`));
    }
    expect(migration).toMatch(/BEFORE UPDATE OR DELETE ON astrology_studio_releases\s+FOR EACH ROW EXECUTE FUNCTION astrology_studio_guard_release_identity/);
    expect(rollback).toMatch(/RAISE EXCEPTION 'Refusing rollback/);
    expect(rollback).toContain('DROP TABLE IF EXISTS astrology_studio_release_status_events');
  });

  it('carries the contract definitions: G0–G10, NS + T1–T10, witness walk', () => {
    expect(ASTROLOGY_STUDIO_RELEASE_GATES.map((g) => g.id)).toEqual(
      ['G0', 'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8', 'G9', 'G10'],
    );
    expect(ASTROLOGY_STUDIO_RELEASE_GATES.filter((g) => g.immediateStop).map((g) => g.id)).toEqual(
      ['G0', 'G2', 'G3', 'G5', 'G6', 'G9'],
    );
    expect(ASTROLOGY_STUDIO_METRICS.map((m) => m.code)).toEqual(
      ['NS', 'T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8', 'T9', 'T10'],
    );
    expect(ASTROLOGY_FOUNDER_WITNESS_STEPS.join(' ')).toMatch(/never a real third party/);
  });
});

describe('ASTRO-METRICS-PRIVACY-01 content guard', () => {
  it('refuses keys that would carry member or chart content, at any reachable depth', () => {
    expect(findForbiddenContent({ birthDate: 'x' })).toEqual(['birthDate: forbidden key']);
    expect(findForbiddenContent({ run: { latitude: 1, chart_id: 'c' } })).toEqual([
      'run.latitude: forbidden key',
      'run.chart_id: forbidden key',
    ]);
    expect(findForbiddenContent({ samples: [{ prompt: 'p' }] })).toEqual(['samples[0].prompt: forbidden key']);
    expect(findForbiddenContent({ memberId: "m", email: "e" })).toHaveLength(2);
    expect(findForbiddenContent({ partnerBirthDate: "x" })).toEqual(["partnerBirthDate: forbidden key"]);
  });

  it('refuses personal values even under innocent keys or in free text', () => {
    expect(findForbiddenContent({ summary: 'client was born on a Tuesday' })).toEqual(['summary: birth reference']);
    expect(findForbiddenContent({ summary: 'checked 1985-03-02 14:30 Chicago' })).toEqual(['summary: historic date']);
    expect(findForbiddenContent({ notes: 'contact a@b.example' })).toEqual(['notes: email']);
    expect(findForbiddenContent({ fixtureSet: '40.71280, -74.00600' })).toEqual(['fixtureSet: coordinates']);
    expect(findForbiddenContent({ summary: 'at 41°52′ N' })).toEqual(['summary: coordinates']);
    expect(findForbiddenContent({ summary: 'MAIA said Sun 14°22 Leo' })).toEqual(['summary: chart placement']);
    // Identity keys are refused even with numeric values; content keys refused with string values.
    expect(findForbiddenContent({ lat: 41.8 })).toEqual(['lat: forbidden key']);
    expect(findForbiddenContent({ placements: 'Sun Leo' })).toEqual(['placements: forbidden key']);
  });

  it('refuses nesting deeper than the scan instead of passing it', () => {
    const deep = { a: { b: { c: { d: { e: { f: { g: 'x' } } } } } } };
    expect(findForbiddenContent({ payload: deep }).some((p) => p.includes('nested too deep'))).toBe(true);
  });

  it('accepts structural evidence, including structural keys the old guard refused', () => {
    expect(findForbiddenContent({
      method: 'reference-suite',
      candidateSha: '478b2aaec',
      passed: 42,
      failed: 0,
      engine: { 'astronomy-engine': '2.1.19' },
      error_message: 'timeout',
      prompt_module_hash: 'abc123',
      interpretation_identity: 'def456',
      astro_pro_natal_chart_enabled: true,
      reference_positions_passed: 12,
      summary: 'T1 reference suite passed on 2026-11-30 against fixture set f00d',
      // Keys the re-review found wrongly refused:
      physicalPhone: true,
      iphone_witness: 'PASS',
      conversationRestored: true,
      fabricatedPlacements: 0,
      chart_identity_incidents: 0,
      birthTimeUnknownFixturesPassed: 14,
      personas_tested: 3,
      tolerance: '0.0004, 0.0012 deg',
      note: 'Born-digital fixtures only',
    })).toEqual([]);
    expect(findForbiddenContent({ evidenceRef: 'git@github.com:Soullab/Sovereign.git#c9ac44b62' })).toEqual([]);
    expect(findForbiddenContent({ notes: 'git@github.com:x' })).toEqual(['notes: email']);
  });
});

describe('metric evidence cannot claim more than it shows', () => {
  const base = { value: null, numerator: null, denominator: null, sampleCount: 10, hasWindow: true };

  it('forces RED on any hard-red count above zero, and GREY when the count is missing', () => {
    expect(enforceMetricStatus('consent_incidents', 'green', { ...base, value: 1 })).toBe('red');
    expect(enforceMetricStatus('consent_incidents', 'green', base)).toBe('grey');
    expect(enforceMetricStatus('consent_incidents', 'green', { ...base, value: 0 })).toBe('green');
  });

  it('forces RED below the denominator, and GREY when a hard-red percent lacks numerator/denominator', () => {
    expect(enforceMetricStatus('calculation_integrity', 'green', { ...base, numerator: 99, denominator: 100 })).toBe('red');
    expect(enforceMetricStatus('calculation_integrity', 'green', { ...base, value: 50 })).toBe('grey');
    expect(enforceMetricStatus('calculation_integrity', 'green', { ...base, numerator: 100, denominator: 100 })).toBe('green');
  });

  it('never lets GREEN stand without a sample or a window, and unknown metrics stay grey', () => {
    expect(enforceMetricStatus('source_provenance', 'green', { ...base, sampleCount: 0 })).toBe('grey');
    expect(enforceMetricStatus('source_provenance', 'green', { ...base, hasWindow: false })).toBe('grey');
    expect(enforceMetricStatus('not_a_metric', 'green', base)).toBe('grey');
  });

  it('rejects impossible numbers and derives percent from numerator/denominator', () => {
    expect(validateMetricEvidence('calculation_integrity', { ...base, numerator: 0, denominator: 0 })).toBe('denominator_must_be_positive');
    expect(validateMetricEvidence('calculation_integrity', { ...base, numerator: 5, denominator: 4 })).toBe('numerator_exceeds_denominator');
    expect(validateMetricEvidence('calculation_integrity', { ...base, numerator: -1, denominator: 4 })).toBe('invalid_numerator_or_denominator');
    expect(validateMetricEvidence('calculation_integrity', { ...base, numerator: 1.5, denominator: 4 })).toBe('invalid_numerator_or_denominator');
    expect(validateMetricEvidence('calculation_integrity', { ...base, numerator: 1, denominator: 2 ** 60 })).toBe('invalid_numerator_or_denominator');
    expect(validateMetricEvidence('consent_incidents', { ...base, value: -1 })).toBe('count_must_be_non_negative_integer');
    expect(validateMetricEvidence('source_provenance', { ...base, value: 150 })).toBe('percent_must_be_0_to_100');
    expect(normalizeMetricEvidence('calculation_integrity', { ...base, numerator: 19, denominator: 20 }).value).toBe(95);
  });

  it('treats a snapshot older than its own window, or with no window, as stale', () => {
    const now = new Date('2026-12-31T00:00:00Z');
    expect(isSnapshotStale('2026-11-01T00:00:00Z', '2026-11-08T00:00:00Z', now)).toBe(true);
    expect(isSnapshotStale('2026-12-01T00:00:00Z', '2026-12-30T00:00:00Z', now)).toBe(false);
    expect(isSnapshotStale(null, null, now)).toBe(true);
  });
});

describe('gate and release status cannot outrun evidence (contract §2, §8, §9)', () => {
  const record = {
    gateId: 'G1' as const,
    requested: 'green' as const,
    evidenceType: 'ci',
    evidenceRef: 'ci-run-123',
    payloadCandidateSha: '478b2aaec',
    releaseCandidateSha: '478b2aaec1234',
    runtimeMatchesCandidate: false,
    latest: null,
    resolvesEvidenceId: null,
  };
  const red = { id: 'red-1', status: 'red' as const };

  it('requires an evidence reference and the candidate SHA for GREEN', () => {
    expect(gateRecordRefusal(record)).toBeNull();
    expect(gateRecordRefusal({ ...record, evidenceRef: null })).toBe('green_requires_evidence_ref');
    expect(gateRecordRefusal({ ...record, payloadCandidateSha: 'deadbeef00' })).toBe('green_requires_matching_candidate_sha');
    expect(gateRecordRefusal({ ...record, payloadCandidateSha: null })).toBe('green_requires_matching_candidate_sha');
  });

  it('never lets grey or amber erase a RED; only a record naming the RED resolves it', () => {
    expect(gateRecordRefusal({ ...record, latest: red })).toBe('must_resolve_prior_red');
    expect(gateRecordRefusal({ ...record, latest: red, requested: 'grey' })).toBe('must_resolve_prior_red');
    expect(gateRecordRefusal({ ...record, latest: red, requested: 'amber' })).toBe('must_resolve_prior_red');
    expect(gateRecordRefusal({ ...record, latest: red, requested: 'red' })).toBeNull();
    expect(gateRecordRefusal({ ...record, latest: red, resolvesEvidenceId: 'red-1' })).toBeNull();
    expect(gateRecordRefusal({ ...record, latest: red, resolvesEvidenceId: 'other-row' })).toBe('must_resolve_prior_red');
  });

  it('binds G9 and the founder witness to the running artifact, and the witness to G7', () => {
    expect(gateRecordRefusal({ ...record, gateId: 'G9' })).toBe('green_requires_runtime_match');
    expect(gateRecordRefusal({ ...record, gateId: 'G7', evidenceType: 'founder_witness' })).toBe('green_requires_runtime_match');
    expect(gateRecordRefusal({ ...record, gateId: 'G7', evidenceType: 'founder_witness', runtimeMatchesCandidate: true })).toBeNull();
    expect(gateRecordRefusal({ ...record, gateId: 'G4', evidenceType: 'founder_witness', runtimeMatchesCandidate: true })).toBe('founder_witness_must_be_recorded_on_G7');
  });

  it('re-checks G9 at read time when production drifts from the candidate', () => {
    expect(readTimeGateStatus('G9', 'green', false, 'beta')).toBe('red');
    expect(readTimeGateStatus('G9', 'green', false, 'candidate')).toBe('grey');
    expect(readTimeGateStatus('G9', 'green', true, 'beta')).toBe('green');
    expect(readTimeGateStatus('G1', 'green', false, 'beta')).toBe('green');
  });

  it('never matches an unknown or short SHA', () => {
    expect(shaMatches('unknown', 'unknown')).toBe(false);
    expect(shaMatches('478b2', '478b2aaec')).toBe(false);
    expect(shaMatches('478b2aaec', '478b2aaec1234')).toBe(true);
  });

  const allGreen = {
    runtimeMatchesCandidate: true,
    witnessStatus: 'green' as const,
    gateStatuses: Array(11).fill('green'),
    metricStatuses: Array(11).fill('green'),
    hardRedMetricStatuses: Array(7).fill('green'),
  };

  it('allows only defined transitions; rolled_back is terminal', () => {
    expect(releaseAdvanceRefusal('rolled_back', 'released', allGreen)).toBe('transition_not_allowed');
    expect(releaseAdvanceRefusal('released', 'draft', allGreen)).toBe('transition_not_allowed');
    expect(releaseAdvanceRefusal('candidate', 'released', allGreen)).toBe('transition_not_allowed');
    expect(releaseAdvanceRefusal('candidate', 'held', { ...allGreen, witnessStatus: 'red' })).toBeNull();
  });

  it('refuses beta or released without runtime match, green witness and no RED', () => {
    expect(releaseAdvanceRefusal('beta', 'released', allGreen)).toBeNull();
    expect(releaseAdvanceRefusal('beta', 'released', { ...allGreen, witnessStatus: 'grey' })).toBe('founder_witness_not_green');
    expect(releaseAdvanceRefusal('founder_witness', 'beta', { ...allGreen, runtimeMatchesCandidate: false })).toBe('runtime_does_not_match_candidate');
    expect(releaseAdvanceRefusal('founder_witness', 'beta', { ...allGreen, metricStatuses: ['red'] })).toBe('red_gate_or_metric');
    expect(releaseAdvanceRefusal('beta', 'released', { ...allGreen, gateStatuses: ['green', 'grey'] })).toBe('all_gates_must_be_green');
    expect(releaseAdvanceRefusal('beta', 'released', { ...allGreen, hardRedMetricStatuses: ['grey'] })).toBe('hard_red_metrics_must_be_green');
  });

  it('derives overall GREEN only from complete evidence, and RED from any red metric', () => {
    const inputs = { ...allGreen, releaseStatus: 'candidate' };
    expect(deriveOverall(inputs)).toBe('green');
    expect(deriveOverall({ ...inputs, metricStatuses: ['red'] })).toBe('red');
    expect(deriveOverall({ ...inputs, witnessStatus: 'grey' })).toBe('grey');
    expect(deriveOverall({ ...inputs, hardRedMetricStatuses: ['grey'] })).toBe('grey');
    expect(deriveOverall({ ...inputs, releaseStatus: null })).toBe('grey');
    expect(deriveOverall({ ...inputs, runtimeMatchesCandidate: false, releaseStatus: 'beta' })).toBe('red');
  });
});
