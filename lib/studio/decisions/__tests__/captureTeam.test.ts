import { pickCaptureTeamId } from '../captureTeam';

describe('pickCaptureTeamId', () => {
  const teams = [{ id: 'a', role: 'member' }, { id: 'b', role: 'viewer' }, { id: 'c', role: 'owner' }, { id: 'd', role: 'admin' }, { id: 'e' }];
  it('keeps a team the member can capture into', () => {
    for (const id of ['a', 'c', 'd']) expect(pickCaptureTeamId(id, teams)).toBe(id);
  });
  it('drops viewer, missing role, unknown and empty', () => {
    for (const id of ['b', 'e', 'zzz', '', null]) expect(pickCaptureTeamId(id as any, teams)).toBeNull();
  });
  it('unknown membership (lookup failed): keeps the stored id', () => {
    expect(pickCaptureTeamId('a', null)).toBe('a');
    expect(pickCaptureTeamId(null, null)).toBeNull();
  });
});
