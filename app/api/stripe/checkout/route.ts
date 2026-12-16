/**
 * Stripe Checkout Session API
 *
 * Creates Stripe checkout sessions for Sustaining Circle contributions.
 * Supports:
 * - Monthly subscriptions
 * - Annual subscriptions (17% savings)
 * - One-time gifts
 * - Elder Story Seat sponsorship
 *
 * POST /api/stripe/checkout
 */

import { NextRequest, NextResponse } from 'next/server';
import { getStripe, isStripeConfigured } from '@/lib/stripe/config';
import { isCheckoutPaused, CHECKOUT_PAUSED_MESSAGE } from '@/lib/stripe/checkoutPause';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { bodyIdentityConflicts, recordIntentOrExpire } from '@/lib/stripe/paymentAuthority';
import { checkoutReturnOrigin } from '@/lib/stripe/returnOrigin';
import Stripe from 'stripe';

export const dynamic = 'force-dynamic';

/**
 * #1819: the price is set only by this server. A body `amount` is ignored.
 * Contributions whose price the caller chooses (one-time gifts of any amount,
 * legacy sliding-scale tiers) are closed until First Revenue Qualification
 * sets server-held bounds for them. Founder ruling 2026-12-10, default (a).
 */
const variableAmountClosed = () => NextResponse.json(
  {
    success: false,
    error: 'This contribution option is not available yet.',
  },
  { status: 410 }
);

// Patron tier names from /patrons page
type PatronTier = 'seedkeeper' | 'storyweaver' | 'sanctuary' | 'founder';
// Special tiers
type SpecialTier = 'one-time-gift' | 'elder-sponsor';
// Legacy tier names (for backwards compatibility)
type LegacyTier = 'sustainer' | 'guardian' | 'elder' | 'seva';
type ContributionTier = PatronTier | SpecialTier | LegacyTier;

interface CheckoutRequest {
  tier: ContributionTier;
  amount?: number; // Ignored: the server sets every price (#1819)
  interval?: 'month' | 'year' | 'one_time'; // Billing interval
  memberId?: string; // Accepted only if it equals the verified session member
}

// Tier configuration
const TIER_CONFIG: Record<PatronTier | LegacyTier, {
  name: string;
  mode: 'subscription' | 'payment' | 'none';
  minimumAmount?: number;
  amount?: number;
}> = {
  // Patron page tiers
  seedkeeper: {
    name: 'Seedkeeper',
    mode: 'subscription',
    amount: 2500, // $25/month
  },
  storyweaver: {
    name: 'Story Weaver',
    mode: 'subscription',
    amount: 7500, // $75/month
  },
  sanctuary: {
    name: 'Sanctuary Builder',
    mode: 'subscription',
    amount: 25000, // $250/month
  },
  founder: {
    name: 'Founding Patron',
    mode: 'subscription',
    amount: 100000, // $1,000/month
  },
  // Legacy tiers (backwards compatibility)
  sustainer: {
    name: 'Sustainer',
    mode: 'subscription',
    minimumAmount: 100,
  },
  guardian: {
    name: 'Guardian',
    mode: 'subscription',
    minimumAmount: 1500,
  },
  elder: {
    name: 'Elder',
    mode: 'subscription',
    minimumAmount: 3300,
  },
  seva: {
    name: 'Seva',
    mode: 'none',
  },
};

