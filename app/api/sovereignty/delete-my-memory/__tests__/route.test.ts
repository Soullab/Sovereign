import { NextRequest } from 'next/server';

import { POST } from '../route';
import { requireMemberId } from '@/lib/auth/session';

jest.mock('@/lib/auth/session', () => ({
  requireMemberId: jest.fn(),
}));

const mockDeleteUserMemory = jest.fn();
let serviceLoadable = true;

jest.mock(
  '../../../../../services/user-sovereignty/delete-memory-api.js',
  () => ({
    get UserDataSovereignty() {
      if (!serviceLoadable) throw new Error('service module unavailable');
      return { deleteUserMemory: mockDeleteUserMemory };
    },
  })
);

const MEMBER = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';
const PHRASE = 'DELETE ALL MY CONSCIOUSNESS DATA';
const NOT_DELETED =
  'We could not confirm that your memory was deleted. Please try again, or contact us so we can check for you.';

function post(body: unknown): NextRequest {
  return new NextRequest('http://localhost:3000/api/sovereignty/delete-my-memory', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const counts = {
  elemental_evolution_records: 3,
  wisdom_moments_records: 2,
  consciousness_memory_snapshots: 5,
  personality_profile_deleted: true,
  maia_adaptations_deleted: false,
};

describe('POST /api/sovereignty/delete-my-memory', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    serviceLoadable = true;
    (requireMemberId as jest.Mock).mockResolvedValue(MEMBER);
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('no session -> 401 and the service is not called', async () => {
    (requireMemberId as jest.Mock).mockRejectedValue(new Error('AUTH_REQUIRED'));
    const res = await POST(post({ confirmationPhrase: PHRASE }));
    expect(res.status).toBe(401);
    expect((await res.json()).success).toBe(false);
    expect(mockDeleteUserMemory).not.toHaveBeenCalled();
  });

  it('mismatched body userId -> 403 and no service call', async () => {
    const res = await POST(post({ userId: OTHER, confirmationPhrase: PHRASE }));
    expect(res.status).toBe(403);
    expect((await res.json()).success).toBe(false);
    expect(mockDeleteUserMemory).not.toHaveBeenCalled();
  });

  it('wrong confirmation phrase -> 400 and no service call', async () => {
    const res = await POST(post({ confirmationPhrase: 'delete it' }));
    expect(res.status).toBe(400);
    expect((await res.json()).success).toBe(false);
    expect(mockDeleteUserMemory).not.toHaveBeenCalled();
  });

  it('service unavailable (module cannot load) -> non-2xx, never success:true', async () => {
    serviceLoadable = false;
    const res = await POST(post({ confirmationPhrase: PHRASE }));
    const json = await res.json();
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(json.success).toBe(false);
    expect(json.error).toBe(NOT_DELETED);
  });

  it('service throws -> non-2xx, never success:true', async () => {
    mockDeleteUserMemory.mockRejectedValue(new Error('boom'));
    const res = await POST(post({ confirmationPhrase: PHRASE }));
    const json = await res.json();
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(json.success).toBe(false);
    expect(json.error).toBe(NOT_DELETED);
  });

  it('service reports failure (its 500 path) -> non-2xx, never success:true', async () => {
    mockDeleteUserMemory.mockImplementation(async (_req: unknown, res: any) => {
      res.status(500).json({ success: false, error: 'Memory deletion failed - your data remains protected' });
    });
    const res = await POST(post({ confirmationPhrase: PHRASE }));
    const json = await res.json();
    expect(res.status).toBe(500);
    expect(json.success).toBe(false);
    expect(json.error).toBe(NOT_DELETED);
  });

  it('service returns without replying -> non-2xx, never success:true', async () => {
    mockDeleteUserMemory.mockResolvedValue(undefined);
    const res = await POST(post({ confirmationPhrase: PHRASE }));
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect((await res.json()).success).toBe(false);
  });

  it('service replies 200 without deletion_complete -> not reported as success', async () => {
    mockDeleteUserMemory.mockImplementation(async (_req: unknown, res: any) => {
      res.json({ success: true });
    });
    const res = await POST(post({ confirmationPhrase: PHRASE }));
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect((await res.json()).success).toBe(false);
  });

  it('success -> success:true with counts, using only the session member id', async () => {
    mockDeleteUserMemory.mockImplementation(async (req: any, res: any) => {
      res.json({
        success: true,
        deletion_complete: true,
        user_id: req.body.userId,
        records_deleted: counts,
      });
    });
    const res = await POST(post({ confirmationPhrase: PHRASE, deleteReason: 'testing' }));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.records_deleted).toEqual(counts);
    expect(mockDeleteUserMemory).toHaveBeenCalledTimes(1);
    expect(mockDeleteUserMemory.mock.calls[0][0].body).toEqual({
      userId: MEMBER,
      confirmationPhrase: PHRASE,
      deleteReason: 'testing',
    });
  });

  it('success with body userId equal to the session member -> allowed, still session id', async () => {
    mockDeleteUserMemory.mockImplementation(async (_req: any, res: any) => {
      res.json({ success: true, deletion_complete: true, records_deleted: counts });
    });
    const res = await POST(post({ userId: MEMBER, confirmationPhrase: PHRASE }));
    expect(res.status).toBe(200);
    expect(mockDeleteUserMemory.mock.calls[0][0].body.userId).toBe(MEMBER);
  });

  it('session infrastructure error -> 503 and the service is not called', async () => {
    (requireMemberId as jest.Mock).mockRejectedValue(new Error('database unavailable'));
    const res = await POST(post({ confirmationPhrase: PHRASE }));
    expect(res.status).toBe(503);
    expect((await res.json()).success).toBe(false);
    expect(mockDeleteUserMemory).not.toHaveBeenCalled();
  });

  it.each([
    ['an array', []],
    ['an empty object', {}],
  ])('records_deleted as %s -> not reported as success', async (_label, recordsDeleted) => {
    mockDeleteUserMemory.mockImplementation(async (_req: unknown, res: any) => {
      res.json({ success: true, deletion_complete: true, records_deleted: recordsDeleted });
    });
    const res = await POST(post({ confirmationPhrase: PHRASE }));
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect((await res.json()).success).toBe(false);
  });

  it('a success reply followed by a failure reply -> not reported as success', async () => {
    mockDeleteUserMemory.mockImplementation(async (_req: unknown, res: any) => {
      res.json({ success: true, deletion_complete: true, records_deleted: counts });
      res.status(500).json({ success: false });
    });
    const res = await POST(post({ confirmationPhrase: PHRASE }));
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect((await res.json()).success).toBe(false);
  });

  it('failure message never claims nothing was removed', async () => {
    mockDeleteUserMemory.mockRejectedValue(new Error('boom'));
    const json = await (await POST(post({ confirmationPhrase: PHRASE }))).json();
    expect(json.error).toBe(NOT_DELETED);
    expect(json.error).not.toMatch(/nothing was removed/i);
  });

  it.each<[string, () => void, unknown]>([
    ['no session (401)', () => (requireMemberId as jest.Mock).mockRejectedValue(new Error('AUTH_REQUIRED')), { confirmationPhrase: PHRASE }],
    ['session infrastructure error (503)', () => (requireMemberId as jest.Mock).mockRejectedValue(new Error('db down')), { confirmationPhrase: PHRASE }],
    ['invalid body (400)', () => {}, []],
    ['mismatched userId (403)', () => {}, { userId: OTHER, confirmationPhrase: PHRASE }],
    ['wrong phrase (400)', () => {}, { confirmationPhrase: 'delete it' }],
    ['service unavailable', () => { serviceLoadable = false; }, { confirmationPhrase: PHRASE }],
    ['service failure', () => mockDeleteUserMemory.mockRejectedValue(new Error('boom')), { confirmationPhrase: PHRASE }],
    ['not confirmed', () => mockDeleteUserMemory.mockResolvedValue(undefined), { confirmationPhrase: PHRASE }],
    [
      'success (200)',
      () =>
        mockDeleteUserMemory.mockImplementation(async (_req: unknown, res: any) => {
          res.json({ success: true, deletion_complete: true, records_deleted: counts });
        }),
      { confirmationPhrase: PHRASE },
    ],
  ])('every answer is private, no-store: %s', async (_label, arrange, body) => {
    arrange();
    const res = await POST(post(body));
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  });
});
