/**
 * The DM page must look the thread up inside the active Co-Lab, resolved the
 * same way as the sidebar. Before this fix it called listDMThreads without a
 * team, so every thread read "DM thread not found".
 */
const cookieGet = jest.fn();
jest.mock('next/headers', () => ({ cookies: async () => ({ get: cookieGet }) }));
jest.mock('next/navigation', () => ({ redirect: jest.fn(() => { throw new Error('redirect'); }) }));
jest.mock('@/lib/db/postgres', () => ({ query: jest.fn(async () => ({ rows: [{ id: 'm1' }] })) }));
const listDMThreads = jest.fn();
jest.mock('@/lib/team/DMService', () => ({ listDMThreads: (...a: unknown[]) => listDMThreads(...a) }));
const resolveCurrentTeamId = jest.fn();
jest.mock('@/lib/team/colabTeams', () => ({
  COLAB_TEAM_COOKIE: 'colab_team',
  resolveCurrentTeamId: (...a: unknown[]) => resolveCurrentTeamId(...a),
}));
jest.mock('@/components/team/DMView', () => ({ DMView: () => null }));

import DMPage from '../(shell)/dm/[dmId]/page';

beforeEach(() => {
  jest.clearAllMocks();
  cookieGet.mockImplementation((name: string) =>
    name === 'maia_member_id' ? { value: 'm1' } : name === 'colab_team' ? { value: 'team-a' } : undefined,
  );
});

test('looks the thread up in the active Co-Lab and finds it', async () => {
  resolveCurrentTeamId.mockResolvedValue('team-a');
  listDMThreads.mockResolvedValue([{ id: 'dm-1' }]);
  const el = (await DMPage({ params: Promise.resolve({ dmId: 'dm-1' }) })) as { props: { dmThread?: { id: string } } };
  expect(resolveCurrentTeamId).toHaveBeenCalledWith('m1', 'team-a');
  expect(listDMThreads).toHaveBeenCalledWith('m1', 'team-a');
  expect(el.props.dmThread).toEqual({ id: 'dm-1' });
});

test('a thread outside the active Co-Lab is still not shown', async () => {
  resolveCurrentTeamId.mockResolvedValue('team-a');
  listDMThreads.mockResolvedValue([]);
  const el = (await DMPage({ params: Promise.resolve({ dmId: 'dm-2' }) })) as { props: { dmThread?: unknown } };
  expect(el.props.dmThread).toBeUndefined();
});

test('with no resolvable Co-Lab it lists nothing', async () => {
  resolveCurrentTeamId.mockResolvedValue(null);
  await DMPage({ params: Promise.resolve({ dmId: 'dm-1' }) });
  expect(listDMThreads).not.toHaveBeenCalled();
});
