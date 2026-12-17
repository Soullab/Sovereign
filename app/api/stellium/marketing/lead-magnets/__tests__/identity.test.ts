/**
 * Listing and creating lead magnets acts only for the verified session's own member; a practitionerId in the
 * request is ignored, and a follow-up campaign must be the member's own. The public landing-page submission is
 * unchanged: its owner comes from the lead magnet row, never from the request. Fictional ids.
 * Owner id used: member id (lead_magnets / marketing_campaigns -> members.id).
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/db/postgres', () => ({ query: jest.fn(), queryOne: jest.fn() }));
jest.mock('@/lib/stellium/marketing', () => ({
  getLeadMagnets: jest.fn().mockResolvedValue([]), createLeadMagnet: jest.fn().mockResolvedValue({ id: 'l' }),
  recordLeadMagnetSubmission: jest.fn().mockResolvedValue('sub-1'),
}));

import { GET, POST } from '../route';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { query, queryOne } from '@/lib/db/postgres';
import { createLeadMagnet, getLeadMagnets } from '@/lib/stellium/marketing';

const resolve = getMemberIdFromRequest as jest.MockedFunction<typeof getMemberIdFromRequest>;
const q = query as jest.MockedFunction<typeof query>;
const qo = queryOne as jest.MockedFunction<typeof queryOne>;
const ME = '00000000-0000-4000-8000-0000000000a1';
const OTHER = '00000000-0000-4000-8000-0000000000b2';
const MY_CAMPAIGN = '50000000-0000-4000-8000-000000000001';
const OTHERS_CAMPAIGN = '50000000-0000-4000-8000-000000000002';
const req = (qs: string) => ({ url: `http://localhost/api/stellium/marketing/lead-magnets?${qs}`, headers: new Headers() }) as never;
const post = (b: unknown) => ({ json: async () => b, headers: new Headers() }) as never;

beforeEach(() => {
  jest.clearAllMocks();
  q.mockImplementation((async (sql: string, p: unknown[] = []) => {
    const mine = /FROM marketing_campaigns WHERE id = \$1 AND practitioner_id = \$2/.test(sql) && p[0] === MY_CAMPAIGN && p[1] === ME;
    return { rows: mine ? [{}] : [], rowCount: mine ? 1 : 0 };
  }) as never);
});

it('listing naming another owner reads only the session member', async () => {
  resolve.mockResolvedValue(ME);
  expect((await GET(req(`practitionerId=${OTHER}`))).status).toBe(200);
  expect((getLeadMagnets as jest.Mock).mock.calls[0][0]).toBe(ME);
});

it('creating naming another owner creates for the session member', async () => {
  resolve.mockResolvedValue(ME);
  expect((await POST(post({ practitionerId: OTHER, name: 'Fictional', follow_up_campaign_id: MY_CAMPAIGN }))).status).toBe(201);
  expect((createLeadMagnet as jest.Mock).mock.calls[0][0]).toBe(ME);
});

it("a lead magnet never follows up with someone else's campaign", async () => {
  resolve.mockResolvedValue(ME);
  expect((await POST(post({ name: 'Fictional', follow_up_campaign_id: OTHERS_CAMPAIGN }))).status).toBe(404);
  expect(createLeadMagnet).not.toHaveBeenCalled();
});

it('without a verified session nothing is listed or created', async () => {
  resolve.mockResolvedValue(null);
  expect((await GET(req(`practitionerId=${OTHER}`))).status).toBe(401);
  expect((await POST(post({ practitionerId: OTHER, name: 'Fictional' }))).status).toBe(401);
  expect(getLeadMagnets).not.toHaveBeenCalled();
  expect(createLeadMagnet).not.toHaveBeenCalled();
});

it('the public landing-page submission works without a session and takes its owner from the lead magnet', async () => {
  resolve.mockResolvedValue(null);
  qo.mockImplementation((async (sql: string) =>
    /FROM lead_magnets WHERE id/.test(sql) ? { id: 'lm', practitioner_id: ME, auto_tag: [], follow_up_campaign_id: null }
      : /FROM marketing_contacts/.test(sql) ? null : { id: 'ct' }) as never);
  const res = await POST(post({ action: 'submit', practitionerId: OTHER, leadMagnetId: 'lm', email: 'visitor@example.test' }));
  expect(res.status).toBe(200);
  const insert = qo.mock.calls.find(([sql]) => /INSERT INTO marketing_contacts/.test(sql as string));
  expect((insert?.[1] as unknown[])[0]).toBe(ME);
});
