/**
 * GET /api/team/members/[memberId]: a profile is visible only to people who share a space.
 *
 * Visible to the member themselves, to someone with an explicit membership in the same Co-Lab,
 * or to someone in the same DM thread. Anyone else gets 404, the same as a missing member, and
 * the profile query never runs. Handler level, database mocked, fictional ids.
 */
import { NextRequest } from 'next/server';

const VIEWER = 'member-fictional-viewer';
const TEAMMATE = 'member-fictional-teammate';
const DM_PARTNER = 'member-fictional-dm-partner';
const STRANGER = 'member-fictional-stranger';

let signedIn: string | null = null;
jest.mock('@/lib/auth/getMemberFromRequest', () => ({
  getMemberIdFromRequest: async () => signedIn,
}));

const sharedTeam = new Set([`${VIEWER}|${TEAMMATE}`]);
const sharedDM = new Set([`${VIEWER}|${DM_PARTNER}`]);
const profileReads: string[] = [];

const mockQuery = jest.fn(async (sql: string, params: unknown[]) => {
  if (/AS shared/.test(sql)) {
    expect(sql).toMatch(/studio_team_members/);
    expect(sql).toMatch(/team_dm_members/);
    const key = `${params[0]}|${params[1]}`;
    return { rows: [{ shared: sharedTeam.has(key) || sharedDM.has(key) }] };
  }
  if (/FROM members m/.test(sql)) {
    profileReads.push(params[0] as string);
    return { rows: [{ id: params[0], name: 'Fictional', username: 'fictional', status: 'offline' }] };
  }
  return { rows: [] };
});
jest.mock('@/lib/db/postgres', () => ({ query: (sql: string, p: unknown[]) => mockQuery(sql, p) }));

const get = (id: string) => new NextRequest(`http://localhost/api/team/members/${id}`);
const ctx = (memberId: string) => ({ params: Promise.resolve({ memberId }) });

async function call(id: string) {
  const { GET } = await import('../route');
  return GET(get(id), ctx(id));
}

beforeEach(() => {
  signedIn = VIEWER;
  profileReads.length = 0;
  mockQuery.mockClear();
});

describe('member profile visibility', () => {
  it('401 without a signed-in member', async () => {
    signedIn = null;
    expect((await call(TEAMMATE)).status).toBe(401);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('a member sees their own profile', async () => {
    expect((await call(VIEWER)).status).toBe(200);
    expect(profileReads).toEqual([VIEWER]);
  });

  it('a Co-Lab teammate is visible', async () => {
    expect((await call(TEAMMATE)).status).toBe(200);
  });

  it('a DM partner is visible', async () => {
    expect((await call(DM_PARTNER)).status).toBe(200);
  });

  it('a member with no shared space gets 404 and the profile is never read', async () => {
    const res = await call(STRANGER);
    expect(res.status).toBe(404);
    expect(profileReads).toEqual([]);
  });

  it('the shared-space check is bound to the verified viewer, not the request', async () => {
    await call(STRANGER);
    const check = mockQuery.mock.calls.find(([sql]) => /AS shared/.test(sql));
    expect(check?.[1]).toEqual([VIEWER, STRANGER]);
  });
});
