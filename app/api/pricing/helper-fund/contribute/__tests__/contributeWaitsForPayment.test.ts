/**
 * Helper Fund contributions are recorded only once paid (#1819).
 * Until payment is wired, POST records nothing.
 */

const createContribution = jest.fn();
const getMemberContribution = jest.fn();
let verifiedMember: string | null = null;

jest.mock('@/lib/pricing', () => ({ createContribution, getMemberContribution }));
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: async () => verifiedMember }));

import { POST, GET } from '@/app/api/pricing/helper-fund/contribute/route';

const post = (body: unknown) =>
  new Request('http://test.local/api/pricing/helper-fund/contribute', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  }) as never;

beforeEach(() => {
  verifiedMember = null;
  createContribution.mockReset();
  getMemberContribution.mockReset();
});

describe('POST /api/pricing/helper-fund/contribute', () => {
  it('signed out: 401, nothing recorded', async () => {
    const res = await POST(post({ amountCents: 1000 }));
    expect(res.status).toBe(401);
    expect(createContribution).not.toHaveBeenCalled();
  });

  it.each([
    [{ amountCents: 1000, isRecurring: false }],
    [{ amountCents: 100000, isRecurring: true }],
  ])('signed in: 503 and nothing recorded (%p)', async (body) => {
    verifiedMember = 'member-1';
    const res = await POST(post(body));
    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toMatchObject({ available: false });
    expect(createContribution).not.toHaveBeenCalled();
  });

  it('repeated requests record nothing', async () => {
    verifiedMember = 'member-1';
    for (let i = 0; i < 5; i += 1) await POST(post({ amountCents: 1000 }));
    expect(createContribution).not.toHaveBeenCalled();
  });
});

describe('GET /api/pricing/helper-fund/contribute', () => {
  it('still returns the signed-in member\'s own contribution status', async () => {
    verifiedMember = 'member-1';
    getMemberContribution.mockResolvedValue(null);
    const res = await GET(new Request('http://test.local/api/pricing/helper-fund/contribute') as never);
    expect(res.status).toBe(200);
    expect(getMemberContribution).toHaveBeenCalledWith('member-1');
  });
});
