/**
 * Deleting a contact is limited to the verified session's own contacts. Fictional ids.
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/db/postgres', () => ({ query: jest.fn() }));
jest.mock('@/lib/stellium/marketing', () => ({
  getContact: jest.fn().mockResolvedValue({ id: 'k' }), updateContact: jest.fn().mockResolvedValue({ id: 'k' }),
  addContactTags: jest.fn().mockResolvedValue({ id: 'k' }), removeContactTags: jest.fn().mockResolvedValue({ id: 'k' }),
  convertContactToClient: jest.fn().mockResolvedValue({ id: 'k' }),
}));

import { DELETE, GET, PUT } from '../route';
import { getContact, updateContact, addContactTags, convertContactToClient } from '@/lib/stellium/marketing';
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

const OTHERS_CONTACT = '30000000-0000-4000-8000-0000000000b2';
const MY_CLIENT = '20000000-0000-4000-8000-0000000000a1';
const OTHERS_CLIENT = '20000000-0000-4000-8000-0000000000b2';
const ctxFor = (id: string) => ({ params: Promise.resolve({ id }) });
const putReq = (body: unknown) => ({ json: async () => body, headers: new Headers() }) as never;

function ownership() {
  q.mockImplementation(async (sql: string, params?: unknown[]) => {
    if (/FROM marketing_contacts WHERE id = \$1 AND practitioner_id = \$2/.test(sql)) {
      return (params?.[0] === CONTACT && params?.[1] === ME ? { rows: [{}], rowCount: 1 } : { rows: [], rowCount: 0 }) as never;
    }
    if (/FROM practitioner_clients/.test(sql)) {
      return (params?.[0] === MY_CLIENT && params?.[1] === ME ? { rows: [{}], rowCount: 1 } : { rows: [], rowCount: 0 }) as never;
    }
    return { rows: [], rowCount: 0 } as never;
  });
}

it("someone else's contact cannot be read or changed, by any action", async () => {
  resolve.mockResolvedValue(ME);
  ownership();
  expect((await GET(req(), ctxFor(OTHERS_CONTACT))).status).toBe(404);
  expect((await PUT(putReq({ first_name: 'Fictional' }), ctxFor(OTHERS_CONTACT))).status).toBe(404);
  expect((await PUT(putReq({ action: 'add_tags', tags: ['x'] }), ctxFor(OTHERS_CONTACT))).status).toBe(404);
  expect((await PUT(putReq({ action: 'convert', clientId: MY_CLIENT }), ctxFor(OTHERS_CONTACT))).status).toBe(404);
  expect(getContact).not.toHaveBeenCalled();
  expect(updateContact).not.toHaveBeenCalled();
  expect(addContactTags).not.toHaveBeenCalled();
  expect(convertContactToClient).not.toHaveBeenCalled();
});

it('the owner reads and changes their own contact', async () => {
  resolve.mockResolvedValue(ME);
  ownership();
  expect((await GET(req(), ctx)).status).toBe(200);
  expect((await PUT(putReq({ first_name: 'Fictional' }), ctx)).status).toBe(200);
  expect(updateContact).toHaveBeenCalledWith(CONTACT, { first_name: 'Fictional' });
});

it("a contact is converted only into the owner's own client", async () => {
  resolve.mockResolvedValue(ME);
  ownership();
  expect((await PUT(putReq({ action: 'convert', clientId: OTHERS_CLIENT }), ctx)).status).toBe(404);
  expect(convertContactToClient).not.toHaveBeenCalled();
  expect((await PUT(putReq({ action: 'convert', clientId: MY_CLIENT }), ctx)).status).toBe(200);
  expect(convertContactToClient).toHaveBeenCalledWith(CONTACT, MY_CLIENT, undefined);
});

it('without a verified session nothing is read or changed', async () => {
  resolve.mockResolvedValue(null);
  expect((await GET(req(), ctx)).status).toBe(401);
  expect((await PUT(putReq({ first_name: 'Fictional' }), ctx)).status).toBe(401);
  expect(getContact).not.toHaveBeenCalled();
  expect(updateContact).not.toHaveBeenCalled();
});
