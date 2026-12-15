/**
 * The consent endpoint takes the member ONLY from a verified session.
 *
 * Before: with no session, `?memberId=` from the query string selected the member, for
 * GET and PATCH. The endpoint has no access-matrix rule, so in the permissive access
 * mode an unauthenticated caller who knew a member id could read or flip that member's
 * memory consent. A consent switch anyone can flip is not the member's consent.
 */
const verified: { id: string | null } = { id: null };
const queries: string[] = [];

jest.mock('@/lib/auth/getMemberFromRequest', () => ({
  getMemberIdFromRequest: jest.fn(async () => verified.id),
}));
jest.mock('@/lib/auth/serverSessions', () => ({
  getCurrentSession: jest.fn(async () => null),
}));
jest.mock('@/lib/db/postgres', () => ({
  query: jest.fn(async (sql: string) => {
    queries.push(sql);
    return { rows: [{ conversational_recall_enabled: true, episodic_recall_enabled: true }], rowCount: 1 };
  }),
}));

import { NextRequest } from 'next/server';
import { GET, PATCH } from '../route';

const VICTIM = '11111111-2222-4333-8444-555555555555';
const SELF = '99999999-2222-4333-8444-555555555555';

beforeEach(() => { verified.id = null; queries.length = 0; delete process.env.CAPACITOR_BUILD; });

describe('no session: a query-string member id selects nobody', () => {
  it('GET ?memberId= is refused and reads nothing', async () => {
    const res = await GET(new NextRequest(`http://localhost/api/members/recall-preferences?memberId=${VICTIM}`));
    expect(res.status).toBe(401);
    expect(queries).toEqual([]);
  });

  it('PATCH ?memberId= is refused and writes nothing', async () => {
    const res = await PATCH(new NextRequest(`http://localhost/api/members/recall-preferences?memberId=${VICTIM}`, {
      method: 'PATCH',
      body: JSON.stringify({ conversational_recall_enabled: true }),
      headers: { 'content-type': 'application/json' },
    }));
    expect(res.status).toBe(401);
    expect(queries).toEqual([]);
  });
});

describe('verified session: the session member is used, never the query string', () => {
  it('PATCH with a session writes the session member, ignoring ?memberId=', async () => {
    verified.id = SELF;
    const res = await PATCH(new NextRequest(`http://localhost/api/members/recall-preferences?memberId=${VICTIM}`, {
      method: 'PATCH',
      body: JSON.stringify({ conversational_recall_enabled: false }),
      headers: { 'content-type': 'application/json' },
    }));
    expect(res.status).toBe(200);
    const { query } = jest.requireMock('@/lib/db/postgres') as { query: jest.Mock };
    const update = query.mock.calls.find(([sql]: [string]) => /^UPDATE members/i.test(sql.trim()));
    expect(update?.[1]?.[0]).toBe(SELF);
  });
});