export async function POST(request: NextRequest) {
  try {
    if (isCheckoutPaused()) {
      return NextResponse.json(
        { success: false, paused: true, error: CHECKOUT_PAUSED_MESSAGE },
        { status: 503 }
      );
    }

    // Check if Stripe is configured
    if (!isStripeConfigured()) {
      return NextResponse.json(
        { success: false, error: 'Payment system not configured' },
        { status: 503 }
      );
    }

    const body: CheckoutRequest = await request.json();
    const { tier, interval = 'month' } = body;

    // Patronage does not require an account, but if the caller names a
    // member, it can only be themselves.
    const memberId = await getMemberIdFromRequest(request);
    if (bodyIdentityConflicts(body.memberId, memberId)) {
      console.warn('[Stripe] refused: body memberId does not match the verified session');
      return NextResponse.json(
        { success: false, error: 'Not authorized for this account' },
        { status: 403 }
      );
    }
    if (interval !== 'month' && interval !== 'year' && interval !== 'one_time') {
      return NextResponse.json(
        { success: false, error: 'Invalid billing interval' },
        { status: 400 }
      );
    }

    // Validate tier
    if (!tier) {
      return NextResponse.json(
        { success: false, error: 'Contribution tier is required' },
        { status: 400 }
      );
    }

    // Seva doesn't use Stripe
    if (tier === 'seva') {
      return NextResponse.json(
        { success: false, error: 'Seva contributions do not require payment' },
        { status: 400 }
      );
    }

    const stripe = getStripe();
    // Redirect targets are server-controlled; Origin is only a local-dev fallback.
    const origin = checkoutReturnOrigin(); // configuration only, never request headers (#1819)

    // Variable one-time gifts: closed (the caller would set the price).
    if (tier === 'one-time-gift') {
      return variableAmountClosed();
    }

    // Elder sponsorship: fixed server price.
    if (tier === 'elder-sponsor') {
      const giftAmount = 50000;
      const giftName = 'Elder Story Seat Sponsorship';
      const giftDescription = 'Sponsor one elder\'s full year of access to MAIA\'s legacy capture tools';

      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        line_items: [{
          price_data: {
            currency: 'usd',
            product_data: {
              name: giftName,
              description: giftDescription,
            },
            unit_amount: giftAmount,
          },
          quantity: 1,
        }],
        success_url: `${origin}/patrons?success=true&type=gift`,
        cancel_url: `${origin}/patrons?canceled=true`,
        metadata: {
          tier,
          type: 'one_time',
          memberId: memberId || 'anonymous',
        },
        allow_promotion_codes: true,
      });

      await recordIntentOrExpire(stripe, {
        stripeSessionId: session.id,
        kind: 'patron',
        memberId,
        tier,
        billingInterval: 'one_time',
        amountCents: giftAmount,
      });

      console.log(`[Stripe] Created one-time checkout session: ${session.id} for ${giftName}`);

      return NextResponse.json({
        success: true,
        sessionId: session.id,
        url: session.url,
      });
    }

    // Validate standard tier
    if (!Object.prototype.hasOwnProperty.call(TIER_CONFIG, tier)) {
      return NextResponse.json(
        { success: false, error: 'Invalid contribution tier' },
        { status: 400 }
      );
    }

    const tierConfig = TIER_CONFIG[tier as PatronTier | LegacyTier];

    // Only fixed-price tiers. Sliding-scale legacy tiers are closed.
    if (!tierConfig.amount) {
      return variableAmountClosed();
    }

    // Determine if subscription or one-time payment
    const isOneTime = interval === 'one_time';
    const isAnnual = interval === 'year';

    // Server price: monthly amount; annual is ten months (two free),
    // matching what the patrons page shows.
    const amountInCents = isAnnual ? tierConfig.amount * 10 : tierConfig.amount;
    const billingInterval = isAnnual ? 'year' : 'month';

    // Build product description
    let description: string;
    if (isOneTime) {
      description = `One-time contribution of $${(amountInCents / 100).toFixed(2)}`;
    } else if (isAnnual) {
      const monthlyEquivalent = Math.round(amountInCents / 12 / 100);
      description = `Annual contribution ($${monthlyEquivalent}/mo equivalent, 2 months free)`;
    } else {
      description = `Monthly contribution of $${(amountInCents / 100).toFixed(2)}`;
    }

    // Build line items
    const lineItem: Stripe.Checkout.SessionCreateParams.LineItem = {
      price_data: {
        currency: 'usd',
        product_data: {
          name: `${tierConfig.name} Circle`,
          description,
        },
        unit_amount: amountInCents,
        ...(!isOneTime && { recurring: { interval: billingInterval as 'month' | 'year' } }),
      },
      quantity: 1,
    };

    // Create checkout session
    const sessionParams: Stripe.Checkout.SessionCreateParams = {
      mode: isOneTime ? 'payment' : 'subscription',
      line_items: [lineItem],
      success_url: `${origin}/patrons?success=true&tier=${tier}`,
      cancel_url: `${origin}/patrons?canceled=true`,
      metadata: {
        tier,
        interval: interval || 'month',
        memberId: memberId || 'anonymous',
      },
      allow_promotion_codes: true,
    };

    const session = await stripe.checkout.sessions.create(sessionParams);

    await recordIntentOrExpire(stripe, {
      stripeSessionId: session.id,
      kind: 'patron',
      memberId,
      tier,
      billingInterval: interval,
      amountCents: amountInCents,
    });

    console.log(`[Stripe] Created checkout session: ${session.id} for tier: ${tier} (${interval})`);

    return NextResponse.json({
      success: true,
      sessionId: session.id,
      url: session.url,
    });
  } catch (error) {
    console.error('[Stripe] Checkout error:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to create checkout session',
      },
      { status: 500 }
    );
  }
}
