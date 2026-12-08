/**
 * GET /api/team/decisions — Co-Lab boundary (fix unit F2, 2026-12-05).
 *
 * Before this fix the list had no team condition: it returned decisions from
 * the public channels of every team. These tests pin that the query is bound
 * to the caller's resolved team, that the team comes from server-side
 * resolution (which honours only a team the member has a role in), and that
 * the private-channel condition is still present.
 *
 * The DB and team resolution are mocked, so this pins the route's query and
 * its parameters. It does not execute SQL: row-level isolation against a real
 * database is covered by the Co-Lab constitutional gate once that gate is
 * extended to decisions (fix unit F5).
 */
import { NextRequest } from 'next/server';

const MEMBER = 'a0000000-0000-4000-8000-000000000001';
const OWN_TEAM = 'f0000000-0000-4000-8000-000000000001';
const OTHER_TEAM = 'f0000000-0000-4000-8000-000000000002';

const mockGetMemberIdFromRequest = jest.fn();
const mockResolveCurrentTeamId = jest.fn();
const mockQuery = jest.fn();

jest.mock('@/lib/auth/getMemberFromRequest', () => ({
  getMemberIdFromRequest: (...a: unknown[]) => mockGetMemberIdFromRequest(...a),
}));
jest.mock('@/lib/team/colabTeams', () => ({
  resolveCurrentTeamId: (...a: unknown[]) => mockResolveCurrentTeamId(...a),
  COLAB_TEAM_COOKIE: 'colab_team_id',
}));
jest.mock('@/lib/db/postgres', () => ({
  query: (...a: unknown[]) => mockQuery(...a),
}));

import { GET } from '../route';

function get(opts: { teamIdParam?: string; cookieTeam?: string } = {}) {
  const url = new URL('http://localhost/api/team/decisions');
  if (opts.teamIdParam) url.searchParams.set('teamId', opts.teamIdParam);
  const headers: Record<string, string> = {};
  if (opts.cookieTeam) headers.cookie = `colab_team_id=${opts.cookieTeam}`;
  return new NextRequest(url, { headers });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockGetMemberIdFromRequest.mockResolvedValue(MEMBER);
  mockResolveCurrentTeamId.mockResolvedValue(OWN_TEAM);
  mockQuery.mockResolvedValue({ rows: [] });
});

describe('GET /api/team/decisions — team boundary', () => {
  it('unauthenticated → 401, no team resolution, no query', async () => {
    mockGetMemberIdFromRequest.mockResolvedValue(null);
    const res = await GET(get());
    expect(res.status).toBe(401);
    expect(mockResolveCurrentTeamId).not.toHaveBeenCalled();
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('binds the query to the resolved team', async () => {
    const res = await GET(get());
    expect(res.status).toBe(200);
    expect(mockQuery).toHaveBeenCalledTimes(1);
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toMatch(/c\.team_id\s*=\s*\$2/);
    expect(params).toEqual([MEMBER, OWN_TEAM]);
  });

  it('a requested team is passed to server-side resolution, and only the RESOLVED team reaches the query', async () => {
    // The member asks for a team they have no role in. resolveCurrentTeamId
    // (mocked here, as in production) routes them to their own Co-Lab.
    mockResolveCurrentTeamId.mockResolvedValue(OWN_TEAM);
    await GET(get({ teamIdParam: OTHER_TEAM }));
    expect(mockResolveCurrentTeamId).toHaveBeenCalledWith(MEMBER, OTHER_TEAM);
    const [, params] = mockQuery.mock.calls[0];
    expect(params).toEqual([MEMBER, OWN_TEAM]);
    expect(params).not.toContain(OTHER_TEAM);
  });

  it('?teamId wins over the cookie; the cookie is used when there is no param', async () => {
    await GET(get({ teamIdParam: OTHER_TEAM, cookieTeam: OWN_TEAM }));
    expect(mockResolveCurrentTeamId).toHaveBeenLastCalledWith(MEMBER, OTHER_TEAM);
    await GET(get({ cookieTeam: OWN_TEAM }));
    expect(mockResolveCurrentTeamId).toHaveBeenLastCalledWith(MEMBER, OWN_TEAM);
    await GET(get());
    expect(mockResolveCurrentTeamId).toHaveBeenLastCalledWith(MEMBER, null);
  });

  it('no resolvable team → empty list, no query', async () => {
    mockResolveCurrentTeamId.mockResolvedValue(null);
    const res = await GET(get());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ decisions: [] });
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('keeps the private-channel condition inside the team', async () => {
    await GET(get());
    const [sql] = mockQuery.mock.calls[0];
    expect(sql).toMatch(/c\.is_private\s*=\s*FALSE/);
    expect(sql).toMatch(/team_channel_members/);
  });

  it('maps rows to the existing response shape', async () => {
    mockQuery.mockResolvedValue({
      rows: [
        {
          id: 'd1', title: 'T', context: 'C', status: 'draft', created_at: '2026-12-05T00:00:00Z',
          source_message_id: 'm1', source_channel_id: 'c1', channel_slug: 'general',
          channel_name: 'General', captured_by_name: 'A', source_kind: null, task_count: 0, tasks: [],
        },
      ],
    });
    const body = await (await GET(get())).json();
    expect(body.decisions).toHaveLength(1);
    expect(body.decisions[0]).toMatchObject({ id: 'd1', channelSlug: 'general', taskCount: 0 });
  });
});
