/**
 * Archiving or deleting a client acts only within the verified session's own practice; a practitionerId in the
 * request is ignored. Fictional ids.
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/db/postgres', () => ({ query: jest.fn() }));
jest.mock('@/lib/stellium/clients', () => ({
  getClient: jest.fn(), updateClient: jest.fn(), getClientTimeline: jest.fn(), updateClientBirthData: jest.fn(),
  archiveClient: jest.fn().mockResolvedValue(true), deleteClient: jest.fn().mockResolvedValue(true),
}));

import { DELETE } from '../route';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { query } from '@/lib/db/postgres';
import { archiveClient, deleteClient } from '@/lib/stellium/clients';

const resolve = getMemberIdFromRequest as jest.MockedFunction<typeof getMemberIdFromRequest>;
const q = query as jest.MockedFunction<typeof query>;
const MEMBER = '00000000-0000-4000-8000-0000000000a1';
const MY_PRACTICE = '10000000-0000-4000-8000-0000000000a1';
const OTHER_PRACTICE = '10000000-0000-4000-8000-0000000000b2';
const CLIENT = '20000000-0000-4000-8000-000000000001';
const req = (qs: string) => ({ nextUrl: new URL(`http://localhost/api/stellium/clients/${CLIENT}?${qs}`), headers: new Headers() }) as never;
const ctx = { params: Promise.resolve({ id: CLIENT }) };

beforeEach(() => {
  jest.clearAllMocks();
  q.mockImplementation(async (sql: string, params?: unknown[]) =>
    (/FROM practitioners WHERE member_id/.test(sql) && params?.[0] === MEMBER
      ? { rows: [{ id: MY_PRACTICE }], rowCount: 1 }
      : { rows: [], rowCount: 0 }) as never);
});

it('a permanent delete naming another practice acts only within the session practice', async () => {
  resolve.mockResolvedValue(MEMBER);
  const res = await DELETE(req(`practitionerId=${OTHER_PRACTICE}&permanent=true`), ctx);
  expect(res.status).toBe(200);
  expect(deleteClient).toHaveBeenCalledWith(MY_PRACTICE, CLIENT);
  expect(deleteClient).not.toHaveBeenCalledWith(OTHER_PRACTICE, expect.anything());
});

it('an archive naming another practice acts only within the session practice', async () => {
  resolve.mockResolvedValue(MEMBER);
  await DELETE(req(`practitionerId=${OTHER_PRACTICE}`), ctx);
  expect(archiveClient).toHaveBeenCalledWith(MY_PRACTICE, CLIENT);
});

it('without a verified session, or without a practice, nothing is archived or deleted', async () => {
  resolve.mockResolvedValue(null);
  expect((await DELETE(req(`practitionerId=${OTHER_PRACTICE}&permanent=true`), ctx)).status).toBe(401);
  resolve.mockResolvedValue('00000000-0000-4000-8000-0000000000c3');
  expect((await DELETE(req(`practitionerId=${OTHER_PRACTICE}&permanent=true`), ctx)).status).toBe(403);
  expect(deleteClient).not.toHaveBeenCalled();
  expect(archiveClient).not.toHaveBeenCalled();
});
