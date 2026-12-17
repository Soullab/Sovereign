/**
 * Listing and creating (email templates) acts only for the verified session's own member; a practitionerId in the request
 * is ignored. Fictional ids.
 * Owner id used: member id (marketing tables -> members.id).
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/db/postgres', () => ({ query: jest.fn() }));
jest.mock('@/lib/stellium/marketing', () => ({
  getEmailTemplates: jest.fn().mockResolvedValue({}), createEmailTemplate: jest.fn().mockResolvedValue({ id: 'x' }),
}));

import { GET, POST } from '../route';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { createEmailTemplate, getEmailTemplates } from '@/lib/stellium/marketing';

const resolve = getMemberIdFromRequest as jest.MockedFunction<typeof getMemberIdFromRequest>;
const ME = '00000000-0000-4000-8000-0000000000a1';
const OTHER = '00000000-0000-4000-8000-0000000000b2';
const req = (qs: string) => ({ url: `http://localhost/api/stellium/marketing/templates?${qs}`, headers: new Headers() }) as never;
const post = (b: unknown) => ({ json: async () => b, headers: new Headers() }) as never;
const data = { name: 'Fictional', subject: 'S', body_html: '<p>x</p>' };

beforeEach(() => jest.clearAllMocks());

it('listing naming another owner reads only the session member', async () => {
  resolve.mockResolvedValue(ME);
  expect((await GET(req(`practitionerId=${OTHER}`))).status).toBe(200);
  expect((getEmailTemplates as jest.Mock).mock.calls[0][0]).toBe(ME);
  expect(getEmailTemplates).not.toHaveBeenCalledWith(OTHER, expect.anything());
});

it('creating naming another owner creates for the session member', async () => {
  resolve.mockResolvedValue(ME);
  expect((await POST(post({ practitionerId: OTHER, ...data }))).status).toBe(201);
  expect((createEmailTemplate as jest.Mock).mock.calls[0][0]).toBe(ME);
});

it('without a verified session nothing is read or created', async () => {
  resolve.mockResolvedValue(null);
  expect((await GET(req(`practitionerId=${OTHER}`))).status).toBe(401);
  expect((await POST(post({ practitionerId: OTHER, ...data }))).status).toBe(401);
  expect(getEmailTemplates).not.toHaveBeenCalled();
  expect(createEmailTemplate).not.toHaveBeenCalled();
});
