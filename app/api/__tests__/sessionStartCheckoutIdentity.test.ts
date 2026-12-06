/**
 * S1-W1 · /api/maia/session/start, /api/stripe/membership/checkout, /api/stripe/checkout
 * act as the VERIFIED SESSION member, never a caller-supplied body id.
 *
 * Handler-level: the real route modules run; the session resolver, Postgres and Stripe
 * are replaced. Members are fictional.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { NextRequest } from 'next/server';

const MEMBER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const MEMBER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

let sessionMember: string | null = null;
jest.mock('@/lib/auth/getMemberFromRequest', () => ({
  __esModule: true,
  getMemberIdFromRequest: async () => sessionMember,
}));

const mockQuery = jest.fn<(sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>>();
jest.mock('@/lib/db/postgres', () => ({
  __esModule: true,
  default: { query: (sql: string, params?: unknown[]) => mockQuery(sql, params) },
  query: (sql: string, params?: unknown[]) => mockQuery(sql, params),
}));

const mockCreate = jest.fn<(params: any) => Promise<{ id: string; url: string }>>();
jest.mock('@/lib/stripe/config', () => ({
  __esModule: true,
  isStripeConfigured: () => true,
  getStripe: () => ({ checkout: { sessions: { create: (p: any) => mockCreate(p) } } }),
}));

import { POST as sessionStart } from '@/app/api/maia/session/start/route';
import { POST as membershipCheckout } from '@/app/api/stripe/membership/checkout/route';
import { POST as patronCheckout } from '@/app/api/stripe/checkout/route';

function req(url: string, body: unknown): NextRequest {
  return new NextRequest(`http://localhost${url}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  sessionMember = null;
  mockQuery.mockReset();
  mockCreate.mockReset();
  mockQuery.mockResolvedValue({ rows: [{ id: 's1', started_at: 'now', status: 'active' }] });
  mockCreate.mockResolvedValue({ id: 'cs_test_1', url: 'https://checkout.invalid/cs_test_1' });
});

describe('/api/maia/session/start', () => {
  it('A naming B is refused and nothing is written', async () => {
    sessionMember = MEMBER_A;
    const res = await sessionStart(req('/api/maia/session/start', { sessionId: 's1', memberId: MEMBER_B }));
    expect(res.status).toBe(403);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('no session naming B is refused', async () => {
    const res = await sessionStart(req('/api/maia/session/start', { sessionId: 's1', memberId: MEMBER_B }));
    expect(res.status).toBe(403);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("A's own request writes A", async () => {
    sessionMember = MEMBER_A;
    const res = await sessionStart(req('/api/maia/session/start', { sessionId: 's1', memberId: MEMBER_A }));
    expect(res.status).toBe(200);
    expect(mockQuery.mock.calls[0][1]?.[1]).toBe(MEMBER_A);
  });

  it('A with no body id still writes A (session decides)', async () => {
    sessionMember = MEMBER_A;
    const res = await sessionStart(req('/api/maia/session/start', { sessionId: 's1' }));
    expect(res.status).toBe(200);
    expect(mockQuery.mock.calls[0][1]?.[1]).toBe(MEMBER_A);
  });

  it('a guest registers a guest session', async () => {
    const res = await sessionStart(req('/api/maia/session/start', { sessionId: 's1' }));
    expect(res.status).toBe(200);
    expect(mockQuery.mock.calls[0][1]?.[1]).toBeNull();
  });

  it("a session id owned by another member is refused (no row updated)", async () => {
    sessionMember = MEMBER_A;
    mockQuery.mockResolvedValue({ rows: [] });
    const res = await sessionStart(req('/api/maia/session/start', { sessionId: 'b-session' }));
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: 'session_not_owned' });
  });
});

describe('/api/stripe/membership/checkout', () => {
  it('no session is refused before Stripe', async () => {
    const res = await membershipCheckout(req('/api/stripe/membership/checkout', { tier: 'personal', memberId: MEMBER_B }));
    expect(res.status).toBe(401);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('A naming B is refused before Stripe', async () => {
    sessionMember = MEMBER_A;
    const res = await membershipCheckout(req('/api/stripe/membership/checkout', { tier: 'personal', memberId: MEMBER_B }));
    expect(res.status).toBe(403);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("A's own checkout binds the tier grant to A", async () => {
    sessionMember = MEMBER_A;
    const res = await membershipCheckout(req('/api/stripe/membership/checkout', { tier: 'personal', interval: 'month', memberId: MEMBER_A }));
    expect(res.status).toBe(200);
    const params = mockCreate.mock.calls[0][0];
    expect(params.metadata.memberId).toBe(MEMBER_A);
    expect(params.subscription_data.metadata.memberId).toBe(MEMBER_A);
    expect(params.metadata.type).toBe('membership');
  });
});

describe('/api/stripe/checkout (patrons)', () => {
  it('an anonymous gift still works and is attributed to anonymous', async () => {
    const res = await patronCheckout(req('/api/stripe/checkout', { tier: 'one-time-gift', amount: 50, interval: 'one_time' }));
    expect(res.status).toBe(200);
    expect(mockCreate.mock.calls[0][0].metadata.memberId).toBe('anonymous');
  });

  it('a signed-in contribution is attributed to the session member', async () => {
    sessionMember = MEMBER_A;
    const res = await patronCheckout(req('/api/stripe/checkout', { tier: 'seedkeeper', interval: 'month' }));
    expect(res.status).toBe(200);
    expect(mockCreate.mock.calls[0][0].metadata.memberId).toBe(MEMBER_A);
  });

  it('A naming B is refused before Stripe', async () => {
    sessionMember = MEMBER_A;
    const res = await patronCheckout(req('/api/stripe/checkout', { tier: 'seedkeeper', memberId: MEMBER_B }));
    expect(res.status).toBe(403);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('no session naming B is refused before Stripe', async () => {
    const res = await patronCheckout(req('/api/stripe/checkout', { tier: 'seedkeeper', memberId: MEMBER_B }));
    expect(res.status).toBe(403);
    expect(mockCreate).not.toHaveBeenCalled();
  });
});
