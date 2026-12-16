/**
 * The member erasure surface may not report an outcome it did not produce.
 *
 * Sibling of accountDeletionHonesty.test.ts, which covers
 * /api/members/delete-account. This file covers
 * POST /api/sovereignty/delete-my-memory and the client-side deletion stub.
 *
 * HISTORY, because it is the reason this file exists.
 * The route once returned, from its catch branch:
 *   { success: true, message: 'Memory deletion request processed successfully',
 *     details: '... your request has been queued' }
 * Nothing was queued by that branch. A member who asked to be forgotten was told
 * it had happened, at the one moment they were most entitled to accuracy. Its
 * identity was also client-asserted: `userId` came from the request body.
 *
 * Both are repaired in the route as it now stands. This file exists so they
 * cannot come back quietly: a prose record of the defect can be restructured or
 * simply not read, and was. A test goes red.
 *
 * WHAT THIS PROVES: identity is session-derived, a body userId is not authority,
 * and `success: true` is reachable only when the deletion service reports that
 * it completed.
 * WHAT IT DOES NOT PROVE: that erasure works, or that it is complete.
 * F5 ERASURE CONFORMANCE remains FAIL / STOP
 * (docs/programme/F5_ERASURE_TRACE_ADJUDICATION_2026-09-17.md).
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { readFileSync } from 'fs';
import path from 'path';

const ROUTE_REL = 'app/api/sovereignty/delete-my-memory/route.ts';
const SRC = readFileSync(path.resolve(__dirname, '../../..', ROUTE_REL), 'utf8');
/** Comments describe the old behaviour verbatim; strip them before asserting. */
const code = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

describe('the route claims nothing it did not do', () => {
  it('never claims a deletion request was queued', () => {
    expect(code).not.toMatch(/queued/i);
  });

  it('never reports success from a catch branch', () => {
    // The original defect: the failure path answered with success: true.
    const catchBlocks = code.match(/catch\s*(\([^)]*\))?\s*\{[\s\S]*?\n  \}/g) ?? [];
    for (const block of catchBlocks) {
      expect({ claimsSuccess: /success:\s*true/.test(block) }).toEqual({ claimsSuccess: false });
    }
  });

  it('derives the member from the session, not the request body', () => {
    expect(code).toMatch(/requireMemberId\(\)/);
  });

  it('refuses a body userId that disagrees with the session', () => {
    expect(code).toMatch(/body\.userId[\s\S]{0,80}!==\s*memberId/);
  });

  it('gates success on the service reporting completion, not on being called', () => {
    expect(code).toMatch(/deletion_complete/);
    expect(code).toMatch(/records_deleted/);
  });

  it('does not let a response about one member be cached', () => {
    expect(code).toMatch(/no-store/);
  });
});

// ---------------------------------------------------------------------------

const MEMBER = '11111111-1111-4111-8111-111111111111';

const mockRequireMemberId = jest.fn<() => Promise<string>>();
jest.mock('@/lib/auth/session', () => ({
  __esModule: true,
  requireMemberId: () => mockRequireMemberId(),
}));

const mockDelete = jest.fn<(req: unknown, res: unknown) => Promise<unknown>>();
jest.mock(
  '../../../services/user-sovereignty/delete-memory-api.js',
  () => ({
    __esModule: false,
    UserDataSovereignty: {
      deleteUserMemory: (req: unknown, res: unknown) => mockDelete(req, res),
    },
  }),
  { virtual: true },
);

const PHRASE = 'DELETE ALL MY CONSCIOUSNESS DATA';

function req(body: unknown): any {
  return { json: async () => body, headers: new Headers() };
}

describe('behaviour: success is earned, never assumed', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRequireMemberId.mockResolvedValue(MEMBER);
  });

  it('a service that throws does NOT report success', async () => {
    mockDelete.mockRejectedValue(new Error('service down'));
    const { POST } = await import('@/app/api/sovereignty/delete-my-memory/route');
    const res = await POST(req({ confirmationPhrase: PHRASE }));

    const body: any = await res.json();
    expect({ ok: res.ok, success: body.success }).toEqual({ ok: false, success: false });
    expect(body.error).toMatch(/could not confirm/i);
  });

  it('a service that replies without completing does NOT report success', async () => {
    // The shape the old mock response wore: a cheerful body, nothing deleted.
    mockDelete.mockImplementation(async (_r: any, res: any) => {
      res.status(200).json({ success: true, message: 'processed successfully' });
    });
    const { POST } = await import('@/app/api/sovereignty/delete-my-memory/route');
    const res = await POST(req({ confirmationPhrase: PHRASE }));

    const body: any = await res.json();
    expect({ ok: res.ok, success: body.success }).toEqual({ ok: false, success: false });
  });

  it('an empty records_deleted does NOT report success', async () => {
    mockDelete.mockImplementation(async (_r: any, res: any) => {
      res.status(200).json({ success: true, deletion_complete: true, records_deleted: {} });
    });
    const { POST } = await import('@/app/api/sovereignty/delete-my-memory/route');
    const res = await POST(req({ confirmationPhrase: PHRASE }));

    expect((await res.json()).success).toBe(false);
  });

  it('reports success only when the service confirms what it removed', async () => {
    mockDelete.mockImplementation(async (_r: any, res: any) => {
      res.status(200).json({
        success: true,
        deletion_complete: true,
        records_deleted: { wisdom_moments: 3 },
      });
    });
    const { POST } = await import('@/app/api/sovereignty/delete-my-memory/route');
    const res = await POST(req({ confirmationPhrase: PHRASE }));

    const body: any = await res.json();
    expect({ success: body.success, records: body.records_deleted }).toEqual({
      success: true,
      records: { wisdom_moments: 3 },
    });
  });

  it('passes the SESSION member to the service, never a body userId', async () => {
    mockDelete.mockImplementation(async (_r: any, res: any) => {
      res.status(200).json({
        success: true,
        deletion_complete: true,
        records_deleted: { wisdom_moments: 1 },
      });
    });
    const { POST } = await import('@/app/api/sovereignty/delete-my-memory/route');
    await POST(req({ confirmationPhrase: PHRASE, userId: MEMBER }));

    const passed: any = mockDelete.mock.calls[0]?.[0];
    expect(passed?.body?.userId).toBe(MEMBER);
  });

  it('refuses a foreign body userId before touching the service', async () => {
    const { POST } = await import('@/app/api/sovereignty/delete-my-memory/route');
    const res = await POST(req({ confirmationPhrase: PHRASE, userId: 'someone-else' }));

    expect(res.status).toBe(403);
    expect(mockDelete).not.toHaveBeenCalled(); // nothing was attempted
  });

  it('refuses an unauthenticated caller before touching the service', async () => {
    mockRequireMemberId.mockRejectedValue(new Error('AUTH_REQUIRED'));
    const { POST } = await import('@/app/api/sovereignty/delete-my-memory/route');
    const res = await POST(req({ confirmationPhrase: PHRASE }));

    expect(res.status).toBe(401);
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it('refuses a wrong confirmation phrase before touching the service', async () => {
    const { POST } = await import('@/app/api/sovereignty/delete-my-memory/route');
    const res = await POST(req({ confirmationPhrase: 'please delete it' }));

    expect(res.status).toBe(400);
    expect(mockDelete).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------

describe('requestDataDeletion cannot report a success it never requested', () => {
  it('throws rather than returning a success flag', async () => {
    const mod = await import('@/lib/storage/sovereign');
    await expect(mod.requestDataDeletion('member-1')).rejects.toThrow(/not implemented/i);
  });
});
