/**
 * COMMUNITY API — cross-member isolation (2026-12-11)
 *
 * Proves, for each /api/community route that touched per-member data, that the
 * server decides who the caller is from a VERIFIED session and never from a
 * client-supplied id:
 *   - user-stats: `?userId=` used to return any member's breakthrough /
 *     conversation / memory counts to a signed-out caller.
 *   - posts POST: `x-user-id` / `x-user-name` headers used to set the author.
 *   - posts GET: `SELECT p.*` used to return each author's member id.
 *   - commons/post: `x-user-id` used to return the named member's average
 *     cognitive level in the 403 body.
 *
 * Negative control: every "signed-out → 401" and "forged id is ignored" case
 * fails against the pre-fix handlers (they read the client-supplied id).
 *
 * Hermetic: postgres is mocked (auth_sessions resolves only VALID_TOKEN →
 * MEMBER); next/headers cookie jar is mocked; getMemberIdFromRequest itself is
 * NOT mocked — the real identity logic runs.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { NextRequest } from 'next/server';

const VALID_TOKEN = 'valid-session-token-64hex';
const MEMBER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

type Q = (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>;
const mockQuery = jest.fn<Q>();
jest.mock('@/lib/db/postgres', () => ({
  __esModule: true,
  default: { query: (sql: string, params?: unknown[]) => mockQuery(sql, params) },
  query: (sql: string, params?: unknown[]) => mockQuery(sql, params),
  pool: { query: (sql: string, params?: unknown[]) => mockQuery(sql, params) },
}));

const mockCookieJar: Record<string, string> = {};
jest.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = mockCookieJar[name];
      return value ? { value } : undefined;
    },
  }),
}));

const mockEligibility = jest.fn<(userId: string) => Promise<unknown>>();
jest.mock('@/lib/learning/learningSystemOrchestrator', () => ({
  __esModule: true,
  default: {
    checkCommunityCommonsEligibility: (userId: string) => mockEligibility(userId),
  },
}));

import { GET as userStatsGET } from '../user-stats/route';
import { GET as postsGET, POST as postsPOST } from '../posts/route';
import { POST as commonsPOST } from '../commons/post/route';

const BASE = 'http://localhost/api/community';

function get(path: string, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(`${BASE}${path}`, { method: 'GET', headers });
}
function post(path: string, headers: Record<string, string>, body: unknown): NextRequest {
  return new NextRequest(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

/** SQL statements (other than the auth_sessions lookup) and their params. */
function dataCalls(): Array<[string, unknown[] | undefined]> {
  return mockQuery.mock.calls
    .map(([sql, params]) => [String(sql), params] as [string, unknown[] | undefined])
    .filter(([sql]) => !/auth_sessions/i.test(sql));
}

beforeEach(() => {
  delete process.env.CAPACITOR_BUILD;
  for (const k of Object.keys(mockCookieJar)) delete mockCookieJar[k];

  mockQuery.mockReset();
  mockQuery.mockImplementation(async (sql: string, params?: unknown[]) => {
    const s = String(sql);
    if (/auth_sessions/i.test(s)) {
      return params?.[0] === VALID_TOKEN ? { rows: [{ member_id: MEMBER }] } : { rows: [] };
    }
    if (/COUNT\(\*\) as count/i.test(s)) return { rows: [{ count: '7' }] };
    if (/COUNT\(\*\) as total/i.test(s)) return { rows: [{ total: '0' }] };
    if (/FROM members/i.test(s)) return { rows: [{ preferred_name: 'Chosen Name' }] };
    if (/INSERT INTO community_posts/i.test(s)) {
      return { rows: [{ id: 'post-1', user_id: params?.[0], user_name: params?.[1] }] };
    }
    return { rows: [] };
  });

  mockEligibility.mockReset();
  mockEligibility.mockResolvedValue({
    eligible: false,
    averageLevel: 2.5,
    minimumRequired: 4,
    reasoning: 'below',
  });
});

