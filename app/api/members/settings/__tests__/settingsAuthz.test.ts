/**
 * #1819 settings authorization — fictional members only, no database.
 *
 * Identity comes only from the verified session; a supplied memberId never
 * authenticates and may not name anyone else; circle_tier is not member-writable.
 */
import { NextRequest } from 'next/server';

const ALICE = '00000000-0000-4000-8000-00000000a11c';
const MALLORY = '00000000-0000-4000-8000-0000000000ff';

let verifiedMember: string | null = null;
jest.mock('@/lib/auth/getMemberFromRequest', () => ({
  getMemberIdFromRequest: jest.fn(async () => verifiedMember),
}));

const query = jest.fn();
jest.mock('@/lib/db/postgres', () => ({ query: (...args: unknown[]) => query(...args) }));

import { GET, PUT } from '../route';

function get(qs = '') {
  return new NextRequest(`http://localhost/api/members/settings${qs}`);
}
function put(body: Record<string, unknown>) {
  return new NextRequest('http://localhost/api/members/settings', {
    method: 'PUT',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  });
}
const touchedMembers = () => query.mock.calls.map((c) => (c[1] as unknown[])?.[0]);

beforeEach(() => {
  verifiedMember = null;
  query.mockReset();
  query.mockResolvedValue({ rows: [{ member_id: ALICE, circle_tier: 'explorer' }] });
});

describe('GET /api/members/settings', () => {
  it('no session + ?memberId of someone else → 401, no database access', async () => {
    const res = await GET(get(`?memberId=${ALICE}`));
    expect(res.status).toBe(401);
    expect(query).not.toHaveBeenCalled();
  });

  it('session for Mallory + ?memberId=Alice → 403, Alice untouched', async () => {
    verifiedMember = MALLORY;
    const res = await GET(get(`?memberId=${ALICE}`));
    expect(res.status).toBe(403);
    expect(query).not.toHaveBeenCalled();
  });

  it('session member reads own settings; restating own id is tolerated', async () => {
    verifiedMember = ALICE;
    expect((await GET(get())).status).toBe(200);
    expect((await GET(get(`?memberId=${ALICE}`))).status).toBe(200);
    expect(new Set(touchedMembers())).toEqual(new Set([ALICE]));
  });
});

describe('PUT /api/members/settings', () => {
  it('no session + body memberId → 401, nothing written (consent included)', async () => {
    const res = await PUT(put({ memberId: ALICE, storageConsent: { memory: false } }));
    expect(res.status).toBe(401);
    expect(query).not.toHaveBeenCalled();
  });

  it('session for Mallory + body memberId=Alice → 403, Alice untouched', async () => {
    verifiedMember = MALLORY;
    const res = await PUT(put({ memberId: ALICE, storageConsent: { memory: false } }));
    expect(res.status).toBe(403);
    expect(query).not.toHaveBeenCalled();
  });

  it('a member cannot set their own circle tier or amount', async () => {
    verifiedMember = ALICE;
    for (const body of [{ circleTier: 'guardian' }, { circleAmount: 0 }, { circleTier: 'pro', memberId: ALICE }]) {
      const res = await PUT(put(body));
      expect(res.status).toBe(403);
    }
    expect(query).not.toHaveBeenCalled();
  });

  it('a member updates their own ordinary settings and consent', async () => {
    verifiedMember = ALICE;
    const res = await PUT(put({ memberId: ALICE, storageConsent: { memory: true } }));
    expect(res.status).toBe(200);
    expect(new Set(touchedMembers())).toEqual(new Set([ALICE]));
    expect(query.mock.calls.some((c) => /circle_tier\s*=/.test(String(c[0])))).toBe(false);
  });
});
