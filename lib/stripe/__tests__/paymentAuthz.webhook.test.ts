/**
 * #1819 / GHSA-4x75-4w7h-7966 — webhook ownership and integrity.
 *
 * Every case here must FAIL if its guard is removed from
 * app/api/stripe/webhook/route.ts or lib/stripe/paymentAuthority.ts.
 * Fictional members and Stripe ids only.
 */

import { emptyState, makeFakeDb, member, type FakeState } from './paymentAuthzFakeDb';

let state: FakeState;
let db: ReturnType<typeof makeFakeDb>;

jest.mock('@/lib/db/postgres', () => ({
  query: (...a: unknown[]) => (db.query as unknown as (...x: unknown[]) => unknown)(...a),
  transaction: (...a: unknown[]) => (db.transaction as unknown as (...x: unknown[]) => unknown)(...a),
}));

// Live subscription status as Stripe would report it (read-only retrieve).
const liveStatus: Record<string, string> = {};
let liveReadFails = false;
let liveCustomer = 'cus_test_alice';
let duringLiveRead: (() => void) | null = null;
const retrieve = jest.fn(async (id: string) => {
  duringLiveRead?.();
  if (liveReadFails) throw Object.assign(new Error('stripe unavailable'), { type: 'StripeConnectionError' });
  return { id, customer: liveCustomer, status: liveStatus[id], current_period_end: 2100000000, metadata: {} };
});

jest.mock('@/lib/stripe/config', () => ({
  isStripeConfigured: () => true,
  getStripe: () => ({
    subscriptions: { retrieve: (id: string) => retrieve(id) },
    webhooks: {
      constructEvent: (body: Buffer | string, signature: string) => {
        if (signature !== 'sig-valid') throw new Error('bad signature');
        return JSON.parse(body.toString());
      },
    },
  }),
}));

import { POST } from '@/app/api/stripe/webhook/route';

process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_fictional';

const ALICE = '00000000-0000-4000-8000-00000000a11c';
const MALLORY = '00000000-0000-4000-8000-0000000ba11e';

function webhook(event: object, signature = 'sig-valid') {
  return new Request('http://test.local/api/stripe/webhook', {
    method: 'POST',
    body: JSON.stringify(event),
    headers: { 'stripe-signature': signature, 'content-type': 'application/json' },
  }) as never;
}

function checkoutCompleted(id: string, sessionId: string, opts: Record<string, unknown> = {}) {
  return {
    id,
    type: 'checkout.session.completed',
    data: {
      object: {
        id: sessionId,
        mode: 'subscription',
        status: 'complete',
        payment_status: 'paid',
        customer: 'cus_test_alice',
        subscription: 'sub_test_alice',
        metadata: { type: 'membership', tier: 'pro', memberId: ALICE },
        ...opts,
      },
    },
  };
}

function aliceIntent(sessionId = 'cs_test_alice', tier = 'personal') {
  state.intents[sessionId] = {
    stripe_session_id: sessionId, kind: 'membership', member_id: ALICE, client_id: null,
    practitioner_id: null, tier, billing_interval: 'month', amount_cents: 1200, completed_at: null,
  };
}