describe('GET /api/community/user-stats', () => {
  it('signed out with ?userId=OTHER → 401 and reads nothing', async () => {
    const res = await userStatsGET(get(`/user-stats?userId=${OTHER}`));
    expect(res.status).toBe(401);
    expect(dataCalls()).toHaveLength(0);
  });

  it('signed in as MEMBER with ?userId=OTHER → counts are scoped to MEMBER only', async () => {
    mockCookieJar.maia_session = VALID_TOKEN;
    const res = await userStatsGET(get(`/user-stats?userId=${OTHER}`));
    expect(res.status).toBe(200);
    const calls = dataCalls();
    expect(calls).toHaveLength(3);
    for (const [, params] of calls) {
      expect(params).toEqual([MEMBER]);
    }
    const body = (await res.json()) as Record<string, unknown>;
    expect(JSON.stringify(body)).not.toContain(OTHER);
    expect(res.headers.get('cache-control')).toContain('no-store');
  });

  it('iOS session header works and is scoped to the member', async () => {
    const res = await userStatsGET(get('/user-stats', { 'x-session-token': VALID_TOKEN }));
    expect(res.status).toBe(200);
    expect(dataCalls().every(([, p]) => (p as unknown[])[0] === MEMBER)).toBe(true);
  });

  it('valid session with a forged x-member-id → 401', async () => {
    mockCookieJar.maia_session = VALID_TOKEN;
    const res = await userStatsGET(get('/user-stats', { 'x-member-id': OTHER }));
    expect(res.status).toBe(401);
    expect(dataCalls()).toHaveLength(0);
  });
});

describe('POST /api/community/posts', () => {
  const postBody = { title: 'A title', content: 'Some content for the post' };

  it('signed out with forged x-user-id/x-user-name → 401, never inserts', async () => {
    const res = await postsPOST(post('/posts', { 'x-user-id': OTHER, 'x-user-name': 'Someone Else' }, postBody));
    expect(res.status).toBe(401);
    expect(dataCalls().some(([sql]) => /INSERT/i.test(sql))).toBe(false);
  });

  it('signed in: author id and name come from the session, not the headers', async () => {
    mockCookieJar.maia_session = VALID_TOKEN;
    const res = await postsPOST(post('/posts', { 'x-user-id': OTHER, 'x-user-name': 'Someone Else' }, postBody));
    expect(res.status).toBe(201);
    const insert = dataCalls().find(([sql]) => /INSERT INTO community_posts/i.test(sql));
    expect(insert).toBeDefined();
    const params = insert![1] as unknown[];
    expect(params[0]).toBe(MEMBER);
    expect(params[1]).toBe('Chosen Name');
    expect(params).not.toContain(OTHER);
    expect(params).not.toContain('Someone Else');
  });
});

describe('GET /api/community/posts', () => {
  it('does not select the author member id (no p.*, no p.user_id)', async () => {
    const res = await postsGET(get('/posts'));
    expect(res.status).toBe(200);
    const select = dataCalls().find(([sql]) => /FROM community_posts p/i.test(sql) && /LIMIT/i.test(sql));
    expect(select).toBeDefined();
    expect(select![0]).not.toMatch(/p\.\*/);
    expect(select![0]).not.toMatch(/p\.user_id\b/);
  });
});

describe('POST /api/community/commons/post', () => {
  const body = { title: 't', content: 'c' };

  it("signed out with x-user-id=OTHER → 401, never reads that member's cognitive level", async () => {
    const res = await commonsPOST(post('/commons/post', { 'x-user-id': OTHER }, body));
    expect(res.status).toBe(401);
    expect(mockEligibility).not.toHaveBeenCalled();
    const json = (await res.json()) as Record<string, unknown>;
    expect(json).not.toHaveProperty('averageLevel');
  });

  it('signed in as MEMBER with x-user-id=OTHER → eligibility is checked for MEMBER only', async () => {
    mockCookieJar.maia_session = VALID_TOKEN;
    const res = await commonsPOST(post('/commons/post', { 'x-user-id': OTHER }, body));
    expect(res.status).toBe(403);
    expect(mockEligibility).toHaveBeenCalledTimes(1);
    expect(mockEligibility).toHaveBeenCalledWith(MEMBER);
  });
});
