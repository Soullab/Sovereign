/**
 * Deleting a contact is limited to the verified session's own contacts. Fictional ids.
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/db/postgres', () => ({ query: jest.fn() }));
jest.mock('@/lib/stellium/marketing', () => ({
  getContact: jest.fn(), updateContact: jest.fn(), addContactTags: jest.fn(), removeContactTags: jest.fn(), convertContactToClient: jest.fn(),
}));

import { DELETE } from '../route';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { query } from '@/lib/db/postgres';

const resolve = getMemberIdFromRequest as jest.MockedFunction<typeof getMemberIdFromRequest>;
const q = query as jest.MockedFunction<typeof query>;
const ME = '00000000-0000-4000-8000-0000000000a1';
const CONTACT = '30000000-0000-4000-8000-000000000001';
const req = () => ({ headers: new Headers() }) as never;
const ctx = { params: Promise.resolve({ id: CONTACT }) };

beforeEach(() => jest.clearAllMocks());

it('every delete is scoped to the session member as the contact owner', async () => {
  resolve.mockResolvedValue(ME);
  q.mockResolvedValue({ rows: [{ id: CONTACT }], rowCount: 1 } as never);
  const res = await DELETE(req(), ctx);
  expect(res.status).toBe(200);
  expect(q).toHaveBeenCalledTimes(1);
  const [sql, params] = q.mock.calls[0]!;
  expect(sql).toMatch(/WHERE id = \$1 AND practitioner_id = \$2/);
  expect(params).toEqual([CONTACT, ME]);
});

it("someone else's contact is not found and not deleted", async () => {
  resolve.mockResolvedValue(ME);
  q.mockResolvedValue({ rows: [], rowCount: 0 } as never);
  expect((await DELETE(req(), ctx)).status).toBe(404);
});

it('without a verified session nothing is deleted', async () => {
  resolve.mockResolvedValue(null);
  expect((await DELETE(req(), ctx)).status).toBe(401);
  expect(q).not.toHaveBeenCalled();
});
