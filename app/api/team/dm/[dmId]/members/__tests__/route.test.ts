/**
 * POST /api/team/dm/[dmId]/members — only a member of the thread's Co-Lab may be added.
 *
 * A DM thread belongs to one Co-Lab. Adding someone with no role in that Co-Lab would hand them
 * the whole conversation. Same rule as starting a DM: explicit team membership (canActInTeam).
 * Handler level, database mocked, fictional ids.
 */
import { NextRequest } from 'next/server';

const THREAD = 'dm-fictional-1';
const TEAM = 'team-fictional-x';
const ADMIN = 'member-fictional-admin';
const TEAMMATE = 'member-fictional-teammate';
const OUTSIDER = 'member-fictional-outsider';

const mockMemberId = jest.fn();
jest.mock('@/lib/auth/getMemberFromRequest', () => ({
  getMemberIdFromRequest: (...a: unknown[]) => mockMemberId(...a),
}));

const roles: Record<string, string | null> = {};
jest.mock('@/lib/auth/teamPermissions', () => ({
  getTeamRole: async (memberId: string, teamId: string) => (teamId === TEAM ? roles[memberId] ?? null : null),
}));
jest.mock('@/lib/team/colabTeams', () => ({
  canActInTeam: async (memberId: string, teamId: string) => teamId === TEAM && !!roles[memberId],
}));

const mockAdd = jest.fn();
const mockRemove = jest.fn();
jest.mock('@/lib/team/DMService', () => ({
  addMemberToDMThread: (...a: unknown[]) => mockAdd(...a),
  removeMemberFromDMThread: (...a: unknown[]) => mockRemove(...a),
}));

jest.mock('@/lib/db/postgres', () => ({
  query: async (sql: string, params: unknown[]) =>
    /FROM team_dm_threads/.test(sql) && params[0] === THREAD ? { rows: [{ team_id: TEAM }] } : { rows: [] },
}));

function req(method: 'POST' | 'DELETE', body: unknown) {
  return new NextRequest(`http://localhost/api/team/dm/${THREAD}/members`, {
    method,
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  });
}
const ctx = (dmId = THREAD) => ({ params: Promise.resolve({ dmId }) });

async function route() {
  return import('../route');
}

beforeEach(() => {
  mockMemberId.mockReset();
  mockAdd.mockReset();
  mockRemove.mockReset();
  for (const k of Object.keys(roles)) delete roles[k];
  roles[ADMIN] = 'admin';
  roles[TEAMMATE] = 'member';
});

describe('adding a member to a DM thread', () => {
  it('refuses a member with no role in the thread\'s Co-Lab, and adds nothing', async () => {
    mockMemberId.mockResolvedValue(ADMIN);
    const { POST } = await route();
    const res = await POST(req('POST', { memberId: OUTSIDER }), ctx());
    expect(res.status).toBe(403);
    expect(mockAdd).not.toHaveBeenCalled();
  });

  it('adds a member of the thread\'s Co-Lab', async () => {
    mockMemberId.mockResolvedValue(ADMIN);
    const { POST } = await route();
    const res = await POST(req('POST', { memberId: TEAMMATE }), ctx());
    expect(res.status).toBe(200);
    expect(mockAdd).toHaveBeenCalledWith(THREAD, TEAMMATE);
  });

  it('still requires the requester to be an admin or owner of that Co-Lab', async () => {
    mockMemberId.mockResolvedValue(TEAMMATE);
    const { POST } = await route();
    const res = await POST(req('POST', { memberId: TEAMMATE }), ctx());
    expect(res.status).toBe(403);
    expect(mockAdd).not.toHaveBeenCalled();
  });

  it('refuses without a session', async () => {
    mockMemberId.mockResolvedValue(null);
    const { POST } = await route();
    const res = await POST(req('POST', { memberId: TEAMMATE }), ctx());
    expect(res.status).toBe(401);
    expect(mockAdd).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown thread', async () => {
    mockMemberId.mockResolvedValue(ADMIN);
    const { POST } = await route();
    const res = await POST(req('POST', { memberId: TEAMMATE }), ctx('dm-unknown'));
    expect(res.status).toBe(404);
    expect(mockAdd).not.toHaveBeenCalled();
  });

  it('refuses a non-string member id', async () => {
    mockMemberId.mockResolvedValue(ADMIN);
    const { POST } = await route();
    const res = await POST(req('POST', { memberId: { $ne: null } }), ctx());
    expect(res.status).toBe(400);
    expect(mockAdd).not.toHaveBeenCalled();
  });
});

describe('removing a member is unchanged', () => {
  it('an admin may remove', async () => {
    mockMemberId.mockResolvedValue(ADMIN);
    const { DELETE } = await route();
    const res = await DELETE(req('DELETE', { memberId: TEAMMATE }), ctx());
    expect(res.status).toBe(200);
    expect(mockRemove).toHaveBeenCalledWith(THREAD, TEAMMATE);
  });
});
