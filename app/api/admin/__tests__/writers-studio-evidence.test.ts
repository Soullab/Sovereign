/**
 * WS-EVIDENCE-HARDENING-01 — Writer's Studio release-evidence route.
 * - D4: writes require the founder's own verified session; the shared password is refused.
 * - D1: what is "running" is decided by identity, not recency.
 * - D2: advancement is evaluated and recorded inside one locked transaction; unmet → 409.
 * - D5: non-structural evidence is refused with the field named and the value never echoed.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { NextRequest, NextResponse } from 'next/server';

type Auth = { authed: boolean; via?: 'member' | 'password' | null; role?: string; memberId?: string };
const mockCheck = jest.fn<(...a: unknown[]) => Promise<Auth>>();
jest.mock('@/lib/admin/adminAuth', () => ({
  __esModule: true,
  checkAdminAuth: (...a: unknown[]) => mockCheck(...a),
  adminUnauthorized: () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
}));

type Result = { rows: unknown[]; rowCount?: number };
const mockQuery = jest.fn<(sql: string, params?: unknown[]) => Promise<Result>>();
const mockTxQuery = jest.fn<(sql: string, params?: unknown[]) => Promise<Result>>();
jest.mock('@/lib/db/postgres', () => ({
  __esModule: true,
  query: (sql: string, params?: unknown[]) => mockQuery(sql, params),
  transaction: async (cb: (tx: { query: typeof mockTxQuery }) => Promise<unknown>) => cb({ query: mockTxQuery }),
}));

import { GET, POST } from '../writers-studio/evidence/route';

const URL = 'http://localhost/api/admin/writers-studio/evidence';
const post = (body: unknown) =>
  new NextRequest(URL, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });

const FOUNDER: Auth = { authed: true, via: 'member', role: 'founder', memberId: 'm-founder' };
const PASSWORD: Auth = { authed: true, via: 'password', role: 'founder' };
const FULL = 'a04d7e86873b6bb7ddf46c8150030f80ac696b0e';
const OTHER_FULL = '478b2aaecad616e56870ebf2d1676c7765681e3b';

function release(overrides: Record<string, unknown> = {}) {
  return {
    release_key: 'ws-2026-11-29-a04d7e868',
    title: 'Writer recovery', phase: 'restricted-beta',
    candidate_sha: FULL.slice(0, 12), source_sha: FULL, image_id: null,
    canonical_parent_sha: FULL, status: 'candidate', rollback_plan: 'previous image',
    migration_set: [], feature_flags: {}, what_changed: null, remains_uncertain: null, falsifier: null,
    created_by: 'm-founder', created_at: '2026-11-29T23:30:00Z',
    ...overrides,
  };
}

/** Evidence store keyed by SQL shape, so the route's queries can be answered without a database. */
function evidenceResponder(store: { gates?: unknown[]; holds?: unknown[]; witness?: unknown[]; metrics?: unknown[] }) {
  return async (sql: string): Promise<Result> => {
    if (sql.includes('NOT IN')) return { rows: store.gates ?? [] };
    if (sql.includes('evidence_type IN')) return { rows: store.holds ?? [] };
    if (sql.includes('evidence_type = $2')) return { rows: store.witness ?? [] };
    if (sql.includes('writer_studio_metric_snapshots')) return { rows: store.metrics ?? [] };
    return { rows: [] };
  };
}

beforeEach(() => {
  mockCheck.mockReset();
  mockQuery.mockReset();
  mockTxQuery.mockReset();
  process.env.GIT_COMMIT = 'a04d7e868';
});

describe('POST — D4 founder session required', () => {
  it('401 when admin auth fails', async () => {
    mockCheck.mockResolvedValue({ authed: false });
    expect((await POST(post({ action: 'record_evidence' }))).status).toBe(401);
  });

  it('403 for the shared admin password even though it is founder-equivalent elsewhere', async () => {
    mockCheck.mockResolvedValue(PASSWORD);
    const res = await POST(post({ action: 'advance_release', releaseKey: 'x', status: 'beta' }));
    expect(res.status).toBe(403);
    expect(mockQuery).not.toHaveBeenCalled();
    expect(mockTxQuery).not.toHaveBeenCalled();
  });
});

