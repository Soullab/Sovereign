/**
 * Astrology Studio stewardship evidence route (ASTRO-PRO-04, Soullab/Sovereign#1893).
 * Exercises the handler itself: authorization, the privacy guard, input validation
 * and the evidence-binding refusals. The database is mocked.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { NextRequest, NextResponse } from 'next/server';

const mockCheck = jest.fn<(...a: unknown[]) => Promise<{ authed: boolean; memberId?: string; role?: string }>>();
jest.mock('@/lib/admin/adminAuth', () => ({
  __esModule: true,
  checkAdminAuth: (...a: unknown[]) => mockCheck(...a),
  adminUnauthorized: () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
}));

const mockQuery = jest.fn<(sql: string, params?: unknown[]) => Promise<{ rows: unknown[]; rowCount?: number }>>();
jest.mock('@/lib/db/postgres', () => ({
  __esModule: true,
  query: (sql: string, params?: unknown[]) => mockQuery(sql, params),
}));

import { GET, POST } from '../astrology-studio/evidence/route';

const URL = 'http://localhost/api/admin/astrology-studio/evidence';
const post = (body: unknown) =>
  POST(new NextRequest(URL, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));

const RELEASE = { release_key: 'A1', candidate_sha: '478b2aaec1234', status: 'candidate' };

/** Routes SQL to canned rows: a release exists, nothing else has been recorded. */
function database({ latestGate = null as null | { id: string; status: string } } = {}) {
  mockQuery.mockImplementation(async (sql: string) => {
    if (/FROM astrology_studio_releases WHERE release_key/.test(sql)) return { rows: [RELEASE] };
    if (/WHERE release_key = \$1 AND gate_id = \$2/.test(sql)) return { rows: latestGate ? [latestGate] : [] };
    return { rows: [], rowCount: 1 };
  });
}

const inserts = () => mockQuery.mock.calls.filter(([sql]) => /^\s*INSERT/.test(sql));

describe('/api/admin/astrology-studio/evidence', () => {
  beforeEach(() => {
    mockCheck.mockReset();
    mockQuery.mockReset();
    delete process.env.GIT_COMMIT;
  });

  it('GET refuses when auth fails and asks only for stewardship roles', async () => {
    mockCheck.mockResolvedValue({ authed: false });
    const res = await GET(new NextRequest(URL));
    expect(res.status).toBe(401);
    expect([...(mockCheck.mock.calls[0][1] as string[])].sort()).toEqual(['cto', 'founder', 'operations']);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('POST requires the founder and touches nothing otherwise', async () => {
    mockCheck.mockResolvedValue({ authed: false });
    const res = await post({ action: 'record_metric', releaseKey: 'A1', metricId: 'consent_incidents', value: 0 });
    expect(res.status).toBe(401);
    expect(mockCheck.mock.calls[0][1]).toEqual(['founder']);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('GET with no release reports overall GREY, never GREEN', async () => {
    mockCheck.mockResolvedValue({ authed: true, role: 'founder' });
    mockQuery.mockResolvedValue({ rows: [] });
    const res = await GET(new NextRequest(URL));
    const body = await res.json() as { overall: string; gates: Array<{ status: string }> };
    expect(res.status).toBe(200);
    expect(body.overall).toBe('grey');
    expect(body.gates.every((g) => g.status === 'grey')).toBe(true);
  });

  describe('as founder', () => {
    beforeEach(() => {
      mockCheck.mockResolvedValue({ authed: true, role: 'founder', memberId: 'founder-1' });
      database();
    });

    it('refuses birth data hidden in a text field typed as an object (422, nothing stored)', async () => {
      const res = await post({
        action: 'create_release', releaseKey: 'A2', title: 't', phase: 'p', candidateSha: '478b2aaec',
        canonicalParentSha: '478b2aaec', rollbackPlan: 'r', fixtureSet: { birthDate: '1985-03-02' },
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'fixtureSet_must_be_string' });
      expect(inserts()).toHaveLength(0);
    });

    it('refuses personal content in free text and in payload keys (422)', async () => {
      const a = await post({ action: 'record_evidence', releaseKey: 'A1', gateId: 'G1', evidenceType: 'ci', summary: 'tested on a client born 1985' });
      expect(a.status).toBe(422);
      const b = await post({ action: 'record_evidence', releaseKey: 'A1', gateId: 'G1', evidenceType: 'ci', summary: 's', payload: { chart_id: 'x' } });
      expect(b.status).toBe(422);
      expect(inserts()).toHaveLength(0);
    });

    it('refuses a GREEN gate that is not bound to the candidate SHA (409)', async () => {
      const res = await post({ action: 'record_evidence', releaseKey: 'A1', gateId: 'G1', evidenceType: 'ci', summary: 's', status: 'green', evidenceRef: 'run-1', payload: {} });
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'green_requires_matching_candidate_sha' });
    });

    it('refuses G9 GREEN when the running artifact does not match (409)', async () => {
      process.env.GIT_COMMIT = 'ffffffffffff';
      const res = await post({ action: 'record_evidence', releaseKey: 'A1', gateId: 'G9', evidenceType: 'deploy', summary: 's', status: 'green', evidenceRef: 'deploy-1', payload: { candidateSha: '478b2aaec' } });
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'g9_green_requires_runtime_match' });
    });

    it('records a bound GREEN gate', async () => {
      const res = await post({ action: 'record_evidence', releaseKey: 'A1', gateId: 'G1', evidenceType: 'ci', summary: 'reference suites passed', status: 'green', evidenceRef: 'run-1', payload: { candidateSha: '478b2aaec' } });
      expect(res.status).toBe(200);
      expect(inserts()).toHaveLength(1);
    });

    it('returns 400, not 500, for an invalid window timestamp or fractional count', async () => {
      const a = await post({ action: 'record_metric', releaseKey: 'A1', metricId: 'consent_incidents', value: 0, windowStart: 'abc' });
      expect(a.status).toBe(400);
      const b = await post({ action: 'record_metric', releaseKey: 'A1', metricId: 'calculation_integrity', numerator: 1.5, denominator: 4 });
      expect(b.status).toBe(400);
      expect(inserts()).toHaveLength(0);
    });

    it('stores a hard-red count above zero as RED whatever status was requested', async () => {
      const res = await post({ action: 'record_metric', releaseKey: 'A1', metricId: 'consent_incidents', value: 1, sampleCount: 3, status: 'green' });
      expect(await res.json()).toEqual({ ok: true, status: 'red' });
    });

    it('refuses to mark a release released without a green founder witness (409)', async () => {
      process.env.GIT_COMMIT = '478b2aaec1234';
      const res = await post({ action: 'advance_release', releaseKey: 'A1', status: 'released' });
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'founder_witness_not_green' });
      expect(mockQuery.mock.calls.some(([sql]) => /UPDATE astrology_studio_releases/.test(sql))).toBe(false);
    });

    it('records every permitted status change as an event', async () => {
      const res = await post({ action: 'advance_release', releaseKey: 'A1', status: 'held' });
      expect(res.status).toBe(200);
      expect(inserts().some(([sql]) => /astrology_studio_release_status_events/.test(sql))).toBe(true);
    });

    it('does not create a release directly as released', async () => {
      const res = await post({
        action: 'create_release', releaseKey: 'A3', title: 't', phase: 'p', candidateSha: '478b2aaec',
        canonicalParentSha: '478b2aaec', rollbackPlan: 'r', status: 'released',
      });
      expect(res.status).toBe(400);
    });
  });
});
