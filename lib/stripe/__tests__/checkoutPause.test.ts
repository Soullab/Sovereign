/**
 * Checkout pause: closed unless CHECKOUT_ENABLED is exactly "1".
 * Every creation path refuses before any Stripe call. Stripe mocked.
 */

const createSession = jest.fn();
const createIntent = jest.fn();

jest.mock('@/lib/db/postgres', () => ({
  query: jest.fn(async () => { throw new Error('db must not be reached while paused'); }),
  transaction: jest.fn(async () => { throw new Error('db must not be reached while paused'); }),
}));
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: async () => 'member-1' }));
jest.mock('@/lib/auth/clientSession', () => ({ getClientSession: async () => null }));
jest.mock('@/lib/auth/session', () => ({ requireMemberId: async () => 'member-1' }));
jest.mock('@/lib/stripe/config', () => ({
  isStripeConfigured: () => true,
  getStripe: () => ({
    checkout: { sessions: { create: createSession, expire: jest.fn() } },
    paymentIntents: { create: createIntent },
  }),
}));
jest.mock('uuid', () => ({ v4: () => '00000000-0000-4000-8000-00000000c0de' }));
jest.mock('@/lib/practitioner/practitionerService', () => ({
  getPractitionerById: jest.fn(async () => { throw new Error('must not be reached while paused'); }),
  updatePractitioner: jest.fn(),
  recordRevenue: jest.fn(),
}));

import { isCheckoutPaused, CheckoutPausedError } from '@/lib/stripe/checkoutPause';
import { POST as membershipPOST } from '@/app/api/stripe/membership/checkout/route';
import { POST as patronPOST } from '@/app/api/stripe/checkout/route';
import { POST as clientSubscribePOST } from '@/app/api/practitioner/[slug]/client/subscribe/route';
import { createClientSubscriptionCheckout } from '@/lib/practitioner/clientSubscription';
import {
  createCheckoutWithRevenueShare,
  createPaymentIntentWithRevenueShare,
} from '@/lib/practitioner/stripeConnect';

const emptyPost = (url: string) =>
  new Request(`http://test.local${url}`, { method: 'POST' }) as never;

const params = { params: Promise.resolve({ slug: 'healer' }) };

const original = process.env.CHECKOUT_ENABLED;
afterAll(() => {
  if (original === undefined) delete process.env.CHECKOUT_ENABLED;
  else process.env.CHECKOUT_ENABLED = original;
});

beforeEach(() => {
  createSession.mockReset();
  createIntent.mockReset();
});

describe('isCheckoutPaused', () => {
  it.each([undefined, '', '0', 'true', 'yes', '1 '])('is paused when CHECKOUT_ENABLED=%p', (v) => {
    if (v === undefined) delete process.env.CHECKOUT_ENABLED;
    else process.env.CHECKOUT_ENABLED = v;
    expect(isCheckoutPaused()).toBe(true);
  });

  it('is open only when CHECKOUT_ENABLED is exactly "1"', () => {
    process.env.CHECKOUT_ENABLED = '1';
    expect(isCheckoutPaused()).toBe(false);
  });
});

describe('while paused, nothing reaches Stripe', () => {
  beforeEach(() => { delete process.env.CHECKOUT_ENABLED; });

  it.each([
    ['membership checkout', () => membershipPOST(emptyPost('/api/stripe/membership/checkout'))],
    ['patron checkout', () => patronPOST(emptyPost('/api/stripe/checkout'))],
    ['client subscribe', () => clientSubscribePOST(emptyPost('/api/practitioner/healer/client/subscribe'), params as never)],
  ])('%s answers 503 before reading the body', async (_name, call) => {
    const res = await (call as () => Promise<Response>)();
    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toMatchObject({ paused: true, error: 'Payments are paused' });
    expect(createSession).not.toHaveBeenCalled();
  });

  it('library creators throw CheckoutPausedError', async () => {
    await expect(createClientSubscriptionCheckout({} as never)).rejects.toBeInstanceOf(CheckoutPausedError);
    await expect(createCheckoutWithRevenueShare({} as never)).rejects.toBeInstanceOf(CheckoutPausedError);
    await expect(createPaymentIntentWithRevenueShare('p', 100)).rejects.toBeInstanceOf(CheckoutPausedError);
    expect(createSession).not.toHaveBeenCalled();
    expect(createIntent).not.toHaveBeenCalled();
  });
});