describe('POST create_release — D1 identity', () => {
  it('refuses a short SHA', async () => {
    mockCheck.mockResolvedValue(FOUNDER);
    const res = await POST(post({
      action: 'create_release', releaseKey: 'r1', title: 't', phase: 'p', rollbackPlan: 'rb',
      sourceSha: 'a04d7e868', canonicalParentSha: FULL,
    }));
    expect(res.status).toBe(422);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('always creates as candidate, attributed to the verified session, whatever the body says', async () => {
    mockCheck.mockResolvedValue(FOUNDER);
    mockQuery.mockResolvedValue({ rows: [], rowCount: 1 });
    const res = await POST(post({
      action: 'create_release', releaseKey: 'r1', title: 't', phase: 'p', rollbackPlan: 'rb',
      sourceSha: FULL.toUpperCase(), canonicalParentSha: FULL, status: 'released', createdBy: 'someone-else',
    }));
    expect(res.status).toBe(200);
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain("'candidate'");
    expect(params).toEqual(expect.arrayContaining([FULL, FULL.slice(0, 12), 'm-founder']));
    expect(params).not.toContain('someone-else');
    expect(params).not.toContain('released');
  });
});

describe('POST advance_release — D2 enforcement', () => {
  it('404 for an unknown release (previously returned ok)', async () => {
    mockCheck.mockResolvedValue(FOUNDER);
    mockTxQuery.mockResolvedValue({ rows: [] });
    const res = await POST(post({ action: 'advance_release', releaseKey: 'nope', status: 'founder_witness' }));
    expect(res.status).toBe(404);
  });

  it('409 listing unmet gates, and writes nothing', async () => {
    mockCheck.mockResolvedValue(FOUNDER);
    const respond = evidenceResponder({ gates: [{ gate_id: 'G3', status: 'red', evidence_type: 'ci', summary: 's', evidence_ref: null, payload: {}, recorded_by: 'm', recorded_at: '2026-11-30T00:00:00Z' }] });
    mockTxQuery.mockImplementation(async (sql) => (sql.includes('FOR UPDATE') ? { rows: [release()] } : respond(sql)));
    const res = await POST(post({ action: 'advance_release', releaseKey: 'ws-2026-11-29-a04d7e868', status: 'founder_witness' }));
    expect(res.status).toBe(409);
    const body = await res.json() as { unmet: string[] };
    expect(body.unmet).toEqual(expect.arrayContaining(['gate_G0_not_green', 'gate_G3_not_green']));
    expect(mockTxQuery.mock.calls.some(([sql]) => /UPDATE writer_studio_releases|INSERT INTO writer_studio_release_transitions/.test(sql))).toBe(false);
  });

  it('Q2: released is refused', async () => {
    mockCheck.mockResolvedValue(FOUNDER);
    mockTxQuery.mockImplementation(async (sql) => (sql.includes('FOR UPDATE') ? { rows: [release({ status: 'beta' })] } : { rows: [] }));
    const res = await POST(post({ action: 'advance_release', releaseKey: 'ws-2026-11-29-a04d7e868', status: 'released' }));
    expect(res.status).toBe(409);
    expect(((await res.json()) as { unmet: string[] }).unmet).toEqual(['commercial_readiness_evidence_undefined']);
  });

  it('held always succeeds and is recorded in the transitions ledger with the verified actor', async () => {
    mockCheck.mockResolvedValue(FOUNDER);
    mockTxQuery.mockImplementation(async (sql) => (sql.includes('FOR UPDATE') ? { rows: [release()] } : { rows: [], rowCount: 1 }));
    const res = await POST(post({ action: 'advance_release', releaseKey: 'ws-2026-11-29-a04d7e868', status: 'held' }));
    expect(res.status).toBe(200);
    const insert = mockTxQuery.mock.calls.find(([sql]) => sql.includes('INSERT INTO writer_studio_release_transitions'));
    expect(insert).toBeDefined();
    expect(insert![1]).toEqual(expect.arrayContaining(['ws-2026-11-29-a04d7e868', 'candidate', 'held', 'm-founder']));
    // the lock is taken before anything is evaluated
    expect(mockTxQuery.mock.calls[0][0]).toContain('FOR UPDATE');
  });
});

describe('POST record_evidence — D5 / Q1', () => {
  it('422 for prose in the payload, naming the field and never echoing the value', async () => {
    mockCheck.mockResolvedValue(FOUNDER);
    const secret = 'She opened the door to the unmarked road';
    const res = await POST(post({
      action: 'record_evidence', releaseKey: 'r', gateId: 'G3', evidenceType: 'walk', status: 'green',
      summary: 'walk result', payload: { excerpt: secret },
    }));
    expect(res.status).toBe(422);
    const text = JSON.stringify(await res.json());
    expect(text).toContain('payload.excerpt');
    expect(text).not.toContain(secret);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('a hold must cite its governing record and is always red', async () => {
    mockCheck.mockResolvedValue(FOUNDER);
    const noRef = await POST(post({ action: 'record_evidence', releaseKey: 'r', gateId: 'G0', evidenceType: 'hold', summary: 'release hold', status: 'green' }));
    expect(noRef.status).toBe(422);

    mockQuery.mockResolvedValue({ rows: [], rowCount: 1 });
    const ok = await POST(post({
      action: 'record_evidence', releaseKey: 'r', gateId: 'G0', evidenceType: 'hold', summary: 'release hold', status: 'green',
      evidenceRef: 'https://github.com/Soullab/Sovereign/issues/1938',
    }));
    expect(ok.status).toBe(200);
    expect(mockQuery.mock.calls[0][1]).toEqual(expect.arrayContaining(['red', 'hold', 'm-founder']));
  });

  it('carried-forward evidence is recorded amber even when green is requested', async () => {
    mockCheck.mockResolvedValue(FOUNDER);
    mockQuery.mockResolvedValue({ rows: [], rowCount: 1 });
    const res = await POST(post({
      action: 'record_evidence', releaseKey: 'r', gateId: 'G1', evidenceType: 'carried_forward', summary: 'from prior release', status: 'green',
    }));
    expect(await res.json()).toEqual({ ok: true, status: 'amber', downgraded: true });
  });

  it('404 when the release does not exist', async () => {
    mockCheck.mockResolvedValue(FOUNDER);
    mockQuery.mockRejectedValue(Object.assign(new Error('fk'), { code: '23503' }));
    const res = await POST(post({ action: 'record_evidence', releaseKey: 'nope', gateId: 'G1', evidenceType: 'ci', summary: 's', status: 'green' }));
    expect(res.status).toBe(404);
  });
});

describe('GET — D1 running vs candidate, D6 server verdict', () => {
  it('is UNBOUND on an empty ledger (the witnessed production state on 2026-11-30)', async () => {
    mockCheck.mockResolvedValue(FOUNDER);
    mockQuery.mockResolvedValue({ rows: [] });
    const body = await (await GET(new NextRequest(URL))).json() as Record<string, any>;
    expect(body.runtime.match).toBe('UNBOUND');
    expect(body.runningRelease).toBeNull();
    expect(body.overall).toEqual({ state: 'UNBOUND', unmet: ['no_release_record'] });
    expect(body.gates).toHaveLength(11);
  });

  it('a newer candidate is shown beside, never instead of, the running release', async () => {
    mockCheck.mockResolvedValue(FOUNDER);
    const running = release({ status: 'beta', created_at: '2026-11-29T23:30:00Z' });
    const newer = release({ release_key: 'ws-next', source_sha: OTHER_FULL, candidate_sha: OTHER_FULL.slice(0, 12), created_at: '2026-11-30T09:00:00Z' });
    mockQuery.mockImplementation(async (sql) => (sql.includes('ORDER BY created_at DESC') ? { rows: [newer, running] } : { rows: [] }));
    const body = await (await GET(new NextRequest(URL))).json() as Record<string, any>;
    expect(body.runningRelease.release_key).toBe('ws-2026-11-29-a04d7e868');
    expect(body.candidateRelease.release_key).toBe('ws-next');
    expect(body.runtime.match).toBe('MATCH');
    expect(body.overall.state).toBe('NOT_READY');
  });
});
