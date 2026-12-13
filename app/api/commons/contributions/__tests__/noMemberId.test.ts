/**
 * MEMBER-ISO-02 — the public Commons contributions list and single view return the
 * author's display name only, never the internal member id. Invented data only.
 */
import { NextRequest } from 'next/server';

const MEMBER = '00000000-0000-4000-8000-0000000000c1';
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const row = {
  id: 'contrib-1', type: 'practice', title: 't', content: 'c', tags: [], status: 'published',
  attribution: null, safety_notes: null, when_helpful: null, when_not: null,
  published_at: '2026-01-01T00:00:00Z', usage_count: 0, save_count: 0,
  author_name: 'Fictional', author_preferred_name: null,
};
const pick = (sql: string) => ({
  rows: [/COUNT\(\*\)/.test(sql) ? { total: '1' }
    : /m\.id as author_id/.test(sql) ? { ...row, author_id: MEMBER } : row],
  error: null,
});
jest.mock('@/lib/db/postgres', () => ({
  query: jest.fn(async (sql: string) => pick(sql)),
  safeQuery: jest.fn(async (sql: string) => pick(sql)),
}));
jest.mock('@/lib/auth/getMemberFromRequest', () => ({
  getMemberIdFromRequest: async () => null,
  getMemberIdClaim: () => null,
}));

const clean = (o: unknown) => {
  expect(JSON.stringify(o)).not.toMatch(UUID);
};

it('list: author carries no member id', async () => {
  const { GET } = await import('../route');
  const body = await (await GET(new NextRequest('https://soullab.life/api/commons/contributions'))).json();
  expect(body.contributions?.length).toBe(1);
  expect(body.contributions[0].author.id).toBeUndefined();
  clean(body);
});

it('single view: author carries no member id', async () => {
  const { GET } = await import('../[id]/route');
  const res = await GET(new NextRequest('https://soullab.life/api/commons/contributions/contrib-1'),
    { params: Promise.resolve({ id: 'contrib-1' }) } as any);
  const body = await res.json();
  clean(body);
});
