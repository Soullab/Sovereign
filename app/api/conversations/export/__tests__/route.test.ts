/**
 * /api/conversations/export — the exported member is the session member, nobody else.
 *
 * Behavioural proof (handler level, database mocked), for GET and POST:
 *   - no session → 401 and no read;
 *   - a userId naming another member → 403 and no read;
 *   - with no userId (or the session's own id) the read is scoped to the session member.
 * And the access-matrix mapping: the route is mapped explicitly and is never public.
 */
import { NextRequest, NextResponse } from 'next/server';

const SESSION_MEMBER = 'fictional-member-a';
const OTHER_MEMBER = 'fictional-member-b';

const mockRequireSessionMember = jest.fn();
jest.mock('@/lib/auth/requireSessionMember', () => ({
  requireSessionMember: (...args: unknown[]) => mockRequireSessionMember(...args),
}));

const mockQuery = jest.fn();
jest.mock('@/lib/db/postgres', () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));

const ROW = {
  id: 'm1',
  session_id: 'conv-a',
  user_id: SESSION_MEMBER,
  role: 'user',
  content: 'a fictional line',
  timestamp: '2026-12-07T00:00:00.000Z',
  metadata: {},
  created_at: '2026-12-07T00:00:00.000Z',
};

function get(query: string): NextRequest {
  return new NextRequest(`http://localhost/api/conversations/export${query}`);
}

function post(body: unknown): NextRequest {
  return new NextRequest('http://localhost/api/conversations/export', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function load() {
  return import('../route');
}

beforeEach(() => {
  mockRequireSessionMember.mockReset();
  mockQuery.mockReset();
  mockQuery.mockResolvedValue({ rows: [ROW] });
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

function signedIn() {
  mockRequireSessionMember.mockResolvedValue({ memberId: SESSION_MEMBER });
}

function signedOut() {
  mockRequireSessionMember.mockResolvedValue({
    error: NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 }),
  });
}

describe('GET', () => {
  it('refuses a request with no session and reads nothing', async () => {
    signedOut();
    const { GET } = await load();
    const res = await GET(get(`?userId=${OTHER_MEMBER}&format=txt`));
    expect(res.status).toBe(401);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('refuses a userId naming another member and reads nothing', async () => {
    signedIn();
    const { GET } = await load();
    const res = await GET(get(`?userId=${OTHER_MEMBER}&format=txt`));
    expect(res.status).toBe(403);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('exports the session member when no userId is sent', async () => {
    signedIn();
    const { GET } = await load();
    const res = await GET(get('?format=txt'));
    expect(res.status).toBe(200);
    expect(mockQuery).toHaveBeenCalledTimes(1);
    expect(mockQuery.mock.calls[0][1][0]).toBe(SESSION_MEMBER);
  });

  it('accepts the session member’s own id and still reads by the session id', async () => {
    signedIn();
    const { GET } = await load();
    const res = await GET(get(`?userId=${SESSION_MEMBER}&format=json`));
    expect(res.status).toBe(200);
    expect(mockQuery.mock.calls[0][1][0]).toBe(SESSION_MEMBER);
  });
});

describe('POST', () => {
  it('refuses a request with no session and reads nothing', async () => {
    signedOut();
    const { POST } = await load();
    const res = await POST(post({ userId: OTHER_MEMBER, format: 'json' }));
    expect(res.status).toBe(401);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('refuses a body userId naming another member and reads nothing', async () => {
    signedIn();
    const { POST } = await load();
    const res = await POST(post({ userId: OTHER_MEMBER, format: 'json' }));
    expect(res.status).toBe(403);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('exports the session member when no userId is sent', async () => {
    signedIn();
    const { POST } = await load();
    const res = await POST(post({ format: 'json' }));
    expect(res.status).toBe(200);
    expect(mockQuery.mock.calls[0][1][0]).toBe(SESSION_MEMBER);
  });
});

describe('access matrix', () => {
  const PATH = '/api/conversations/export';
  const saved = process.env.ACCESS_CONTROL_MODE;
  afterAll(() => {
    if (saved === undefined) delete process.env.ACCESS_CONTROL_MODE;
    else process.env.ACCESS_CONTROL_MODE = saved;
  });

  it('maps the route explicitly, never public', async () => {
    const { matchRule } = await import('@/config/accessMatrix');
    const rule = matchRule(PATH);
    expect(rule?.exact).toBe(PATH);
    expect(rule?.public).toBeFalsy();
  });

  it.each(['permissive', 'strict'])('denies an unauthenticated request in %s mode', async (mode) => {
    process.env.ACCESS_CONTROL_MODE = mode;
    const { checkAccess } = await import('@/config/accessMatrix');
    const result = checkAccess(PATH, 'free', [], false);
    expect(result.allowed).toBe(false);
    expect(result.reason).toBe('unauthenticated');
  });

  it('admits a signed-in member (the handler then scopes to that member)', async () => {
    const { checkAccess } = await import('@/config/accessMatrix');
    expect(checkAccess(PATH, 'free', ['member'], true).allowed).toBe(true);
  });
});
