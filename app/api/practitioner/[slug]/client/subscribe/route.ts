/**
 * CLIENT SUBSCRIPTION API
 *
 * Create subscription checkout sessions for clients.
 */

import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db/postgres';
import { requireMemberId } from '@/lib/auth/session';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { getClientSession } from '@/lib/auth/clientSession';
import { bodyIdentityConflicts } from '@/lib/stripe/paymentAuthority';
import { isCheckoutPaused, CHECKOUT_PAUSED_MESSAGE } from '@/lib/stripe/checkoutPause';
import {
  createClientSubscriptionCheckout,
  getClientSubscription,
  cancelClientSubscription,
  type BillingInterval,
} from '@/lib/practitioner/clientSubscription';

interface RouteParams {
  params: Promise<{ slug: string }>;
}

type ActorResolution =
  | { ok: true; clientId: string; actingMemberId: string | null }
  | { ok: false; response: NextResponse };

/**
 * #1819 / GHSA-4x75-4w7h-7966: who may act on a client's subscription.
 *
 * Allowed, and only for a relationship whose status is 'active':
 *  1. the client themself, via a verified portal client session for this portal;
 *  2. the client themself, via a verified member session linked to that client;
 *  3. the practitioner who owns this portal, via their verified member session.
 *
 * A body/query `clientId` never establishes identity. For (1) and (2) it may
 * only restate the verified client; for (3) it selects one of the
 * practitioner's own active clients.
 */
async function resolveClientActor(
  request: NextRequest,
  slug: string,
  practitioner: { id: string; member_id: string | null },
  suppliedClientId: string | null
): Promise<ActorResolution> {
  const deny = (status: number, error: string): ActorResolution => ({
    ok: false,
    response: NextResponse.json({ error }, { status }),
  });

  const activeClient = async (whereSql: string, params: unknown[]) => {
    const result = await query<{ id: string }>(
      `SELECT id FROM practitioner_clients
        WHERE practitioner_id = $1 AND relationship_status = 'active' AND ${whereSql}`,
      [practitioner.id, ...params]
    );
    return result.rows.length === 1 ? result.rows[0].id : null;
  };

  // 1. Portal client session for this portal.
  const portal = await getClientSession();
  if (portal && portal.portalSlug === slug && portal.practitionerId === practitioner.id) {
    if (bodyIdentityConflicts(suppliedClientId, portal.clientId)) {
      return deny(403, 'Not authorized for this client');
    }
    const clientId = await activeClient('id = $2', [portal.clientId]);
    if (!clientId) return deny(403, 'Not authorized for this client');
    return { ok: true, clientId, actingMemberId: null };
  }

  // 2 & 3. Verified member session.
  const memberId = await getMemberIdFromRequest(request);
  if (!memberId) return deny(401, 'Authentication required');

  if (practitioner.member_id && practitioner.member_id === memberId) {
    if (!suppliedClientId) return deny(400, 'clientId is required');
    const clientId = await activeClient('id = $2', [suppliedClientId]);
    if (!clientId) return deny(404, 'Client not found');
    return { ok: true, clientId, actingMemberId: memberId };
  }

  const linked = await activeClient('member_id = $2', [memberId]);
  if (!linked || bodyIdentityConflicts(suppliedClientId, linked)) {
    return deny(403, 'Not authorized for this client');
  }
  return { ok: true, clientId: linked, actingMemberId: memberId };
}

/**
 * POST /api/practitioner/[slug]/client/subscribe
 *
 * Create a Stripe Checkout session for a client subscription.
 *
 * Body:
 * - clientId: Client ID
 * - tier: 'subscriber' or 'vip'
 * - billingInterval: 'monthly' or 'annual'
 * - clientEmail: Optional email for checkout prefill
 *
 * Note: Success/cancel URLs are built server-side for security.
 */
