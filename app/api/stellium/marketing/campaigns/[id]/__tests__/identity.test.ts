/**
 * A campaign is read, changed or deleted only by its own member (the verified session's); someone else's campaign
 * by id answers as not found with no read or write. Fictional ids.
 * Owner id used: member id (marketing_campaigns.practitioner_id -> members.id).
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/db/postgres', () => ({ query: jest.fn(), queryOne: jest.fn() }));
jest.mock('@/lib/stellium/marketing', () => ({ updateCampaignStatus: jest.fn().mockResolvedValue({ id: 'c' }) }));

import { DELETE, GET, PUT } from '../route';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { query, queryOne } from '@/lib/db/postgres';
import { updateCampaignStatus } from '@/lib/stellium/marketing';

const resolve = getMemberIdFromRequest as jest.MockedFunction<typeof getMemberIdFromRequest>;
const q = query as jest.MockedFunction<typeof query>;
const qo = queryOne as jest.MockedFunction<typeof queryOne>;
const ME = '00000000-0000-4000-8000-0000000000a1';
const MY_CAMPAIGN = '50000000-0000-4000-8000-000000000001';
const OTHERS_CAMPAIGN = '50000000-0000-4000-8000-000000000002';
const MY_TEMPLATE = '60000000-0000-4000-8000-000000000001';
const OTHERS_TEMPLATE = '60000000-0000-4000-8000-000000000002';
const req = () => ({ url: 'http://localhost/api/stellium/marketing/campaigns/x', headers: new Headers() }) as never;
const putReq = (b: unknown) => ({ json: async () => b, url: 'http://localhost/x', headers: new Headers() }) as never;
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const writes = () => [...q.mock.calls, ...qo.mock.calls].filter(([sql]) => /^\s*(UPDATE|DELETE)/i.test(sql as string));

beforeEach(() => {
  jest.clearAllMocks();
  const owned = (sql: string, p: unknown[]) => {
    if (/FROM marketing_campaigns WHERE id = \$1 AND practitioner_id = \$2/.test(sql)) return p[0] === MY_CAMPAIGN && p[1] === ME;
    if (/FROM email_templates WHERE id = \$1 AND practitioner_id = \$2/.test(sql)) return p[0] === MY_TEMPLATE && p[1] === ME;
    return false;
  };
  q.mockImplementation((async (sql: string, p: unknown[] = []) => ({ rows: owned(sql, p) ? [{}] : [], rowCount: owned(sql, p) ? 1 : 0 })) as never);
  qo.mockImplementation((async (sql: string, p: unknown[] = []) => (/WHERE id = \$1/.test(sql) && p[0] === MY_CAMPAIGN && (p[1] === ME || p.length === 1) ? { id: MY_CAMPAIGN } : null)) as never);
});

it('the owner reads, updates and deletes their own campaign', async () => {
  resolve.mockResolvedValue(ME);
  expect((await GET(req(), ctx(MY_CAMPAIGN))).status).toBe(200);
  expect((await PUT(putReq({ name: 'Fictional' }), ctx(MY_CAMPAIGN))).status).toBe(200);
  expect((await PUT(putReq({ action: 'update_status', status: 'paused' }), ctx(MY_CAMPAIGN))).status).toBe(200);
  expect(updateCampaignStatus).toHaveBeenCalledWith(MY_CAMPAIGN, 'paused');
  expect((await DELETE(req(), ctx(MY_CAMPAIGN))).status).toBe(200);
});

it("someone else's campaign by id is not found, with no read or write", async () => {
  resolve.mockResolvedValue(ME);
  expect((await GET(req(), ctx(OTHERS_CAMPAIGN))).status).toBe(404);
  expect((await PUT(putReq({ name: 'x' }), ctx(OTHERS_CAMPAIGN))).status).toBe(404);
  expect((await PUT(putReq({ action: 'update_status', status: 'active' }), ctx(OTHERS_CAMPAIGN))).status).toBe(404);
  expect((await DELETE(req(), ctx(OTHERS_CAMPAIGN))).status).toBe(404);
  expect(updateCampaignStatus).not.toHaveBeenCalled();
  expect(writes()).toHaveLength(0);
  expect(qo).not.toHaveBeenCalled();
});

it("a campaign is never moved to someone else's template", async () => {
  resolve.mockResolvedValue(ME);
  expect((await PUT(putReq({ template_id: OTHERS_TEMPLATE }), ctx(MY_CAMPAIGN))).status).toBe(404);
  expect(writes()).toHaveLength(0);
  expect((await PUT(putReq({ template_id: MY_TEMPLATE }), ctx(MY_CAMPAIGN))).status).toBe(200);
});

it('without a verified session nothing is read or changed', async () => {
  resolve.mockResolvedValue(null);
  expect((await GET(req(), ctx(MY_CAMPAIGN))).status).toBe(401);
  expect((await PUT(putReq({ name: 'x' }), ctx(MY_CAMPAIGN))).status).toBe(401);
  expect((await DELETE(req(), ctx(MY_CAMPAIGN))).status).toBe(401);
  expect(q).not.toHaveBeenCalled();
  expect(qo).not.toHaveBeenCalled();
});
