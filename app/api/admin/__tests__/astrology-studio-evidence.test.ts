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
/** Records which statements ran inside a transaction, and in which transaction. */
const txLog: Array<{ tx: number; sql: string }> = [];
let txCounter = 0;
jest.mock('@/lib/db/postgres', () => ({
  __esModule: true,
  query: (sql: string, params?: unknown[]) => mockQuery(sql, params),
  transaction: async (cb: (db: { query: (s: string, p?: unknown[]) => unknown }) => Promise<unknown>) => {
    const tx = ++txCounter;
    return cb({ query: (sql: string, params?: unknown[]) => { txLog.push({ tx, sql }); return mockQuery(sql, params); } });
  },
}));

import { GET, POST } from '../astrology-studio/evidence/route';

const URL = 'http://localhost/api/admin/astrology-studio/evidence';
const post = (body: unknown) =>
  POST(new NextRequest(URL, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));

let RELEASE = { release_key: 'A1', candidate_sha: '478b2aaec1234', status: 'candidate' };

/** Routes SQL to canned rows: a release exists, nothing else has been recorded. */
function database({ latestGate = null as null | { id: string; status: string } } = {}) {
  mockQuery.mockImplementation(async (sql: string) => {
    if (/FROM astrology_studio_releases WHERE release_key/.test(sql)) return { rows: [RELEASE] };
    if (/gate_id = \$2\s+ORDER BY recorded_at DESC LIMIT 1/.test(sql)) return { rows: latestGate ? [latestGate] : [] };
    return { rows: [], rowCount: 1 };
  });
}

const inserts = () => mockQuery.mock.calls.filter(([sql]) => /^\s*INSERT/.test(sql));

describe('/api/admin/astrology-studio/evidence', () => {
  beforeEach(() => {
    mockCheck.mockReset();
    mockQuery.mockReset();
    txLog.length = 0;
    RELEASE = { release_key: 'A1', candidate_sha: '478b2aaec1234', status: 'candidate' };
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

    it('refuses an object where a text field belongs, so content cannot hide in it (400, nothing stored)', async () => {
      const res = await post({
        action: 'create_release', releaseKey: 'A2', title: 't', phase: 'p', candidateSha: '478b2aaec',
        canonicalParentSha: '478b2aaec', rollbackPlan: 'r', fixtureSet: { birthDate: '1985-03-02' },
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'fixtureSet_must_be_string' });
      expect(inserts()).toHaveLength(0);
    });

    it('refuses personal content in free text and in payload keys (422)', async () => {
      const a = await post({ action: 'record_evidence', releaseKey: 'A1', gateId: 'G1', evidenceType: 'ci', summary: 'tested on a client born in 1985' });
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
      expect(await res.json()).toEqual({ error: 'green_requires_runtime_match' });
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
      RELEASE = { ...RELEASE, status: 'beta' };
      const res = await post({ action: 'advance_release', releaseKey: 'A1', status: 'released' });
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'founder_witness_not_green' });
      expect(mockQuery.mock.calls.some(([sql]) => /UPDATE astrology_studio_releases/.test(sql))).toBe(false);
    });

    it('refuses a transition outside the release graph (409)', async () => {
      RELEASE = { ...RELEASE, status: 'rolled_back' };
      const res = await post({ action: 'advance_release', releaseKey: 'A1', status: 'candidate' });
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'transition_not_allowed' });
    });

    it('locks the release and writes the status change and its event in one transaction', async () => {
      const res = await post({ action: 'advance_release', releaseKey: 'A1', status: 'held' });
      expect(res.status).toBe(200);
      const lock = txLog.find((e) => /FOR UPDATE/.test(e.sql));
      const update = txLog.find((e) => /UPDATE astrology_studio_releases/.test(e.sql));
      const event = txLog.find((e) => /INSERT INTO astrology_studio_release_status_events/.test(e.sql));
      expect(lock && update && event).toBeTruthy();
      expect(new Set([lock!.tx, update!.tx, event!.tx]).size).toBe(1);
      expect(txLog.indexOf(lock!)).toBeLessThan(txLog.indexOf(update!));
    });

    it('refuses to erase a RED gate by recording grey or amber over it (409)', async () => {
      database({ latestGate: { id: 'red-1', status: 'red' } });
      for (const status of ['grey', 'amber', 'green']) {
        const res = await post({
          action: 'record_evidence', releaseKey: 'A1', gateId: 'G3', evidenceType: 'review', summary: 's',
          status, evidenceRef: 'run-2', payload: { candidateSha: '478b2aaec' },
        });
        expect(res.status).toBe(409);
        expect(await res.json()).toEqual({ error: 'must_resolve_prior_red' });
      }
      expect(inserts()).toHaveLength(0);
    });

    it('accepts a record that names the RED it resolves', async () => {
      database({ latestGate: { id: 'red-1', status: 'red' } });
      const res = await post({
        action: 'record_evidence', releaseKey: 'A1', gateId: 'G3', evidenceType: 'review', summary: 'consent fix verified',
        status: 'green', evidenceRef: 'run-3', resolvesEvidenceId: 'red-1', payload: { candidateSha: '478b2aaec' },
      });
      expect(res.status).toBe(200);
      expect(inserts()).toHaveLength(1);
    });

    it('records the founder witness only on G7 (409 elsewhere)', async () => {
      process.env.GIT_COMMIT = '478b2aaec1234';
      const res = await post({
        action: 'record_evidence', releaseKey: 'A1', gateId: 'G4', evidenceType: 'founder_witness', summary: 'PASS',
        status: 'green', evidenceRef: 'walk-1', payload: { candidateSha: '478b2aaec' },
      });
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'founder_witness_must_be_recorded_on_G7' });
    });

    it('never returns recorder identities to readers', async () => {
      const res = await GET(new NextRequest(URL));
      expect(res.status).toBe(200);
      const selects = mockQuery.mock.calls.map(([sql]) => sql).filter((sql) => /^\s*SELECT/.test(sql));
      expect(selects.length).toBeGreaterThan(0);
      for (const sql of selects) expect(sql).not.toMatch(/recorded_by|created_by|changed_by|SELECT \*/);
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
