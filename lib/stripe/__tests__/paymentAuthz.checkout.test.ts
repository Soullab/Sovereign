/**
 * #1819 / GHSA-4x75-4w7h-7966 — checkout creation: identity, price, ownership.
 *
 * The browser may say what it wants. It never says who is paying, what it
 * costs, or which client is subscribed. Fictional accounts only; Stripe mocked.
 */

import { emptyState, makeFakeDb, member, type FakeState } from './paymentAuthzFakeDb';

let state: FakeState;
let db: ReturnType<typeof makeFakeDb>;
let verifiedMember: string | null;
let portalSession: { portalSlug: string; clientId: string; practitionerId: string } | null;

const createSession = jest.fn();
const expireSession = jest.fn();

jest.mock('@/lib/db/postgres', () => ({
  query: (...a: unknown[]) => (db.query as unknown as (...x: unknown[]) => unknown)(...a),
  transaction: (...a: unknown[]) => (db.transaction as unknown as (...x: unknown[]) => unknown)(...a),
}));
jest.mock('@/lib/auth/getMemberFromRequest', () => ({
  getMemberIdFromRequest: async () => verifiedMember,
}));
jest.mock('@/lib/auth/clientSession', () => ({
  getClientSession: async () => portalSession,
}));
jest.mock('@/lib/auth/session', () => ({
  requireMemberId: async () => { if (!verifiedMember) throw new Error('unauth'); return verifiedMember; },
}));
jest.mock('@/lib/stripe/config', () => ({
  isStripeConfigured: () => true,
  getStripe: () => ({ checkout: { sessions: { create: createSession, expire: expireSession } } }),
}));
jest.mock('uuid', () => ({ v4: () => '00000000-0000-4000-8000-00000000c0de' }));
jest.mock('@/lib/practitioner/tierPricing', () => ({
  getTierPricingByTier: async () => ({ is_active: true, monthly_price_cents: 4000, annual_price_cents: 40000, name: 'Subscriber' }),
}));

import { POST as membershipPOST } from '@/app/api/stripe/membership/checkout/route';
import { POST as patronPOST } from '@/app/api/stripe/checkout/route';
import { POST as clientSubscribePOST, GET as clientSubscribeGET } from '@/app/api/practitioner/[slug]/client/subscribe/route';

const ALICE = '00000000-0000-4000-8000-00000000a11c';
const MALLORY = '00000000-0000-4000-8000-0000000ba11e';
const PRAC_MEMBER = '00000000-0000-4000-8000-0000000p4ac0'.replace('p4ac', '9ac0');
const PRAC = 'prac-1';
const CLIENT_A = 'client-a';
const CLIENT_B = 'client-b';

const post = (url: string, body: unknown) =>
  new Request(`http://test.local${url}`, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', origin: 'http://test.local' },
  }) as never;

const getReq = (url: string) => {
  const r = new Request(`http://test.local${url}`) as unknown as { nextUrl: URL };
  r.nextUrl = new URL(`http://test.local${url}`);
  return r as never;
};

const params = { params: Promise.resolve({ slug: 'healer' }) };

const originalCheckoutEnabled = process.env.CHECKOUT_ENABLED;
afterAll(() => {
  if (originalCheckoutEnabled === undefined) delete process.env.CHECKOUT_ENABLED;
  else process.env.CHECKOUT_ENABLED = originalCheckoutEnabled;
});

