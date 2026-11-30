import fs from 'node:fs';
import path from 'node:path';
import {
  ASTROLOGY_STUDIO_METRICS,
  ASTROLOGY_STUDIO_RELEASE_GATES,
  ASTROLOGY_FOUNDER_WITNESS_STEPS,
  enforceMetricStatus,
  findForbiddenPayloadKeys,
} from '@/lib/astrologyStudio/releaseEvidence';
import { matchRule } from '@/config/accessMatrix';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const page = read('app/admin/astrology-studio/page.tsx');
const route = read('app/api/admin/astrology-studio/evidence/route.ts');
const migration = read('database/migrations/20261130000001_astrology_studio_release_evidence.sql');
const rollback = read('database/migrations/20261130000001_astrology_studio_release_evidence_rollback.rollback');

describe('Astrology Studio stewardship dashboard boundary (ASTRO-PRO-04)', () => {
  it('lives under the admin surface and reads only the admin evidence endpoint', () => {
    expect(page).toContain("adminFetch('/api/admin/astrology-studio/evidence'");
    expect(page).toContain('Astrology Studio Stewardship');
    expect(page).toContain('Meaningful Return');
    expect(page).toContain('Grey means insufficient evidence, not pass.');
    expect(page).toContain('Not applicable — no billing');
    expect(page).not.toMatch(/\/api\/astrology\//);
  });

  it('is admin-gated in the access matrix, and the handler checks admin and founder', () => {
    expect(matchRule('/api/admin/astrology-studio/evidence')?.rolesAnyOf).toEqual(['admin']);
    expect(matchRule('/admin/astrology-studio')?.rolesAnyOf).toContain('admin');
    expect(route).toMatch(/export async function GET[\s\S]*?checkAdminAuth\(req\)/);
    expect(route).toMatch(/export async function POST[\s\S]*?checkAdminAuth\(req, \['founder'\]\)/);
  });

  it('stores structural evidence only: no birth, chart, identity or conversation columns', () => {
    for (const table of ['astrology_studio_releases', 'astrology_studio_release_evidence', 'astrology_studio_metric_snapshots']) {
      expect(migration).toContain(`CREATE TABLE IF NOT EXISTS ${table}`);
    }
    const columns = migration.replace(/--.*$/gm, '').replace(/COMMENT ON[\s\S]*$/m, '');
    expect(columns).not.toMatch(/birth|latitude|longitude|natal|placement|member_id|chart_id|partner/i);
    expect(columns).not.toMatch(/prompt_|response_|conversation|transcript|reflection_text/i);
    expect(migration).not.toMatch(/REFERENCES\s+(members|astrology_pro_|astro_pro_)/i);
  });

  it('keeps evidence append-only against release deletion and has a refusing rollback', () => {
    expect(migration).not.toMatch(/ON DELETE CASCADE/);
    expect(rollback).toMatch(/RAISE EXCEPTION 'Refusing rollback/);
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

describe('ASTRO-METRICS-PRIVACY-01 payload guard', () => {
  it('refuses payload keys that would carry member or chart content', () => {
    expect(findForbiddenPayloadKeys({ birthDate: 'x' })).toEqual(['birthDate']);
    expect(findForbiddenPayloadKeys({ run: { latitude: 1, chart_id: 'c' } })).toEqual(['run.latitude', 'run.chart_id']);
    expect(findForbiddenPayloadKeys({ samples: [{ prompt: 'p' }] })).toEqual(['samples[0].prompt']);
    expect(findForbiddenPayloadKeys({ memberId: 'm' })).toEqual(['memberId']);
  });

  it('accepts structural payloads', () => {
    expect(findForbiddenPayloadKeys({
      method: 'reference-suite',
      sha: '478b2aaec',
      passed: 42,
      failed: 0,
      engine: { 'astronomy-engine': '2.1.19' },
      error_message: 'timeout',
    })).toEqual([]);
  });
});

describe('metric status cannot be better than the evidence', () => {
  const base = { value: null, numerator: null, denominator: null, sampleCount: 10 };

  it('forces RED on any hard-red count above zero', () => {
    expect(enforceMetricStatus('consent_incidents', 'green', { ...base, value: 1 })).toBe('red');
    expect(enforceMetricStatus('chart_identity_incidents', 'amber', { ...base, value: 2 })).toBe('red');
  });

  it('forces RED on any hard-red percent below its denominator', () => {
    expect(enforceMetricStatus('calculation_integrity', 'green', { ...base, numerator: 99, denominator: 100 })).toBe('red');
    expect(enforceMetricStatus('calculation_integrity', 'green', { ...base, numerator: 100, denominator: 100 })).toBe('green');
  });

  it('never lets GREEN stand without a sample, and unknown metrics stay grey', () => {
    expect(enforceMetricStatus('source_provenance', 'green', { ...base, sampleCount: 0 })).toBe('grey');
    expect(enforceMetricStatus('not_a_metric', 'green', base)).toBe('grey');
  });
});
