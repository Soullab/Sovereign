/**
 * requireChannelAccess — team boundary on public channels (fix unit F3, 2026-12-05).
 *
 * Before this fix a public channel was open to any signed-in member who held
 * its id, whatever their team. These tests pin:
 *   - public channel → the caller must have access to the channel's Co-Lab;
 *   - reads use canReadTeam (keeps the documented read-only accommodation for
 *     the legacy default workspace), writes use canActInTeam (explicit role);
 *   - an unstated mode is treated as a write (fail closed);
 *   - private-channel behaviour is unchanged and never consults team access.
 *
 * The DB and the team helpers are mocked: what is under test is the decision
 * logic in requireChannelAccess, not the helpers' SQL.
 */
const mockQuery = jest.fn();
const mockCanReadTeam = jest.fn();
const mockCanActInTeam = jest.fn();

jest.mock('@/lib/db/postgres', () => ({
  query: (...a: unknown[]) => mockQuery(...a),
}));
jest.mock('@/lib/team/colabTeams', () => ({
  canReadTeam: (...a: unknown[]) => mockCanReadTeam(...a),
  canActInTeam: (...a: unknown[]) => mockCanActInTeam(...a),
}));

import { requireChannelAccess } from '../permissions';

const CHANNEL = 'c0000000-0000-4000-8000-000000000001';
const MEMBER = 'a0000000-0000-4000-8000-000000000001';
const TEAM = 'f0000000-0000-4000-8000-000000000001';

function channelRow(row: { is_private: boolean; is_member: boolean; team_id: string | null } | null) {
  mockQuery.mockResolvedValue({ rows: row ? [row] : [] });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockCanReadTeam.mockResolvedValue(false);
  mockCanActInTeam.mockResolvedValue(false);
});

describe('requireChannelAccess — public channels are public within their team only', () => {
  it('read: a member with no access to the team is refused', async () => {
    channelRow({ is_private: false, is_member: false, team_id: TEAM });
    const res = await requireChannelAccess(CHANNEL, MEMBER, 'read');
    expect(res).toEqual({ allowed: false, reason: 'not_member' });
    expect(mockCanReadTeam).toHaveBeenCalledWith(MEMBER, TEAM);
  });

  it('write: a member with no role in the team is refused', async () => {
    channelRow({ is_private: false, is_member: false, team_id: TEAM });
    const res = await requireChannelAccess(CHANNEL, MEMBER, 'write');
    expect(res).toEqual({ allowed: false, reason: 'not_member' });
    expect(mockCanActInTeam).toHaveBeenCalledWith(MEMBER, TEAM);
  });

  it('read: allowed when canReadTeam allows; write access is not consulted', async () => {
    channelRow({ is_private: false, is_member: false, team_id: TEAM });
    mockCanReadTeam.mockResolvedValue(true);
    expect(await requireChannelAccess(CHANNEL, MEMBER, 'read')).toEqual({ allowed: true });
    expect(mockCanActInTeam).not.toHaveBeenCalled();
  });

  it('write: allowed only by canActInTeam; a read-only accommodation does not grant it', async () => {
    channelRow({ is_private: false, is_member: false, team_id: TEAM });
    mockCanReadTeam.mockResolvedValue(true); // e.g. the legacy default workspace
    mockCanActInTeam.mockResolvedValue(false);
    expect(await requireChannelAccess(CHANNEL, MEMBER, 'write')).toEqual({
      allowed: false,
      reason: 'not_member',
    });
    expect(mockCanReadTeam).not.toHaveBeenCalled();

    mockCanActInTeam.mockResolvedValue(true);
    expect(await requireChannelAccess(CHANNEL, MEMBER, 'write')).toEqual({ allowed: true });
  });

  it('an unstated mode is treated as a write (fail closed)', async () => {
    channelRow({ is_private: false, is_member: false, team_id: TEAM });
    mockCanReadTeam.mockResolvedValue(true);
    mockCanActInTeam.mockResolvedValue(false);
    expect(await requireChannelAccess(CHANNEL, MEMBER)).toEqual({
      allowed: false,
      reason: 'not_member',
    });
    expect(mockCanActInTeam).toHaveBeenCalledWith(MEMBER, TEAM);
  });

  it('channel membership alone does not open a public channel in a team the member is not in', async () => {
    channelRow({ is_private: false, is_member: true, team_id: TEAM });
    expect(await requireChannelAccess(CHANNEL, MEMBER, 'read')).toEqual({
      allowed: false,
      reason: 'not_member',
    });
  });

  it('a public channel with no team is refused without consulting team access', async () => {
    channelRow({ is_private: false, is_member: false, team_id: null });
    expect(await requireChannelAccess(CHANNEL, MEMBER, 'read')).toEqual({
      allowed: false,
      reason: 'not_member',
    });
    expect(mockCanReadTeam).not.toHaveBeenCalled();
    expect(mockCanActInTeam).not.toHaveBeenCalled();
  });
});

describe('requireChannelAccess — unchanged behaviour', () => {
  it('unknown channel → not_found', async () => {
    channelRow(null);
    expect(await requireChannelAccess(CHANNEL, MEMBER, 'read')).toEqual({
      allowed: false,
      reason: 'not_found',
    });
  });

  it('private channel: channel member allowed, for read and write, without a team lookup', async () => {
    channelRow({ is_private: true, is_member: true, team_id: TEAM });
    expect(await requireChannelAccess(CHANNEL, MEMBER, 'read')).toEqual({ allowed: true });
    expect(await requireChannelAccess(CHANNEL, MEMBER, 'write')).toEqual({ allowed: true });
    expect(mockCanReadTeam).not.toHaveBeenCalled();
    expect(mockCanActInTeam).not.toHaveBeenCalled();
  });

  it('private channel: non-member refused even with a team role', async () => {
    channelRow({ is_private: true, is_member: false, team_id: TEAM });
    mockCanReadTeam.mockResolvedValue(true);
    mockCanActInTeam.mockResolvedValue(true);
    expect(await requireChannelAccess(CHANNEL, MEMBER, 'read')).toEqual({
      allowed: false,
      reason: 'not_member',
    });
  });

  it('looks the channel up by id with the member id bound, and reads its team', async () => {
    channelRow({ is_private: true, is_member: true, team_id: TEAM });
    await requireChannelAccess(CHANNEL, MEMBER, 'read');
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toMatch(/tc\.team_id/);
    expect(params).toEqual([CHANNEL, MEMBER]);
  });
});