beforeEach(() => {
  process.env.CHECKOUT_ENABLED = '1';
  state = emptyState();
  state.members[ALICE] = member(ALICE);
  state.members[MALLORY] = member(MALLORY);
  state.practitioners.push({ id: PRAC, slug: 'healer', member_id: PRAC_MEMBER, stripe_connect_enabled: true });
  state.practitionerClients.push(
    { id: CLIENT_A, practitioner_id: PRAC, member_id: ALICE, relationship_status: 'active', email: 'a@example.test' },
    { id: CLIENT_B, practitioner_id: PRAC, member_id: MALLORY, relationship_status: 'active', email: 'b@example.test' },
  );
  db = makeFakeDb(state);
  verifiedMember = null;
  portalSession = null;
  createSession.mockReset().mockImplementation(async () => ({ id: `cs_test_${Math.random().toString(36).slice(2)}`, url: 'https://checkout.stripe.test/x' }));
  expireSession.mockReset().mockResolvedValue({});
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('membership checkout', () => {
  it('unauthenticated: 401, no Stripe call', async () => {
    const res = await membershipPOST(post('/api/stripe/membership/checkout', { tier: 'pro', memberId: ALICE }));
    expect(res.status).toBe(401);
    expect(createSession).not.toHaveBeenCalled();
  });

  it('session A naming member B: 403, no Stripe call', async () => {
    verifiedMember = MALLORY;
    const res = await membershipPOST(post('/api/stripe/membership/checkout', { tier: 'pro', memberId: ALICE }));
    expect(res.status).toBe(403);
    expect(createSession).not.toHaveBeenCalled();
  });

  it('binds the checkout intent to the SESSION member, with server price and server email', async () => {
    verifiedMember = ALICE;
    const res = await membershipPOST(post('/api/stripe/membership/checkout', {
      tier: 'personal', interval: 'year', memberEmail: 'attacker@example.test', successUrl: 'https://evil.test',
    }));
    expect(res.status).toBe(200);
    const params0 = createSession.mock.calls[0][0];
    expect(params0.line_items[0].price_data.unit_amount).toBe(12000);
    expect(params0.customer_email).toBe(`${ALICE}@example.test`);
    expect(params0.success_url).not.toContain('evil.test');
    const intents = Object.values(state.intents);
    expect(intents).toHaveLength(1);
    expect(intents[0]).toMatchObject({ kind: 'membership', member_id: ALICE, tier: 'personal', amount_cents: 12000 });
  });

  it('an existing active subscriber cannot open a second, orphaning subscription (409)', async () => {
    Object.assign(state.members[ALICE], { stripe_customer_id: 'cus_test_alice', stripe_subscription_id: 'sub_test_alice', subscription_active: true });
    verifiedMember = ALICE;
    const res = await membershipPOST(post('/api/stripe/membership/checkout', { tier: 'pro' }));
    expect(res.status).toBe(409);
    expect(createSession).not.toHaveBeenCalled();
  });

  it('if the intent cannot be recorded, the Stripe session is expired and the call fails', async () => {
    verifiedMember = ALICE;
    db = makeFakeDb(state, { failOn: /^INSERT INTO stripe_checkout_intents/ });
    const res = await membershipPOST(post('/api/stripe/membership/checkout', { tier: 'pro' }));
    expect(res.status).toBe(500);
    expect(expireSession).toHaveBeenCalledTimes(1);
  });
});

describe('patron checkout', () => {
  it('ignores a client-supplied amount: server price only', async () => {
    const res = await patronPOST(post('/api/stripe/checkout', { tier: 'seedkeeper', amount: 1 }));
    expect(res.status).toBe(200);
    expect(createSession.mock.calls[0][0].line_items[0].price_data.unit_amount).toBe(2500);
  });

  it('annual price is server-derived (10 x monthly)', async () => {
    await patronPOST(post('/api/stripe/checkout', { tier: 'storyweaver', interval: 'year', amount: 5 }));
    expect(createSession.mock.calls[0][0].line_items[0].price_data.unit_amount).toBe(75000);
  });

  it('variable one-time gift is closed (410)', async () => {
    const res = await patronPOST(post('/api/stripe/checkout', { tier: 'one-time-gift', amount: 1 }));
    expect(res.status).toBe(410);
    expect(createSession).not.toHaveBeenCalled();
  });

  it('sliding-scale legacy tier is closed (410)', async () => {
    const res = await patronPOST(post('/api/stripe/checkout', { tier: 'guardian', amount: 1 }));
    expect(res.status).toBe(410);
  });

  it('session A naming member B: 403', async () => {
    verifiedMember = MALLORY;
    const res = await patronPOST(post('/api/stripe/checkout', { tier: 'seedkeeper', memberId: ALICE }));
    expect(res.status).toBe(403);
    expect(createSession).not.toHaveBeenCalled();
  });
});

describe('practitioner client subscribe', () => {
  it('unauthenticated: 401', async () => {
    const res = await clientSubscribePOST(post('/x', { clientId: CLIENT_A, tier: 'subscriber', billingInterval: 'monthly' }), params);
    expect(res.status).toBe(401);
    expect(createSession).not.toHaveBeenCalled();
  });

  it('member linked to client B cannot subscribe client A', async () => {
    verifiedMember = MALLORY;
    const res = await clientSubscribePOST(post('/x', { clientId: CLIENT_A, tier: 'subscriber', billingInterval: 'monthly' }), params);
    expect(res.status).toBe(403);
    expect(createSession).not.toHaveBeenCalled();
  });

  it('unrelated member with no client relationship: 403', async () => {
    verifiedMember = '00000000-0000-4000-8000-00000000beef';
    const res = await clientSubscribePOST(post('/x', { tier: 'subscriber', billingInterval: 'monthly' }), params);
    expect(res.status).toBe(403);
  });

  it('relationship not active: 403', async () => {
    state.practitionerClients[0].relationship_status = 'pending';
    verifiedMember = ALICE;
    const res = await clientSubscribePOST(post('/x', { tier: 'subscriber', billingInterval: 'monthly' }), params);
    expect(res.status).toBe(403);
  });

  it('portal session for client B cannot name client A', async () => {
    portalSession = { portalSlug: 'healer', clientId: CLIENT_B, practitionerId: PRAC };
    const res = await clientSubscribePOST(post('/x', { clientId: CLIENT_A, tier: 'subscriber', billingInterval: 'monthly' }), params);
    expect(res.status).toBe(403);
  });

  it('linked member subscribes themself; intent bound to their client and server price', async () => {
    verifiedMember = ALICE;
    const res = await clientSubscribePOST(post('/x', { tier: 'subscriber', billingInterval: 'monthly', clientEmail: 'x@evil.test' }), params);
    expect(res.status).toBe(200);
    expect(createSession.mock.calls[0][0].customer_email).toBe('a@example.test');
    expect(Object.values(state.intents)[0]).toMatchObject({ kind: 'practitioner_client', client_id: CLIENT_A, practitioner_id: PRAC, amount_cents: 4000 });
  });

  it('owning practitioner may act for their own active client', async () => {
    verifiedMember = PRAC_MEMBER;
    const res = await clientSubscribePOST(post('/x', { clientId: CLIENT_B, tier: 'vip', billingInterval: 'annual' }), params);
    expect(res.status).toBe(200);
  });

  it('GET: member B cannot read client A subscription', async () => {
    verifiedMember = MALLORY;
    const res = await clientSubscribeGET(getReq('/x?clientId=client-a'), params);
    expect(res.status).toBe(403);
  });

  it('GET: unauthenticated is refused', async () => {
    const res = await clientSubscribeGET(getReq('/x?clientId=client-a'), params);
    expect(res.status).toBe(401);
  });
});

describe('return addresses come from configuration, never the request', () => {
  const foreignPost = (url: string, body: unknown) =>
    new Request(`http://test.local${url}`, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json', origin: 'https://elsewhere.test', host: 'elsewhere.test' },
    }) as never;

  const originalAppUrl = process.env.APP_URL;
  beforeEach(() => { delete process.env.APP_URL; });
  afterAll(() => {
    if (originalAppUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = originalAppUrl;
  });

  const urlsOf = () => {
    const p = createSession.mock.calls[0][0];
    return [p.success_url, p.cancel_url] as string[];
  };

  it('membership: APP_URL unset → fixed public origin, request headers ignored', async () => {
    verifiedMember = ALICE;
    expect((await membershipPOST(foreignPost('/api/stripe/membership/checkout', { tier: 'personal' }))).status).toBe(200);
    for (const u of urlsOf()) {
      expect(u.startsWith('https://soullab.life/')).toBe(true);
      expect(u).not.toContain('elsewhere.test');
    }
  });

  it('patron: APP_URL unset → fixed public origin, request headers ignored', async () => {
    expect((await patronPOST(foreignPost('/api/stripe/checkout', { tier: 'seedkeeper' }))).status).toBe(200);
    for (const u of urlsOf()) {
      expect(u.startsWith('https://soullab.life/')).toBe(true);
      expect(u).not.toContain('elsewhere.test');
    }
  });

  it('client subscribe: APP_URL unset → fixed public origin, request headers ignored', async () => {
    verifiedMember = ALICE;
    expect((await clientSubscribePOST(foreignPost('/x', { tier: 'subscriber', billingInterval: 'monthly' }), params)).status).toBe(200);
    for (const u of urlsOf()) {
      expect(u.startsWith('https://soullab.life/portal/healer/subscribe/')).toBe(true);
      expect(u).not.toContain('elsewhere.test');
    }
  });

  it('a configured APP_URL is used as the origin', async () => {
    process.env.APP_URL = 'https://staging.soullab.life/';
    verifiedMember = ALICE;
    await membershipPOST(foreignPost('/api/stripe/membership/checkout', { tier: 'personal' }));
    for (const u of urlsOf()) expect(u.startsWith('https://staging.soullab.life/maia/membership?')).toBe(true);
  });
});
