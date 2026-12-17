/**
 * Listing and creating clients acts only within the verified session's own practice; a practitionerId in the
 * request is ignored. Fictional ids.
 * Owner id used: practice id (practitioner_clients.practitioner_id -> practitioners.id).
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/db/postgres', () => ({ query: jest.fn() }));
jest.mock('@/lib/stellium/clients', () => ({
  getClients: jest.fn().mockResolvedValue({ clients: [], total: 0 }),
  getClientStats: jest.fn().mockResolvedValue({ total: 0 }),
  createClient: jest.fn().mockResolvedValue({ id: 'c' }),
}));

import { GET, POST } from '../route';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { query } from '@/lib/db/postgres';
import { createClient, getClients, getClientStats } from '@/lib/stellium/clients';

const resolve = getMemberIdFromRequest as jest.MockedFunction<typeof getMemberIdFromRequest>;
const q = query as jest.MockedFunction<typeof query>;
const MEMBER = '00000000-0000-4000-8000-0000000000a1';
const MY_PRACTICE = '10000000-0000-4000-8000-0000000000a1';
const OTHER_PRACTICE = '10000000-0000-4000-8000-0000000000b2';
const req = (qs: string) => ({ nextUrl: new URL(`http://localhost/api/stellium/clients/list?${qs}`), headers: new Headers() }) as never;
const post = (body: unknown) => ({ json: async () => body, headers: new Headers() }) as never;

beforeEach(() => {
  jest.clearAllMocks();
  q.mockImplementation(async (sql: string, params?: unknown[]) =>
    (/FROM practitioners WHERE member_id/.test(sql) && params?.[0] === MEMBER
      ? { rows: [{ id: MY_PRACTICE }], rowCount: 1 }
      : { rows: [], rowCount: 0 }) as never);
});

it('listing or counting naming another practice reads only the session practice', async () => {
  resolve.mockResolvedValue(MEMBER);
  expect((await GET(req(`practitionerId=${OTHER_PRACTICE}`))).status).toBe(200);
  expect((getClients as jest.Mock).mock.calls[0][0]).toBe(MY_PRACTICE);
  await GET(req(`practitionerId=${OTHER_PRACTICE}&stats=true`));
  expect(getClientStats).toHaveBeenCalledWith(MY_PRACTICE);
  expect(getClients).not.toHaveBeenCalledWith(OTHER_PRACTICE, expect.anything());
});

it('creating a client naming another practice creates it in the session practice', async () => {
  resolve.mockResolvedValue(MEMBER);
  expect((await POST(post({ practitionerId: OTHER_PRACTICE, name: 'Fictional Person' }))).status).toBe(200);
  expect(createClient).toHaveBeenCalledWith(MY_PRACTICE, { name: 'Fictional Person' });
  expect(createClient).not.toHaveBeenCalledWith(OTHER_PRACTICE, expect.anything());
});

it('without a session, or without a practice, nothing is read or created', async () => {
  resolve.mockResolvedValue(null);
  expect((await GET(req(`practitionerId=${OTHER_PRACTICE}`))).status).toBe(401);
  expect((await POST(post({ practitionerId: OTHER_PRACTICE, name: 'Fictional Person' }))).status).toBe(401);
  resolve.mockResolvedValue('00000000-0000-4000-8000-0000000000c3');
  expect((await GET(req(`practitionerId=${OTHER_PRACTICE}`))).status).toBe(403);
  expect((await POST(post({ practitionerId: OTHER_PRACTICE, name: 'Fictional Person' }))).status).toBe(403);
  expect(getClients).not.toHaveBeenCalled();
  expect(createClient).not.toHaveBeenCalled();
});
