/**
 * GET /api/user/profile — only the session member's own profile, looked up by id.
 *
 * Behavioural proof (handler level, database mocked):
 *   - no session → 401 and no lookup;
 *   - a userId naming another member, or any other identifier (a username, a passkey),
 *     → 403 and no lookup;
 *   - the lookup is by the session member's id only and never matches on username or passkey;
 *   - guest ids keep their existing guest answer.
 * And the access-matrix mapping: the route is mapped explicitly and is never public.
 */
import { NextRequest, NextResponse } from 'next/server';

const SESSION_MEMBER = '00000000-0000-4000-8000-00000000000a';
const OTHER_MEMBER = '00000000-0000-4000-8000-00000000000b';

const mockRequireSessionMember = jest.fn();
jest.mock('@/lib/auth/requireSessionMember', () => ({
  requireSessionMember: (...args: unknown[]) => mockRequireSessionMember(...args),
}));

const mockQuery = jest.fn();
jest.mock('@/lib/db/postgres', () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));

function get(query: string): NextRequest {
  return new NextRequest(`http://localhost/api/user/profile${query}`);
}

async function load() {
  return (await import('../route')).GET;
}

beforeEach(() => {
  mockRequireSessionMember.mockReset();
  mockQuery.mockReset();
  mockQuery.mockResolvedValue({
    rows: [{ id: SESSION_MEMBER, name: 'Fictional A', username: 'fictional-a', preferred_name: null }],
  });
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

function signedIn() {
  mockRequireSessionMember.mockResolvedValue({ memberId: SESSION_MEMBER });
}

it('refuses a request with no session and looks nothing up', async () => {
  mockRequireSessionMember.mockResolvedValue({
    error: NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 }),
  });
  const GET = await load();
  const res = await GET(get(`?userId=${OTHER_MEMBER}`));
  expect(res.status).toBe(401);
  expect(mockQuery).not.toHaveBeenCalled();
});

it.each([
  ['another member id', OTHER_MEMBER],
  ['a username', 'fictional-b'],
  ['a passkey-shaped value', 'FICTIONAL-B-KEY-0000'],
])('refuses %s and looks nothing up', async (_label, value) => {
  signedIn();
  const GET = await load();
  const res = await GET(get(`?userId=${encodeURIComponent(value)}`));
  expect(res.status).toBe(403);
  expect((await res.json()).success).toBe(false);
  expect(mockQuery).not.toHaveBeenCalled();
});

it.each([
  ['its own id', `?userId=${SESSION_MEMBER}`],
  ['no id', ''],
])('looks up the session member by id only when sent %s', async (_label, query) => {
  signedIn();
  const GET = await load();
  const res = await GET(get(query));
  expect(res.status).toBe(200);
  const body = await res.json();
  expect(body.user.id).toBe(SESSION_MEMBER);
  expect(mockQuery).toHaveBeenCalledTimes(1);
  const [sql, params] = mockQuery.mock.calls[0];
  expect(params).toEqual([SESSION_MEMBER]);
  expect(sql).not.toMatch(/\bpasskey\b/i);
  expect(sql).not.toMatch(/\busername\s*=/i);
});

it('keeps the guest answer for a guest id without a lookup', async () => {
  signedIn();
  const GET = await load();
  const res = await GET(get('?userId=guest'));
  expect(res.status).toBe(200);
  expect((await res.json()).user.isGuest).toBe(true);
  expect(mockQuery).not.toHaveBeenCalled();
});

describe('access matrix', () => {
  const PATH = '/api/user/profile';
  const saved = process.env.ACCESS_CONTROL_MODE;
  afterAll(() => {
    if (saved === undefined) delete process.env.ACCESS_CONTROL_MODE;
    else process.env.ACCESS_CONTROL_MODE = saved;
  });

  it('maps the route explicitly, never public', async () => {
    const { matchRule } = await import('@/config/accessMatrix');
    expect(matchRule(PATH)?.exact).toBe(PATH);
    expect(matchRule(PATH)?.public).toBeFalsy();
  });

  it.each(['permissive', 'strict'])('denies an unauthenticated request in %s mode', async (mode) => {
    process.env.ACCESS_CONTROL_MODE = mode;
    const { checkAccess } = await import('@/config/accessMatrix');
    expect(checkAccess(PATH, 'free', [], false).allowed).toBe(false);
  });
});
