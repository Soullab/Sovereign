/**
 * The dashboard reads only the verified session's own practice and member; a practitionerId in the request is
 * ignored. Fictional ids.
 * Owner ids used: practice id for clients, the Stripe lookup and pricing tiers (practitioners.id); member id for
 * sessions and the persona (-> members.id).
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/db/postgres', () => ({ query: jest.fn() }));
jest.mock('@/lib/stellium/clients', () => ({ getClientStats: jest.fn().mockResolvedValue({ total: 1 }), resolveClientDisplayName: jest.fn() }));
jest.mock('@/lib/stellium/sessions', () => ({
  getSessionStats: jest.fn().mockResolvedValue({ this_week: 0 }), getUpcomingSessions: jest.fn().mockResolvedValue([]),
  getSessionsNeedingFollowUp: jest.fn().mockResolvedValue([]),
}));
jest.mock('@/lib/stellium/personas', () => ({ getPersona: jest.fn().mockResolvedValue(null), generatePersonaPrompt: jest.fn() }));
jest.mock('@/lib/practitioner/tierPricing', () => ({ getTierPricing: jest.fn().mockResolvedValue([]) }));

import { GET } from '../route';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { query } from '@/lib/db/postgres';
import { getClientStats } from '@/lib/stellium/clients';
import { getSessionStats, getSessionsNeedingFollowUp, getUpcomingSessions } from '@/lib/stellium/sessions';
import { getPersona } from '@/lib/stellium/personas';
import { getTierPricing } from '@/lib/practitioner/tierPricing';

const resolve = getMemberIdFromRequest as jest.MockedFunction<typeof getMemberIdFromRequest>;
const q = query as jest.MockedFunction<typeof query>;
const MEMBER = '00000000-0000-4000-8000-0000000000a1';
const OTHER_MEMBER = '00000000-0000-4000-8000-0000000000b2';
const MY_PRACTICE = '10000000-0000-4000-8000-0000000000a1';
const OTHER_PRACTICE = '10000000-0000-4000-8000-0000000000b2';
const req = (qs: string) => ({ nextUrl: new URL(`http://localhost/api/stellium/dashboard?${qs}`), headers: new Headers() }) as never;

beforeEach(() => {
  jest.clearAllMocks();
  q.mockImplementation(async (sql: string, params?: unknown[]) =>
    (/FROM practitioners WHERE member_id/.test(sql) && params?.[0] === MEMBER
      ? { rows: [{ id: MY_PRACTICE }], rowCount: 1 }
      : { rows: [], rowCount: 0 }) as never);
});

it('naming another practice or member reads only the session practice and member', async () => {
  resolve.mockResolvedValue(MEMBER);
  const res = await GET(req(`practitionerId=${OTHER_PRACTICE}`));
  expect(res.status).toBe(200);
  expect(getClientStats).toHaveBeenCalledWith(MY_PRACTICE);
  expect(getTierPricing).toHaveBeenCalledWith(MY_PRACTICE);
  expect(getSessionStats).toHaveBeenCalledWith(MEMBER);
  expect(getUpcomingSessions).toHaveBeenCalledWith(MEMBER, 7);
  expect(getSessionsNeedingFollowUp).toHaveBeenCalledWith(MEMBER);
  expect(getPersona).toHaveBeenCalledWith(MEMBER);
  // The Stripe lookup is for the session practice only.
  const stripeCalls = q.mock.calls.filter(([sql]) => /stripe_account_id/.test(sql as string));
  expect(stripeCalls.length).toBe(1);
  expect(stripeCalls[0][1]).toEqual([MY_PRACTICE]);
  for (const fn of [getClientStats, getTierPricing, getSessionStats, getPersona]) {
    expect(fn).not.toHaveBeenCalledWith(OTHER_PRACTICE, expect.anything());
    expect(fn).not.toHaveBeenCalledWith(OTHER_MEMBER);
  }
});

it('without a session, or without a practice, nothing is read', async () => {
  resolve.mockResolvedValue(null);
  expect((await GET(req(`practitionerId=${OTHER_PRACTICE}`))).status).toBe(401);
  resolve.mockResolvedValue('00000000-0000-4000-8000-0000000000c3');
  expect((await GET(req(`practitionerId=${OTHER_PRACTICE}`))).status).toBe(403);
  expect(getClientStats).not.toHaveBeenCalled();
  expect(getSessionStats).not.toHaveBeenCalled();
});
