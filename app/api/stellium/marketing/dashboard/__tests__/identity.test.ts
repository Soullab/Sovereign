/**
 * The marketing dashboard and analytics read only the verified session's own member; a practitionerId in the
 * request is ignored. Fictional ids.
 * Owner id used: member id (marketing tables -> members.id).
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/db/postgres', () => ({ query: jest.fn() }));
jest.mock('@/lib/stellium/marketing', () => ({ getMarketingDashboard: jest.fn().mockResolvedValue({}), getMarketingAnalytics: jest.fn().mockResolvedValue([]) }));

import { GET } from '../route';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { getMarketingAnalytics, getMarketingDashboard } from '@/lib/stellium/marketing';

const resolve = getMemberIdFromRequest as jest.MockedFunction<typeof getMemberIdFromRequest>;
const ME = '00000000-0000-4000-8000-0000000000a1';
const OTHER = '00000000-0000-4000-8000-0000000000b2';
const req = (qs: string) => ({ url: `http://localhost/api/stellium/marketing/dashboard?${qs}`, headers: new Headers() }) as never;

beforeEach(() => jest.clearAllMocks());

it('naming another owner reads only the session member', async () => {
  resolve.mockResolvedValue(ME);
  expect((await GET(req(`practitionerId=${OTHER}`))).status).toBe(200);
  expect(getMarketingDashboard).toHaveBeenCalledWith(ME);
  expect((await GET(req(`practitionerId=${OTHER}&view=analytics`))).status).toBe(200);
  expect((getMarketingAnalytics as jest.Mock).mock.calls[0][0]).toBe(ME);
  expect(getMarketingDashboard).not.toHaveBeenCalledWith(OTHER);
});

it('without a verified session nothing is read', async () => {
  resolve.mockResolvedValue(null);
  expect((await GET(req(`practitionerId=${OTHER}`))).status).toBe(401);
  expect(getMarketingDashboard).not.toHaveBeenCalled();
  expect(getMarketingAnalytics).not.toHaveBeenCalled();
});
