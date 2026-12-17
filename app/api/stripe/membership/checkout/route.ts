/**
 * Stripe Membership Checkout API
 *
 * Creates Stripe checkout sessions for membership tier subscriptions.
 * POST /api/stripe/membership/checkout
 *
 * Tiers (from TIER_STRUCTURE.md):
 * - personal: $12/month or $120/year (Continuity - MAIA remembers)
 * - pro: $35/month or $350/year (Stewardship - serve others)
 */

import { NextRequest, NextResponse } from 'next/server';
import { getStripe, isStripeConfigured } from '@/lib/stripe/config';
import { isCheckoutPaused, CHECKOUT_PAUSED_MESSAGE } from '@/lib/stripe/checkoutPause';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { query } from '@/lib/db/postgres';
import { bodyIdentityConflicts, recordIntentOrExpire } from '@/lib/stripe/paymentAuthority';
import { checkoutReturnOrigin } from '@/lib/stripe/returnOrigin';
import type Stripe from 'stripe';

export const dynamic = 'force-dynamic';

type MembershipTier = 'personal' | 'pro';
type BillingInterval = 'month' | 'year';

/**
 * The browser may say WHAT it wants (tier, interval). It never says WHO is
 * buying, what it costs, or where Stripe returns. `memberId` is accepted only
 * as a restatement of the verified session member (older clients send it).
 */
interface MembershipCheckoutRequest {
  tier: MembershipTier;
  interval?: BillingInterval;
  memberId?: string;
}

// Canonical pricing from TIER_STRUCTURE.md
const MEMBERSHIP_PRICING: Record<MembershipTier, {
  name: string;
  displayName: string;
  tagline: string;
  monthly: number; // cents
  annual: number;  // cents
}> = {
  personal: {
    name: 'Continuity',
    displayName: 'Personal',
    tagline: 'MAIA remembers',
    monthly: 1200,  // $12
    annual: 12000,  // $120 (2 months free)
  },
  pro: {
    name: 'Stewardship',
    displayName: 'Pro',
    tagline: 'Serve others',
    monthly: 3500,  // $35
    annual: 35000,  // $350 (2 months free)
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

    if (!isStripeConfigured()) {
      return NextResponse.json(
        { success: false, error: 'Payment system not configured' },
        { status: 503 }
      );
    }

    // Identity: the verified session only.
    const memberId = await getMemberIdFromRequest(request);
    if (!memberId) {
      return NextResponse.json(
        { success: false, error: 'Sign in to choose a membership' },
        { status: 401 }
      );
    }

    const body: MembershipCheckoutRequest = await request.json();
    const { tier, interval = 'month' } = body;

    if (bodyIdentityConflicts(body.memberId, memberId)) {
      console.warn('[Stripe Membership] refused: body memberId does not match the verified session');
      return NextResponse.json(
        { success: false, error: 'Not authorized for this account' },
        { status: 403 }
      );
    }

    // Validate tier
    if (!tier || !Object.prototype.hasOwnProperty.call(MEMBERSHIP_PRICING, tier)) {
      return NextResponse.json(
        { success: false, error: 'Invalid membership tier. Use "personal" or "pro".' },
        { status: 400 }
      );
    }
    if (interval !== 'month' && interval !== 'year') {
      return NextResponse.json(
        { success: false, error: 'Invalid billing interval. Use "month" or "year".' },
        { status: 400 }
      );
    }

    // Email and any existing Stripe customer come from our record, not the body.
    const memberResult = await query<{
      email: string | null;
      stripe_customer_id: string | null;
      stripe_subscription_id: string | null;
      subscription_active: boolean | null;
    }>(
      'SELECT email, stripe_customer_id, stripe_subscription_id, subscription_active FROM members WHERE id = $1',
      [memberId]
    );
    const member = memberResult.rows[0];
    if (!member) {
      return NextResponse.json(
        { success: false, error: 'Not authorized for this account' },
        { status: 403 }
      );
    }

    // A second checkout would leave the first subscription billing, orphaned.
    // Plan changes for existing subscribers belong to subscription management.
    if (member.stripe_subscription_id && member.subscription_active) {
      return NextResponse.json(
        { success: false, error: 'You already have an active membership' },
        { status: 409 }
      );
    }

    const stripe = getStripe();
    // Redirect targets are server-controlled; Origin is only a local-dev fallback.
    const origin = checkoutReturnOrigin(); // configuration only, never request headers (#1819)
    const pricing = MEMBERSHIP_PRICING[tier];
    const isAnnual = interval === 'year';
    const amountInCents = isAnnual ? pricing.annual : pricing.monthly;

    // Build product description
    const description = isAnnual
      ? `${pricing.name} membership - annual (2 months free)`
      : `${pricing.name} membership - ${pricing.tagline}`;

    // Create line item for subscription
    const lineItem: Stripe.Checkout.SessionCreateParams.LineItem = {
      price_data: {
        currency: 'usd',
        product_data: {
          name: `MAIA ${pricing.name}`,
          description,
          metadata: {
            tier,
            interval,
          },
        },
        unit_amount: amountInCents,
        recurring: {
          interval: isAnnual ? 'year' : 'month',
        },
      },
      quantity: 1,
    };

    // Create checkout session
    const sessionParams: Stripe.Checkout.SessionCreateParams = {
      mode: 'subscription',
      line_items: [lineItem],
      success_url: `${origin}/maia/membership?success=true&tier=${tier}`,
      cancel_url: `${origin}/maia/membership?canceled=true`,
      // Informational only. The webhook grants access through the intent
      // recorded below, never through these fields.
      client_reference_id: memberId,
      metadata: {
        type: 'membership',
        tier,
        interval,
        memberId,
      },
      subscription_data: {
        metadata: {
          type: 'membership',
          tier,
          memberId,
        },
      },
      allow_promotion_codes: true,
      ...(member.stripe_customer_id
        ? { customer: member.stripe_customer_id }
        : member.email
          ? { customer_email: member.email }
          : {}),
    };

    const session = await stripe.checkout.sessions.create(sessionParams);

    await recordIntentOrExpire(stripe, {
      stripeSessionId: session.id,
      kind: 'membership',
      memberId,
      tier,
      billingInterval: interval,
      amountCents: amountInCents,
    });

    console.log(`[Stripe Membership] Created checkout: ${session.id} for ${tier} (${interval})`);

    return NextResponse.json({
      success: true,
      sessionId: session.id,
      url: session.url,
    });
  } catch (error) {
    console.error('[Stripe Membership] Checkout error:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to create checkout session',
      },
      { status: 500 }
    );
  }
}
