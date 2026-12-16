/**
 * MEMBER-ISO-02 — community posts: the author is the verified member, and no response
 * carries an internal member id.
 *
 * Before: POST took the author from the `x-user-id` / `x-user-name` request headers with no
 * session check, so any caller could publish as any member; GET returned `p.*`, including
 * `user_id`, to anyone, which supplied the ids to impersonate.
 *
 * Executes the real handlers with the database mocked. Invented members only.
 */
import { NextRequest } from 'next/server';

const MEMBER_A = '00000000-0000-4000-8000-00000000000a'; // the verified caller
const MEMBER_B = '00000000-0000-4000-8000-00000000000b'; // someone else, never verified here
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

let verified: string | null = null;
jest.mock('@/lib/auth/getMemberFromRequest', () => ({
  getMemberIdFromRequest: async () => verified,
}));

const calls: Array<{ sql: string; params: unknown[] }> = [];
const fullRow = (userId: string) => ({
  id: 'post-1', user_id: userId, user_name: 'Fictional A', title: 't', content: 'c',
  excerpt: 'c', territory_id: null, content_type: 'discussion', content_tier: 4,
  status: 'published', created_at: '2026-01-01T00:00:00Z',
});
jest.mock('@/lib/db/postgres', () => ({
  query: jest.fn(async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    if (/COUNT\(\*\)/.test(sql)) return { rows: [{ total: '1' }] };
    if (/FROM members WHERE id/.test(sql)) return { rows: [{ preferred_name: 'Fictional A', name: 'A' }] };
    if (/INSERT INTO community_posts/.test(sql)) {
      // Emulate Postgres: return only the columns the RETURNING clause names.
      const m = sql.match(/RETURNING\s+([\s\S]+)$/);
      const row = fullRow(String(params[0]));
      if (!m || m[1].trim() === '*') return { rows: [row] };
      const cols = m[1].split(',').map((c) => c.trim());
      return { rows: [Object.fromEntries(cols.map((c) => [c, (row as any)[c] ?? null]))] };
    }
    if (/FROM community_posts p/.test(sql)) {
      // Emulate Postgres: `p.*` carries user_id; an explicit list carries what it names.
      const row = fullRow(MEMBER_B);
      if (/SELECT\s+p\.\*/.test(sql)) return { rows: [row] };
      const picked = Object.fromEntries(
        Object.entries(row).filter(([k]) => new RegExp(`p\\.${k}\\b`).test(sql)),
      );
      return { rows: [picked] };
    }
    return { rows: [] };
  }),
}));

import { GET, POST } from '../route';

const post = (headers: Record<string, string> = {}) =>
  new NextRequest('https://soullab.life/api/community/posts', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ title: 'Hello', content: 'World' }),
  });

beforeEach(() => {
  calls.length = 0;
  verified = null;
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('POST: the author is the verified member', () => {
  it('a forged x-user-id header with no session is refused and nothing is written', async () => {
    const res = await POST(post({ 'x-user-id': MEMBER_B, 'x-user-name': 'Someone' }));
    expect(res.status).toBe(401);
    expect(calls.some((c) => /INSERT INTO community_posts/.test(c.sql))).toBe(false);
  });

  it('a verified member posting with a forged header is written as themselves', async () => {
    verified = MEMBER_A;
    const res = await POST(post({ 'x-user-id': MEMBER_B, 'x-user-name': 'Someone' }));
    expect(res.status).toBe(201);
    const insert = calls.find((c) => /INSERT INTO community_posts/.test(c.sql))!;
    expect(insert.params[0]).toBe(MEMBER_A);
    expect(insert.params[1]).toBe('Fictional A');
  });

  it('the created post in the response carries no member id', async () => {
    verified = MEMBER_A;
    const body = await (await POST(post())).json();
    expect(body.post).toBeDefined();
    expect(body.post.user_id).toBeUndefined();
    expect(JSON.stringify(body.post)).not.toContain(MEMBER_A);
  });
});

describe('GET: no internal member id in the public listing', () => {
  it('posts carry no user_id and no member UUID', async () => {
    const body = await (await GET(new NextRequest('https://soullab.life/api/community/posts'))).json();
    expect(body.ok).toBe(true);
    expect(body.posts.length).toBe(1);
    for (const p of body.posts) {
      expect(p.user_id).toBeUndefined();
      expect(JSON.stringify(p)).not.toMatch(UUID);
    }
  });
});
