/**
 * POST /api/admin/team-library/search (Team Library WU-2, #2422): flag, auth parity with
 * WU-1, query validation, and an audit event that never carries the query text.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { NextRequest, NextResponse } from 'next/server';

type Auth = { authed: boolean; via?: 'member' | 'password' | null; role?: string; memberId?: string };
const mockCheck = jest.fn<(...a: unknown[]) => Promise<Auth>>();
jest.mock('@/lib/admin/adminAuth', () => ({
  __esModule: true,
  ALL_ADMIN_ROLES: ['founder', 'operations'],
  checkAdminAuth: (...a: unknown[]) => mockCheck(...a),
  adminUnauthorized: () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
}));

const mockSearch = jest.fn<(term: unknown) => Promise<unknown>>();
jest.mock('@/lib/teamLibrary/search', () => ({ __esModule: true, searchDesignRecord: (t: unknown) => mockSearch(t) }));

const mockLog = jest.fn<(...a: unknown[]) => Promise<void>>();
jest.mock('@/lib/teamLibrary/store', () => ({ __esModule: true, logEvent: (...a: unknown[]) => mockLog(...a) }));

import { POST } from '../team-library/search/route';

const URL = 'http://localhost/api/admin/team-library/search';
const post = (body: unknown) => new NextRequest(URL, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
const FOUNDER: Auth = { authed: true, via: 'member', role: 'founder', memberId: 'm-founder' };
const OK = { ok: true, sha: 'f'.repeat(40), query: 'group consent', groups: [], documents: 3, notice: 'n' };

beforeEach(() => {
  process.env.TEAM_LIBRARY_ENABLED = '1';
  mockCheck.mockReset().mockResolvedValue(FOUNDER);
  mockSearch.mockReset().mockResolvedValue(OK);
  mockLog.mockReset().mockResolvedValue(undefined);
});

describe('POST /api/admin/team-library/search', () => {
  it('answers 404 while the flag is off, before any auth', async () => {
    process.env.TEAM_LIBRARY_ENABLED = '0';
    expect((await POST(post({ q: 'x y' }))).status).toBe(404);
    expect(mockCheck).not.toHaveBeenCalled();
  });

  it.each([
    [{ authed: false }, 401],
    [{ authed: true, via: 'password', role: 'founder' }, 403],
    [{ authed: true, via: 'member', role: 'operations', memberId: 'm-ops' }, 403],
  ] as Array<[Auth, number]>)('refuses %j with %i and never searches', async (auth, status) => {
    mockCheck.mockResolvedValue(auth);
    const res = await POST(post({ q: 'group consent' }));
    expect(res.status).toBe(status);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(mockSearch).not.toHaveBeenCalled();
  });

  it('searches for a founder and logs the version and count, never the query', async () => {
    const res = await POST(post({ q: 'group consent' }));
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(mockSearch).toHaveBeenCalledWith('group consent');
    expect(mockLog).toHaveBeenCalledWith('m-founder', 'read', null, { kind: 'design_record_search', sha: OK.sha, documents: 3 });
    expect(JSON.stringify(mockLog.mock.calls)).not.toContain('group consent');
  });

  it('answers 400 for a bad or missing query and 409 before any import', async () => {
    mockSearch.mockResolvedValue({ ok: false, error: 'invalid_query' });
    expect((await POST(post('not json'))).status).toBe(400);
    expect(mockSearch).toHaveBeenCalledWith(undefined);
    mockSearch.mockResolvedValue({ ok: false, error: 'not_imported' });
    expect((await POST(post({ q: 'group consent' }))).status).toBe(409);
    expect(mockLog).not.toHaveBeenCalled();
  });

  it('answers 500 without detail if the search fails', async () => {
    mockSearch.mockRejectedValue(new Error('db down: secret detail'));
    const res = await POST(post({ q: 'group consent' }));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('secret detail');
  });
});
