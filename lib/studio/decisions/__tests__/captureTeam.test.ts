import { pickCaptureTeamId, endWithStop } from '../captureTeam';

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

describe('endWithStop', () => {
  it('adds a full stop when there is none', () => expect(endWithStop('Failed to create decision')).toBe('Failed to create decision.'));
  it('does not double existing punctuation', () => {
    for (const m of ['Failed.', 'Failed!', 'Failed?', 'Failed…']) expect(endWithStop(m)).toBe(m);
  });
  it('ignores trailing whitespace', () => expect(endWithStop('Failed to create decision  ')).toBe('Failed to create decision.'));
});
