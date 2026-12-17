/**
 * Listing and creating campaigns acts only for the verified session's own member; a practitionerId in the request
 * is ignored, and a campaign is created only with the member's own template. Fictional ids.
 * Owner id used: member id (marketing_campaigns / email_templates -> members.id).
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/db/postgres', () => ({ query: jest.fn() }));
jest.mock('@/lib/stellium/marketing', () => ({ getCampaigns: jest.fn().mockResolvedValue({ campaigns: [], total: 0 }), createCampaign: jest.fn().mockResolvedValue({ id: 'c' }) }));

import { GET, POST } from '../route';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { query } from '@/lib/db/postgres';
import { createCampaign, getCampaigns } from '@/lib/stellium/marketing';

const resolve = getMemberIdFromRequest as jest.MockedFunction<typeof getMemberIdFromRequest>;
const q = query as jest.MockedFunction<typeof query>;
const ME = '00000000-0000-4000-8000-0000000000a1';
const OTHER = '00000000-0000-4000-8000-0000000000b2';
const MY_TEMPLATE = '60000000-0000-4000-8000-000000000001';
const OTHERS_TEMPLATE = '60000000-0000-4000-8000-000000000002';
const req = (qs: string) => ({ url: `http://localhost/api/stellium/marketing/campaigns/list?${qs}`, headers: new Headers() }) as never;
const post = (b: unknown) => ({ json: async () => b, headers: new Headers() }) as never;

beforeEach(() => {
  jest.clearAllMocks();
  q.mockImplementation((async (sql: string, p: unknown[] = []) => {
    const mine = /FROM email_templates WHERE id = \$1 AND practitioner_id = \$2/.test(sql) && p[0] === MY_TEMPLATE && p[1] === ME;
    return { rows: mine ? [{}] : [], rowCount: mine ? 1 : 0 };
  }) as never);
});

it('listing naming another owner reads only the session member', async () => {
  resolve.mockResolvedValue(ME);
  expect((await GET(req(`practitionerId=${OTHER}`))).status).toBe(200);
  expect((getCampaigns as jest.Mock).mock.calls[0][0]).toBe(ME);
});

it('creating naming another owner creates for the session member, with their own template', async () => {
  resolve.mockResolvedValue(ME);
  expect((await POST(post({ practitionerId: OTHER, name: 'Fictional', type: 'broadcast', template_id: MY_TEMPLATE }))).status).toBe(201);
  expect((createCampaign as jest.Mock).mock.calls[0][0]).toBe(ME);
});

it("a campaign is never created with someone else's template", async () => {
  resolve.mockResolvedValue(ME);
  expect((await POST(post({ name: 'Fictional', type: 'broadcast', template_id: OTHERS_TEMPLATE }))).status).toBe(404);
  expect(createCampaign).not.toHaveBeenCalled();
});

it('without a verified session nothing is read or created', async () => {
  resolve.mockResolvedValue(null);
  expect((await GET(req(`practitionerId=${OTHER}`))).status).toBe(401);
  expect((await POST(post({ practitionerId: OTHER, name: 'Fictional', type: 'broadcast' }))).status).toBe(401);
  expect(getCampaigns).not.toHaveBeenCalled();
  expect(createCampaign).not.toHaveBeenCalled();
});
