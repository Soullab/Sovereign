/**
 * A chart is calculated only for a client of the verified session's own practice; a practitionerId in the request
 * is ignored. Fictional ids.
 * Owner id used: practice id (practitioner_clients.practitioner_id -> practitioners.id).
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/db/postgres', () => ({ query: jest.fn() }));
jest.mock('@/lib/stellium/clients', () => ({ getClient: jest.fn() }));
jest.mock('@/lib/astrology/ephemerisCalculator', () => ({ calculateBirthChart: jest.fn().mockResolvedValue({ planets: [] }) }));
jest.mock('@/lib/astrology/transitCalculator', () => ({ calculateCurrentTransits: jest.fn(), findTransitAspects: jest.fn() }));

import { GET } from '../route';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { query } from '@/lib/db/postgres';
import { getClient } from '@/lib/stellium/clients';
import { calculateBirthChart } from '@/lib/astrology/ephemerisCalculator';

const resolve = getMemberIdFromRequest as jest.MockedFunction<typeof getMemberIdFromRequest>;
const q = query as jest.MockedFunction<typeof query>;
const gc = getClient as jest.MockedFunction<typeof getClient>;
const MEMBER = '00000000-0000-4000-8000-0000000000a1';
const MY_PRACTICE = '10000000-0000-4000-8000-0000000000a1';
const OTHER_PRACTICE = '10000000-0000-4000-8000-0000000000b2';
const MY_CLIENT = '20000000-0000-4000-8000-000000000001';
const OTHERS_CLIENT = '20000000-0000-4000-8000-000000000002';
const req = (qs: string) => ({ nextUrl: new URL(`http://localhost/api/stellium/chart/x?${qs}`), headers: new Headers() }) as never;
const ctx = (clientId: string) => ({ params: Promise.resolve({ clientId }) });

beforeEach(() => {
  jest.clearAllMocks();
  q.mockImplementation(async (sql: string, params?: unknown[]) =>
    (/FROM practitioners WHERE member_id/.test(sql) && params?.[0] === MEMBER
      ? { rows: [{ id: MY_PRACTICE }], rowCount: 1 }
      : { rows: [], rowCount: 0 }) as never);
  // getClient answers only for the practice that owns the client, as the library does.
  gc.mockImplementation((async (practice: string, id: string) =>
    practice === MY_PRACTICE && id === MY_CLIENT ? { id, birth_date: '2000-01-01' } : null) as never);
});

it('naming another practice reads only within the session practice', async () => {
  resolve.mockResolvedValue(MEMBER);
  const res = await GET(req(`practitionerId=${OTHER_PRACTICE}`), ctx(MY_CLIENT));
  expect(res.status).toBe(200);
  expect(gc).toHaveBeenCalledWith(MY_PRACTICE, MY_CLIENT);
  expect(gc).not.toHaveBeenCalledWith(OTHER_PRACTICE, expect.anything());
});

it("someone else's client by id is not found and no chart is calculated", async () => {
  resolve.mockResolvedValue(MEMBER);
  expect((await GET(req(`practitionerId=${OTHER_PRACTICE}`), ctx(OTHERS_CLIENT))).status).toBe(404);
  expect(calculateBirthChart).not.toHaveBeenCalled();
});

it('without a session it is refused; without a practice it is refused', async () => {
  resolve.mockResolvedValue(null);
  expect((await GET(req(`practitionerId=${OTHER_PRACTICE}`), ctx(MY_CLIENT))).status).toBe(401);
  resolve.mockResolvedValue('00000000-0000-4000-8000-0000000000c3');
  expect((await GET(req(`practitionerId=${OTHER_PRACTICE}`), ctx(MY_CLIENT))).status).toBe(403);
  expect(gc).not.toHaveBeenCalled();
});

it('the owner needs no practitionerId in the request', async () => {
  resolve.mockResolvedValue(MEMBER);
  expect((await GET(req(''), ctx(MY_CLIENT))).status).toBe(200);
});
