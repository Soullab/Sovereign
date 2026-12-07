/**
 * POST /api/sovereignty/delete-my-memory — identity from the session, honest outcome.
 *
 * Behavioural proof (handler level, service mocked):
 *   - no session → 401, the service is never called;
 *   - a body userId naming another member → 403, the service is never called;
 *   - the service always receives the SESSION member, never a body value;
 *   - success only when the service confirms the deletion; every other outcome
 *     (load failure, throw, 500, an answer that confirms nothing) is success: false.
 * And the access-matrix mapping: the route is mapped explicitly and is never public.
 */
import { NextRequest, NextResponse } from 'next/server';

const SESSION_MEMBER = 'fictional-member-a';
const OTHER_MEMBER = 'fictional-member-b';
const PHRASE = 'DELETE ALL MY CONSCIOUSNESS DATA';

const mockRequireSessionMember = jest.fn();
jest.mock('@/lib/auth/requireSessionMember', () => ({
  requireSessionMember: (...args: unknown[]) => mockRequireSessionMember(...args),
}));

const mockDeleteUserMemory = jest.fn();
let mockServiceLoadFails = false;
jest.mock('../../../../../services/user-sovereignty/delete-memory-api.js', () => {
  if (mockServiceLoadFails) throw new Error('Cannot find module');
  return { UserDataSovereignty: { deleteUserMemory: (...args: unknown[]) => mockDeleteUserMemory(...args) } };
});

function post(body: unknown): NextRequest {
  return new NextRequest('http://localhost/api/sovereignty/delete-my-memory', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function signedIn(memberId = SESSION_MEMBER) {
  mockRequireSessionMember.mockResolvedValue({ memberId });
}

/** What the real service writes on a completed deletion (it calls res.json and returns nothing). */
function serviceConfirms() {
  mockDeleteUserMemory.mockImplementation(async (req: any, res: any) => {
    res.json({ success: true, deletion_complete: true, user_id: req.body.userId, records_deleted: {} });
  });
}

async function load() {
  return (await import('../route')).POST;
}

beforeEach(() => {
  mockRequireSessionMember.mockReset();
  mockDeleteUserMemory.mockReset();
});

describe('identity comes from the session only', () => {
  it('refuses a request with no session and deletes nothing', async () => {
    mockRequireSessionMember.mockResolvedValue({
      error: NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 }),
    });
    const POST = await load();
    const res = await POST(post({ userId: OTHER_MEMBER, confirmationPhrase: PHRASE }));
    expect(res.status).toBe(401);
    expect((await res.json()).success).toBe(false);
    expect(mockDeleteUserMemory).not.toHaveBeenCalled();
  });

  it('refuses a body userId naming another member and deletes nothing', async () => {
    signedIn();
    serviceConfirms();
    const POST = await load();
    const res = await POST(post({ userId: OTHER_MEMBER, confirmationPhrase: PHRASE }));
    expect(res.status).toBe(403);
    expect((await res.json()).success).toBe(false);
    expect(mockDeleteUserMemory).not.toHaveBeenCalled();
  });

  it('deletes the session member when no userId is sent', async () => {
    signedIn();
    serviceConfirms();
    const POST = await load();
    const res = await POST(post({ confirmationPhrase: PHRASE }));
    expect(res.status).toBe(200);
    expect(mockDeleteUserMemory).toHaveBeenCalledTimes(1);
    expect(mockDeleteUserMemory.mock.calls[0][0].body.userId).toBe(SESSION_MEMBER);
  });

  it('accepts a body userId equal to the session member and still passes the session id', async () => {
    signedIn();
    serviceConfirms();
    const POST = await load();
    const res = await POST(post({ userId: SESSION_MEMBER, confirmationPhrase: PHRASE }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.deletion_complete).toBe(true);
    expect(mockDeleteUserMemory.mock.calls[0][0].body.userId).toBe(SESSION_MEMBER);
  });
});

describe('success only when the deletion is confirmed', () => {
  it('reports failure when the service answers without confirming (the former false-success path)', async () => {
    signedIn();
    mockDeleteUserMemory.mockResolvedValue(undefined);
    const POST = await load();
    const res = await POST(post({ confirmationPhrase: PHRASE }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(JSON.stringify(body)).not.toMatch(/processed successfully|queued/i);
  });

  it('reports failure when the service writes a 500', async () => {
    signedIn();
    mockDeleteUserMemory.mockImplementation(async (_req: any, res: any) => {
      res.status(500).json({ success: false, error: 'Memory deletion failed', details: 'connect ECONNREFUSED' });
    });
    const POST = await load();
    const res = await POST(post({ confirmationPhrase: PHRASE }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(JSON.stringify(body)).not.toContain('ECONNREFUSED');
  });

  it('reports failure when the service throws', async () => {
    signedIn();
    mockDeleteUserMemory.mockRejectedValue(new Error('boom'));
    const POST = await load();
    const res = await POST(post({ confirmationPhrase: PHRASE }));
    expect(res.status).toBe(500);
    expect((await res.json()).success).toBe(false);
  });

  it('reports a success-shaped answer that does not confirm completion as failure', async () => {
    signedIn();
    mockDeleteUserMemory.mockImplementation(async (_req: any, res: any) => {
      res.json({ success: true, message: 'queued' });
    });
    const POST = await load();
    const res = await POST(post({ confirmationPhrase: PHRASE }));
    expect(res.status).toBe(500);
    expect((await res.json()).success).toBe(false);
  });

  it('passes a wrong confirmation phrase back as 400, not success', async () => {
    signedIn();
    mockDeleteUserMemory.mockImplementation(async (_req: any, res: any) =>
      res.status(400).json({ error: 'Invalid confirmation phrase.', required_phrase: PHRASE }),
    );
    const POST = await load();
    const res = await POST(post({ confirmationPhrase: 'nope' }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.required_phrase).toBe(PHRASE);
  });

  it('reports 503 and deletes nothing when the service cannot load', async () => {
    signedIn();
    mockServiceLoadFails = true;
    jest.resetModules();
    try {
      const { POST } = require('../route');
      const res = await POST(post({ confirmationPhrase: PHRASE }));
      expect(res.status).toBe(503);
      const body = await res.json();
      expect(body.success).toBe(false);
      expect(JSON.stringify(body)).not.toMatch(/processed successfully|queued/i);
    } finally {
      mockServiceLoadFails = false;
      jest.resetModules();
    }
    expect(mockDeleteUserMemory).not.toHaveBeenCalled();
  });
});

describe('access matrix', () => {
  const PATH = '/api/sovereignty/delete-my-memory';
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
    expect(result.unmapped).toBeFalsy();
  });

  it('admits a signed-in member (the handler then scopes to that member)', async () => {
    const { checkAccess } = await import('@/config/accessMatrix');
    expect(checkAccess(PATH, 'free', ['member'], true).allowed).toBe(true);
  });
});
