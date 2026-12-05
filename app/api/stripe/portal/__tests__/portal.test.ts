/**
 * #1985 LA-02 · POST /api/stripe/portal opens the portal for the SESSION member's own
 * Stripe customer only. Real route module; resolver, Postgres and Stripe replaced.
 * Members are fictional.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { NextRequest } from 'next/server';

const MEMBER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CUSTOMER_A = 'cus_test_member_a';
const CUSTOMER_B = 'cus_test_member_b';

let sessionMember: string | null = null;
jest.mock('@/lib/auth/getMemberFromRequest', () => ({
  __esModule: true,
  getMemberIdFromRequest: async () => sessionMember,
}));

const rowsByMember: Record<string, { stripe_customer_id: string | null }> = {};
const mockQuery = jest.fn(async (_sql: string, params?: unknown[]) => {
  const row = rowsByMember[String(params?.[0])];
  return { rows: row ? [row] : [] };
});
jest.mock('@/lib/db/postgres', () => ({
  __esModule: true,
  default: { query: (sql: string, params?: unknown[]) => mockQuery(sql, params) },
  query: (sql: string, params?: unknown[]) => mockQuery(sql, params),
}));

let stripeConfigured = true;
const mockPortalCreate = jest.fn<(p: any) => Promise<{ url: string }>>();
jest.mock('@/lib/stripe/config', () => ({
  __esModule: true,
  isStripeConfigured: () => stripeConfigured,
  getStripe: () => ({ billingPortal: { sessions: { create: (p: any) => mockPortalCreate(p) } } }),
}));

import { POST } from '@/app/api/stripe/portal/route';

function req(body?: unknown): NextRequest {
  return new NextRequest('https://soullab.example/api/stripe/portal', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => {
  sessionMember = null;
  stripeConfigured = true;
  for (const k of Object.keys(rowsByMember)) delete rowsByMember[k];
  rowsByMember[MEMBER_A] = { stripe_customer_id: CUSTOMER_A };
  mockQuery.mockClear();
  mockPortalCreate.mockReset();
  mockPortalCreate.mockResolvedValue({ url: 'https://billing.stripe.invalid/session' });
});

describe('/api/stripe/portal', () => {
  it('refuses without a session and never reaches Stripe', async () => {
    const res = await POST(req());
    expect(res.status).toBe(401);
    expect(mockQuery).not.toHaveBeenCalled();
    expect(mockPortalCreate).not.toHaveBeenCalled();
  });

  it("opens the portal for the session member's own customer", async () => {
    sessionMember = MEMBER_A;
    const res = await POST(req());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ success: true, url: 'https://billing.stripe.invalid/session' });
    expect(mockQuery.mock.calls[0][1]).toEqual([MEMBER_A]);
    expect(mockPortalCreate.mock.calls[0][0].customer).toBe(CUSTOMER_A);
  });

  it('ignores any customer or member named in the body', async () => {
    sessionMember = MEMBER_A;
    await POST(req({ customer: CUSTOMER_B, memberId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }));
    expect(mockQuery.mock.calls[0][1]).toEqual([MEMBER_A]);
    expect(mockPortalCreate.mock.calls[0][0].customer).toBe(CUSTOMER_A);
  });

  it('returns to the server origin, not a caller-supplied Origin', async () => {
    sessionMember = MEMBER_A;
    await POST(req());
    expect(mockPortalCreate.mock.calls[0][0].return_url).toBe('https://soullab.example/maia/membership');
  });

  it('a member with no Stripe customer gets 404 no_subscription', async () => {
    sessionMember = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const res = await POST(req());
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: 'no_subscription' });
    expect(mockPortalCreate).not.toHaveBeenCalled();
  });

  it('portal not enabled in Stripe → 503 portal_unavailable', async () => {
    sessionMember = MEMBER_A;
    mockPortalCreate.mockRejectedValue(new Error('No configuration provided'));
    const res = await POST(req());
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ error: 'portal_unavailable' });
  });

  it('Stripe not configured → 503 before any Stripe call', async () => {
    sessionMember = MEMBER_A;
    stripeConfigured = false;
    const res = await POST(req());
    expect(res.status).toBe(503);
    expect(mockPortalCreate).not.toHaveBeenCalled();
  });

  it('responses are not cacheable', async () => {
    sessionMember = MEMBER_A;
    const res = await POST(req());
    expect(res.headers.get('cache-control')).toContain('no-store');
  });
});
