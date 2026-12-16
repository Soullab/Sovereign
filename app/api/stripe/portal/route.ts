/**
 * POST /api/stripe/portal
 *
 * Opens the Stripe customer portal for the SIGNED-IN member's own membership,
 * where they can cancel, change plan, update a card or download invoices.
 *
 * Identity: the member is the verified session member only. The Stripe customer
 * is read from that member's own row (`members.stripe_customer_id`, written by the
 * membership webhook). Nothing from the request body selects the customer.
 *
 * Requires the customer portal to be enabled in the Stripe dashboard (a founder
 * act, per mode). If it is not, Stripe refuses and this route answers 503.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getStripe, isStripeConfigured } from '@/lib/stripe/config';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { query } from '@/lib/db/postgres';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const memberId = await getMemberIdFromRequest(request);
  if (!memberId) {
    return NextResponse.json(
      { success: false, error: 'Authentication required' },
      { status: 401, headers: { 'Cache-Control': 'private, no-store' } }
    );
  }

  let customerId: string | null = null;
  try {
    const result = await query(
      'SELECT stripe_customer_id FROM members WHERE id = $1',
      [memberId]
    );
    customerId = (result.rows[0]?.stripe_customer_id as string | null) ?? null;
  } catch (error) {
    console.error('[Stripe Portal] member lookup failed:', error);
    return NextResponse.json(
      { success: false, error: 'Could not look up your membership' },
      { status: 500, headers: { 'Cache-Control': 'private, no-store' } }
    );
  }

  if (!customerId) {
    return NextResponse.json(
      { success: false, error: 'no_subscription' },
      { status: 404, headers: { 'Cache-Control': 'private, no-store' } }
    );
  }

  if (!isStripeConfigured()) {
    return NextResponse.json(
      { success: false, error: 'Payment system not configured' },
      { status: 503, headers: { 'Cache-Control': 'private, no-store' } }
    );
  }

  try {
    const stripe = getStripe();
    const portal = await stripe.billingPortal.sessions.create({
      customer: customerId,
      // Server-determined origin; the caller cannot choose where Stripe returns.
      return_url: `${request.nextUrl.origin}/maia/membership`,
    });
    return NextResponse.json(
      { success: true, url: portal.url },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (error) {
    // Most often: the portal is not yet enabled in the Stripe dashboard.
    console.error('[Stripe Portal] session create failed:', error instanceof Error ? error.message : error);
    return NextResponse.json(
      { success: false, error: 'portal_unavailable' },
      { status: 503, headers: { 'Cache-Control': 'private, no-store' } }
    );
  }
}
