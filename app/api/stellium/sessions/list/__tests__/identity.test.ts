/**
 * Listing and creating sessions acts only for the verified session's own member and practice; a practitionerId in
 * the request is ignored, and a session is created only for a client of the same practice. Fictional ids.
 * Owner ids used: member id for practitioner_sessions (-> members.id); practice id to check the client
 * (practitioner_clients.practitioner_id -> practitioners.id).
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/db/postgres', () => ({ query: jest.fn() }));
jest.mock('@/lib/stellium/sessions', () => ({
  getSessions: jest.fn().mockResolvedValue({ sessions: [], total: 0 }), getUpcomingSessions: jest.fn().mockResolvedValue([]),
  createSession: jest.fn().mockResolvedValue({ id: 's' }), getSessionStats: jest.fn().mockResolvedValue({}),
  getSessionsNeedingFollowUp: jest.fn().mockResolvedValue([]),
}));

import { GET, POST } from '../route';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { query } from '@/lib/db/postgres';
import { createSession, getSessionStats, getSessions, getSessionsNeedingFollowUp, getUpcomingSessions } from '@/lib/stellium/sessions';

const resolve = getMemberIdFromRequest as jest.MockedFunction<typeof getMemberIdFromRequest>;
const q = query as jest.MockedFunction<typeof query>;
const MEMBER = '00000000-0000-4000-8000-0000000000a1';
const OTHER_MEMBER = '00000000-0000-4000-8000-0000000000b2';
const MY_PRACTICE = '10000000-0000-4000-8000-0000000000a1';
const OTHER_PRACTICE = '10000000-0000-4000-8000-0000000000b2';
const MY_CLIENT = '20000000-0000-4000-8000-000000000001';
const OTHERS_CLIENT = '20000000-0000-4000-8000-000000000002';
const req = (qs: string) => ({ nextUrl: new URL(`http://localhost/api/stellium/sessions/list?${qs}`), headers: new Headers() }) as never;
const post = (body: unknown) => ({ json: async () => body, headers: new Headers() }) as never;

beforeEach(() => {
  jest.clearAllMocks();
  q.mockImplementation(async (sql: string, params?: unknown[]) => {
    if (/FROM practitioners WHERE member_id/.test(sql)) {
      return (params?.[0] === MEMBER ? { rows: [{ id: MY_PRACTICE }], rowCount: 1 } : { rows: [], rowCount: 0 }) as never;
    }
    if (/FROM practitioner_clients WHERE id = \$1 AND practitioner_id = \$2/.test(sql)) {
      const mine = params?.[0] === MY_CLIENT && params?.[1] === MY_PRACTICE;
      return { rows: mine ? [{}] : [], rowCount: mine ? 1 : 0 } as never;
    }
    return { rows: [], rowCount: 0 } as never;
  });
});

it('listing, counting and upcoming naming another owner read only the session member', async () => {
  resolve.mockResolvedValue(MEMBER);
  expect((await GET(req(`practitionerId=${OTHER_MEMBER}`))).status).toBe(200);
  expect((getSessions as jest.Mock).mock.calls[0][0]).toBe(MEMBER);
  await GET(req(`practitionerId=${OTHER_MEMBER}&stats=true`));
  await GET(req(`practitionerId=${OTHER_MEMBER}&upcoming=true`));
  await GET(req(`practitionerId=${OTHER_MEMBER}&needsFollowUp=true`));
  expect(getSessionStats).toHaveBeenCalledWith(MEMBER);
  expect(getUpcomingSessions).toHaveBeenCalledWith(MEMBER, 7);
  expect(getSessionsNeedingFollowUp).toHaveBeenCalledWith(MEMBER);
  expect(getSessions).not.toHaveBeenCalledWith(OTHER_MEMBER, expect.anything());
});

it('creating a session naming another owner creates it for the session member and own client', async () => {
  resolve.mockResolvedValue(MEMBER);
  const body = { practitionerId: OTHER_PRACTICE, client_id: MY_CLIENT, session_type: 'natal_reading' };
  expect((await POST(post(body))).status).toBe(200);
  expect(createSession).toHaveBeenCalledWith(MEMBER, { client_id: MY_CLIENT, session_type: 'natal_reading' });
  expect(createSession).not.toHaveBeenCalledWith(OTHER_PRACTICE, expect.anything());
});

it("a session is never created for someone else's client", async () => {
  resolve.mockResolvedValue(MEMBER);
  const res = await POST(post({ practitionerId: OTHER_PRACTICE, client_id: OTHERS_CLIENT, session_type: 'natal_reading' }));
  expect(res.status).toBe(404);
  expect(createSession).not.toHaveBeenCalled();
});

it('without a session, or without a practice, nothing is read or created', async () => {
  resolve.mockResolvedValue(null);
  expect((await GET(req(`practitionerId=${OTHER_MEMBER}`))).status).toBe(401);
  expect((await POST(post({ client_id: MY_CLIENT, session_type: 'x' }))).status).toBe(401);
  resolve.mockResolvedValue('00000000-0000-4000-8000-0000000000c3');
  expect((await GET(req(`practitionerId=${OTHER_MEMBER}`))).status).toBe(403);
  expect((await POST(post({ client_id: MY_CLIENT, session_type: 'x' }))).status).toBe(403);
  expect(getSessions).not.toHaveBeenCalled();
  expect(createSession).not.toHaveBeenCalled();
});