beforeEach(() => {
  for (const k of Object.keys(liveStatus)) delete liveStatus[k];
  liveReadFails = false;
  liveCustomer = 'cus_test_alice';
  duringLiveRead = null;
  retrieve.mockClear();
  state = emptyState();
  state.members[ALICE] = member(ALICE);
  state.members[MALLORY] = member(MALLORY);
  db = makeFakeDb(state);
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

describe('signature', () => {
  it('rejects an event with an invalid signature and writes nothing', async () => {
    aliceIntent();
    const res = await POST(webhook(checkoutCompleted('evt_1', 'cs_test_alice'), 'sig-forged'));
    expect(res.status).toBe(400);
    expect(state.members[ALICE].tier).toBe('free');
    expect(Object.keys(state.events)).toHaveLength(0);
  });
});

describe('checkout.session.completed grants only through a server intent', () => {
  it('valid test-mode purchase: the intent member gets the INTENT tier', async () => {
    aliceIntent('cs_test_alice', 'personal');
    const res = await POST(webhook(checkoutCompleted('evt_ok', 'cs_test_alice')));
    expect(res.status).toBe(200);
    expect(state.members[ALICE]).toMatchObject({
      tier: 'personal', // metadata said 'pro'; the intent wins
      stripe_customer_id: 'cus_test_alice',
      stripe_subscription_id: 'sub_test_alice',
      subscription_active: true,
    });
    expect(state.intents.cs_test_alice.completed_at).not.toBeNull();
  });

  it('metadata naming another member cannot redirect the entitlement', async () => {
    aliceIntent();
    await POST(webhook(checkoutCompleted('evt_redirect', 'cs_test_alice', {
      metadata: { type: 'membership', tier: 'pro', memberId: MALLORY },
    })));
    expect(state.members[MALLORY].tier).toBe('free');
    expect(state.members[ALICE].tier).toBe('personal');
  });

  it('a PAID session with no server intent grants nothing and is left for Stripe to retry (500)', async () => {
    const res = await POST(webhook(checkoutCompleted('evt_nointent', 'cs_test_unknown', {
      metadata: { type: 'membership', tier: 'pro', memberId: MALLORY },
    })));
    expect(res.status).toBe(500);
    expect(state.members[MALLORY].tier).toBe('free');
    expect(state.events['platform:evt_nointent']).toBeUndefined(); // not marked processed
  });

  it('an UNPAID session with no server intent is refused and acknowledged', async () => {
    const res = await POST(webhook(checkoutCompleted('evt_nointent_unpaid', 'cs_test_unknown', {
      payment_status: 'unpaid',
      metadata: { type: 'membership', tier: 'pro', memberId: MALLORY },
    })));
    expect(res.status).toBe(200);
    expect(state.members[MALLORY].tier).toBe('free');
    expect(state.events['platform:evt_nointent_unpaid'].outcome).toBe('refused');
  });

  it('does not relink a member already bound to a different Stripe customer', async () => {
    state.members[ALICE].stripe_customer_id = 'cus_test_original';
    aliceIntent();
    await POST(webhook(checkoutCompleted('evt_relink', 'cs_test_alice')));
    expect(state.members[ALICE].stripe_customer_id).toBe('cus_test_original');
    expect(state.members[ALICE].tier).toBe('free');
  });

  it('does not attach one Stripe customer to a second member', async () => {
    state.members[MALLORY].stripe_customer_id = 'cus_test_alice';
    aliceIntent();
    await POST(webhook(checkoutCompleted('evt_shared', 'cs_test_alice')));
    expect(state.members[ALICE].tier).toBe('free');
  });

  it('refuses a completed but unpaid session', async () => {
    aliceIntent();
    await POST(webhook(checkoutCompleted('evt_unpaid', 'cs_test_alice', { payment_status: 'unpaid' })));
    expect(state.members[ALICE].tier).toBe('free');
  });

  it('refuses an incomplete session', async () => {
    aliceIntent();
    await POST(webhook(checkoutCompleted('evt_open', 'cs_test_alice', { status: 'open' })));
    expect(state.members[ALICE].tier).toBe('free');
  });
});

describe('later subscription events change only the stored owner', () => {
  beforeEach(() => {
    Object.assign(state.members[ALICE], {
      tier: 'pro', stripe_customer_id: 'cus_test_alice', stripe_subscription_id: 'sub_test_alice', subscription_active: true,
    });
  });

  it('existing member access is preserved: a genuine renewal update applies', async () => {
    const res = await POST(webhook({
      id: 'evt_upd', type: 'customer.subscription.updated',
      data: { object: { id: 'sub_test_alice', customer: 'cus_test_alice', status: 'active', current_period_end: 2000000000, metadata: {} } },
    }));
    expect(res.status).toBe(200);
    expect(state.members[ALICE].subscription_active).toBe(true);
  });

  it('a deletion carrying a foreign memberId in metadata cannot downgrade that member', async () => {
    await POST(webhook({
      id: 'evt_del_foreign', type: 'customer.subscription.deleted',
      data: { object: { id: 'sub_test_mallory', customer: 'cus_test_mallory', status: 'canceled', metadata: { type: 'membership', memberId: ALICE } } },
    }));
    expect(state.members[ALICE].tier).toBe('pro');
    expect(state.members[ALICE].subscription_active).toBe(true);
  });

  it('subscription matches but customer does not: no change', async () => {
    await POST(webhook({
      id: 'evt_mismatch', type: 'customer.subscription.deleted',
      data: { object: { id: 'sub_test_alice', customer: 'cus_test_other', status: 'canceled', metadata: {} } },
    }));
    expect(state.members[ALICE].tier).toBe('pro');
  });

  it('invoice failure keyed by subscription alone cannot deactivate the owner', async () => {
    await POST(webhook({
      id: 'evt_inv', type: 'invoice.payment_failed',
      data: { object: { id: 'in_test', subscription: 'sub_test_alice', customer: 'cus_test_other' } },
    }));
    expect(state.members[ALICE].subscription_active).toBe(true);
  });
});

describe('an ended subscription ends the paid tier', () => {
  beforeEach(() => {
    Object.assign(state.members[ALICE], {
      tier: 'pro', stripe_customer_id: 'cus_test_alice', stripe_subscription_id: 'sub_test_alice', subscription_active: true,
    });
  });

  // The live status defaults to the event's status; pass `live` to make them differ.
  const updated = (id: string, status: string, customer = 'cus_test_alice', live: string = status) => {
    liveStatus.sub_test_alice = live;
    return webhook({
      id, type: 'customer.subscription.updated',
      data: { object: { id: 'sub_test_alice', customer, status, current_period_end: 2000000000, metadata: {} } },
    });
  };

  it.each(['canceled', 'incomplete_expired'])('updated to %s: free tier, subscription unlinked (as deletion)', async (status) => {
    const res = await POST(updated(`evt_end_${status}`, status));
    expect(res.status).toBe(200);
    expect(state.members[ALICE]).toMatchObject({ tier: 'free', subscription_active: false, stripe_subscription_id: null });
  });

  it('updated to unpaid: free tier, link kept so later events still find the member', async () => {
    const res = await POST(updated('evt_unpaid', 'unpaid'));
    expect(res.status).toBe(200);
    expect(state.members[ALICE]).toMatchObject({ tier: 'free', subscription_active: false, stripe_subscription_id: 'sub_test_alice' });
  });

  it('updated to past_due: tier kept for the grace period, marked inactive', async () => {
    await POST(updated('evt_past_due', 'past_due'));
    expect(state.members[ALICE]).toMatchObject({ tier: 'pro', subscription_active: false, stripe_subscription_id: 'sub_test_alice' });
  });

  it('an ended status for a subscription the member does not own changes nothing', async () => {
    await POST(updated('evt_end_foreign', 'canceled', 'cus_test_other'));
    expect(state.members[ALICE]).toMatchObject({ tier: 'pro', subscription_active: true });
  });

  it('after a final end, a late "active" update for the old subscription grants nothing', async () => {
    await POST(updated('evt_end_then', 'canceled'));
    await POST(updated('evt_late_active', 'active'));
    expect(state.members[ALICE]).toMatchObject({ tier: 'free', subscription_active: false, stripe_subscription_id: null });
  });

  it('after unpaid, a deletion still finds the member and clears the link', async () => {
    await POST(updated('evt_unpaid_then', 'unpaid'));
    await POST(webhook({
      id: 'evt_del_after_unpaid', type: 'customer.subscription.deleted',
      data: { object: { id: 'sub_test_alice', customer: 'cus_test_alice', status: 'canceled', metadata: {} } },
    }));
    expect(state.members[ALICE]).toMatchObject({ tier: 'free', stripe_subscription_id: null });
  });

  it('after unpaid, a recovery restores the tier from our completed checkout record', async () => {
    state.intents.cs_test_alice_done = {
      stripe_session_id: 'cs_test_alice_done', kind: 'membership', member_id: ALICE, client_id: null,
      practitioner_id: null, tier: 'pro', billing_interval: 'month', amount_cents: 2400, completed_at: 'earlier',
    };
    await POST(updated('evt_unpaid_rec', 'unpaid'));
    expect(state.members[ALICE].tier).toBe('free');
    await POST(updated('evt_recovered', 'active'));
    expect(state.members[ALICE]).toMatchObject({ tier: 'pro', subscription_active: true, stripe_subscription_id: 'sub_test_alice' });
  });

  it('a recovery with no completed checkout record marks active but grants no tier', async () => {
    await POST(updated('evt_unpaid_norec', 'unpaid'));
    await POST(updated('evt_recovered_norec', 'active'));
    expect(state.members[ALICE]).toMatchObject({ tier: 'free', subscription_active: true });
  });

  it('a late unpaid event after the subscription recovered does not end the tier', async () => {
    const res = await POST(updated('evt_late_unpaid', 'unpaid', 'cus_test_alice', 'active'));
    expect(res.status).toBe(200);
    expect(state.members[ALICE]).toMatchObject({ tier: 'pro', subscription_active: true, stripe_subscription_id: 'sub_test_alice' });
  });

  it('a late active event after the subscription became unpaid does not restore the tier', async () => {
    state.intents.cs_test_alice_done = {
      stripe_session_id: 'cs_test_alice_done', kind: 'membership', member_id: ALICE, client_id: null,
      practitioner_id: null, tier: 'pro', billing_interval: 'month', amount_cents: 2400, completed_at: 'earlier',
    };
    await POST(updated('evt_unpaid_first', 'unpaid'));
    await POST(updated('evt_stale_active', 'active', 'cus_test_alice', 'unpaid'));
    expect(state.members[ALICE]).toMatchObject({ tier: 'free', subscription_active: false });
  });

  it('if the live status cannot be read, nothing changes and Stripe retries the event (500)', async () => {
    liveReadFails = true;
    const res = await POST(updated('evt_unreadable', 'unpaid'));
    expect(res.status).toBe(500);
    expect(state.members[ALICE]).toMatchObject({ tier: 'pro', subscription_active: true, stripe_subscription_id: 'sub_test_alice' });
    liveReadFails = false;
    const retry = await POST(updated('evt_unreadable', 'unpaid'));
    expect(retry.status).toBe(200);
    expect(state.members[ALICE].tier).toBe('free');
  });

  it('a live subscription for a different customer changes nothing', async () => {
    liveCustomer = 'cus_test_other';
    await POST(updated('evt_live_mismatch', 'canceled'));
    expect(state.members[ALICE]).toMatchObject({ tier: 'pro', stripe_subscription_id: 'sub_test_alice' });
  });

  it('a member relinked to a new subscription during the live read is not downgraded', async () => {
    duringLiveRead = () => { state.members[ALICE].stripe_subscription_id = 'sub_test_alice_new'; };
    await POST(updated('evt_relinked', 'canceled'));
    expect(state.members[ALICE]).toMatchObject({ tier: 'pro', stripe_subscription_id: 'sub_test_alice_new' });
  });

  it('the live status wins when the event says canceled but the subscription is active', async () => {
    await POST(updated('evt_says_cancel', 'canceled', 'cus_test_alice', 'active'));
    expect(state.members[ALICE]).toMatchObject({ tier: 'pro', subscription_active: true, stripe_subscription_id: 'sub_test_alice' });
    expect(retrieve).toHaveBeenCalledWith('sub_test_alice');
  });

  it('a renewal for a member already on a paid tier does not need the live status', async () => {
    await POST(updated('evt_renewal', 'active'));
    expect(retrieve).not.toHaveBeenCalled();
    expect(state.members[ALICE].tier).toBe('pro');
  });

  it('incomplete keeps the tier and is marked inactive (not an ended status)', async () => {
    await POST(updated('evt_incomplete', 'incomplete'));
    expect(state.members[ALICE]).toMatchObject({ tier: 'pro', subscription_active: false });
  });

  it('a duplicate ended event is applied once', async () => {
    await POST(updated('evt_end_dup', 'canceled'));
    Object.assign(state.members[ALICE], { tier: 'pro' }); // a later legitimate change
    const res = await POST(updated('evt_end_dup', 'canceled'));
    expect(res.status).toBe(200);
    expect(state.members[ALICE].tier).toBe('pro');
  });
});

describe('ledger: once-only and recoverable', () => {
  it('a duplicate delivery is processed once', async () => {
    aliceIntent();
    await POST(webhook(checkoutCompleted('evt_dup', 'cs_test_alice')));
    state.members[ALICE].tier = 'free'; // if re-applied, it would flip back to personal
    const res = await POST(webhook(checkoutCompleted('evt_dup', 'cs_test_alice')));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ duplicate: true });
    expect(state.members[ALICE].tier).toBe('free');
  });

  it('a database failure mid-processing returns 500, leaves no half-write, and a retry succeeds', async () => {
    aliceIntent();
    db = makeFakeDb(state, { failOn: /^UPDATE stripe_checkout_intents SET completed_at/ });
    const failed = await POST(webhook(checkoutCompleted('evt_retry', 'cs_test_alice')));
    expect(failed.status).toBe(500);
    expect(state.members[ALICE].tier).toBe('free');
    expect(state.events['platform:evt_retry']).toBeUndefined();

    db = makeFakeDb(state);
    const retried = await POST(webhook(checkoutCompleted('evt_retry', 'cs_test_alice')));
    expect(retried.status).toBe(200);
    expect(state.members[ALICE].tier).toBe('personal');
    expect(state.events['platform:evt_retry'].outcome).toBe('applied');
  });
});