export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    if (isCheckoutPaused()) {
      return NextResponse.json(
        { success: false, paused: true, error: CHECKOUT_PAUSED_MESSAGE },
        { status: 503 }
      );
    }
    const { slug } = await params;
    const body = await request.json();
    const { tier, billingInterval } = body;

    // Validate required fields
    if (!tier || !billingInterval) {
      return NextResponse.json(
        { error: 'Missing required fields' },
        { status: 400 }
      );
    }

    // Build success/cancel URLs server-side (never trust client input)
    // Prefer server-only APP_URL, fallback to request origin, then hardcoded default
    const baseUrl =
      process.env.APP_URL ||
      request.headers.get('origin') ||
      `https://${request.headers.get('host')}` ||
      'https://soullab.life';
    const successUrl = `${baseUrl}/portal/${slug}/subscribe/success?session_id={CHECKOUT_SESSION_ID}`;
    const cancelUrl = `${baseUrl}/portal/${slug}/subscribe/cancel`;

    // Validate tier
    if (!['subscriber', 'vip'].includes(tier)) {
      return NextResponse.json(
        { error: 'Invalid tier. Must be "subscriber" or "vip"' },
        { status: 400 }
      );
    }

    // Validate billing interval
    if (!['monthly', 'annual'].includes(billingInterval)) {
      return NextResponse.json(
        { error: 'Invalid billing interval. Must be "monthly" or "annual"' },
        { status: 400 }
      );
    }

    // Get practitioner by slug
    const practitionerResult = await query<{ id: string; member_id: string | null; stripe_connect_enabled: boolean }>(
      'SELECT id, member_id, stripe_connect_enabled FROM practitioners WHERE slug = $1',
      [slug]
    );

    if (practitionerResult.rows.length === 0) {
      return NextResponse.json(
        { error: 'Practitioner not found' },
        { status: 404 }
      );
    }

    const practitioner = practitionerResult.rows[0];

    // #1819: establish who is acting, and for which client, before anything else.
    const actor = await resolveClientActor(
      request,
      slug,
      practitioner,
      typeof body.clientId === 'string' ? body.clientId : null
    );
    if (!actor.ok) return actor.response;
    const clientId = actor.clientId;

    // Check if Stripe Connect is enabled
    if (!practitioner.stripe_connect_enabled) {
      return NextResponse.json(
        { error: 'Practitioner has not enabled payments' },
        { status: 400 }
      );
    }

    // Client record (email for checkout prefill comes from here, not the body)
    const clientResult = await query<{ id: string; email: string }>(
      'SELECT id, email FROM practitioner_clients WHERE id = $1 AND practitioner_id = $2',
      [clientId, practitioner.id]
    );

    if (clientResult.rows.length === 0) {
      return NextResponse.json(
        { error: 'Client not found' },
        { status: 404 }
      );
    }

    const client = clientResult.rows[0];

    // Check for existing active subscription
    const existingSubscription = await getClientSubscription(clientId, practitioner.id);
    if (existingSubscription && existingSubscription.status === 'active') {
      return NextResponse.json(
        { error: 'Client already has an active subscription' },
        { status: 409 }
      );
    }

    // Create checkout session
    const result = await createClientSubscriptionCheckout({
      clientId,
      practitionerId: practitioner.id,
      tier,
      billingInterval: billingInterval as BillingInterval,
      successUrl,
      cancelUrl,
      clientEmail: client.email,
      actingMemberId: actor.actingMemberId,
    });

    return NextResponse.json({
      success: true,
      sessionId: result.sessionId,
      url: result.url,
    });
  } catch (error) {
    console.error('[Client Subscribe API] Error:', error);
    return NextResponse.json(
      { error: 'Failed to create checkout' },
      { status: 500 }
    );
  }
}

/**
 * GET /api/practitioner/[slug]/client/subscribe
 *
 * Get client's current subscription status.
 *
 * Query params:
 * - clientId: Client ID
 */
export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const { slug } = await params;
    const searchParams = request.nextUrl.searchParams;

    // Get practitioner by slug
    const practitionerResult = await query<{ id: string; member_id: string | null }>(
      'SELECT id, member_id FROM practitioners WHERE slug = $1',
      [slug]
    );

    if (practitionerResult.rows.length === 0) {
      return NextResponse.json(
        { error: 'Practitioner not found' },
        { status: 404 }
      );
    }

    const practitionerId = practitionerResult.rows[0].id;

    // #1819: only the client themself or the owning practitioner may read it.
    const actor = await resolveClientActor(
      request,
      slug,
      practitionerResult.rows[0],
      searchParams.get('clientId')
    );
    if (!actor.ok) return actor.response;
    const clientId = actor.clientId;

    // Get subscription
    const subscription = await getClientSubscription(clientId, practitionerId);

    return NextResponse.json({
      hasSubscription: !!subscription,
      subscription,
    });
  } catch (error) {
    console.error('[Client Subscribe API] Get error:', error);
    return NextResponse.json(
      { error: 'Failed to fetch subscription' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/practitioner/[slug]/client/subscribe
 *
 * Cancel a client's subscription.
 *
 * Query params:
 * - subscriptionId: Subscription ID to cancel
 */
export async function DELETE(request: NextRequest, { params }: RouteParams) {
  try {
    const { slug } = await params;
    const searchParams = request.nextUrl.searchParams;
    const subscriptionId = searchParams.get('subscriptionId');

    if (!subscriptionId) {
      return NextResponse.json(
        { error: 'subscriptionId is required' },
        { status: 400 }
      );
    }

    // Require authentication
    let memberId: string;
    try {
      memberId = await requireMemberId();
    } catch {
      return NextResponse.json(
        { error: 'Authentication required' },
        { status: 401 }
      );
    }

    // Get practitioner and verify ownership
    const practitionerResult = await query<{ id: string; member_id: string }>(
      'SELECT id, member_id FROM practitioners WHERE slug = $1',
      [slug]
    );

    if (practitionerResult.rows.length === 0) {
      return NextResponse.json(
        { error: 'Practitioner not found' },
        { status: 404 }
      );
    }

    const practitioner = practitionerResult.rows[0];

    if (practitioner.member_id !== memberId) {
      return NextResponse.json(
        { error: 'Not authorized' },
        { status: 403 }
      );
    }

    // Cancel subscription
    const result = await cancelClientSubscription(subscriptionId, practitioner.id);

    if (!result) {
      return NextResponse.json(
        { error: 'Subscription not found' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      subscription: result,
    });
  } catch (error) {
    console.error('[Client Subscribe API] Cancel error:', error);
    return NextResponse.json(
      { error: 'Failed to cancel subscription' },
      { status: 500 }
    );
  }
}
