/**
 * Stripe Webhook Handler
 *
 * Processes Stripe events for membership subscriptions.
 * Updates members.tier in database based on subscription status.
 *
 * POST /api/stripe/webhook
 *
 * Key events handled:
 * - checkout.session.completed → Set tier to paid tier
 * - customer.subscription.updated → Active state; canceled / incomplete_expired /
 *   unpaid end the paid tier and a recovery restores it, decided from the
 *   subscription's live status in Stripe; past_due keeps it (grace period)
 * - customer.subscription.deleted → Downgrade to free
 * - invoice.payment_failed → Mark inactive (grace period)
 *
 * #1819 / GHSA-4x75-4w7h-7966 — ownership rules:
 * - The Stripe signature proves an event came from Stripe. It does not prove
 *   whose account it concerns, so event metadata is never used as identity.
 * - A paid tier is granted only to the member recorded in the server-side
 *   checkout intent for that exact Checkout Session.
 * - Later events change only the member whose stored customer AND
 *   subscription both match the event.
 * - Every event is applied once (ledger) and failures return 500 so Stripe
 *   retries, instead of being logged and acknowledged.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getStripe, isStripeConfigured } from '@/lib/stripe/config';
import type { TransactionClient } from '@/lib/db/postgres';
import {
  applyStripeEventOnce,
  getCheckoutIntent,
  resolveSubscriptionOwner,
  stripeId,
  type WebhookOutcome,
} from '@/lib/stripe/paymentAuthority';
import type Stripe from 'stripe';

export const dynamic = 'force-dynamic';

type HandlerResult = { outcome: WebhookOutcome; detail?: string };

async function getRawBody(request: NextRequest): Promise<Buffer> {
  const reader = request.body?.getReader();
  if (!reader) {
    throw new Error('No request body');
  }

  const chunks: Uint8Array[] = [];
  let done = false;

  while (!done) {
    const { value, done: readerDone } = await reader.read();
    if (value) {
      chunks.push(value);
    }
    done = readerDone;
  }

  return Buffer.concat(chunks);
}

export async function POST(request: NextRequest) {
  if (!isStripeConfigured()) {
    console.error('[Stripe Webhook] Stripe not configured');
    return NextResponse.json({ error: 'Webhook not configured' }, { status: 503 });
  }

  const stripe = getStripe();
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!webhookSecret) {
    console.error('[Stripe Webhook] No webhook secret configured');
    return NextResponse.json({ error: 'Webhook secret not configured' }, { status: 503 });
  }

  let rawBody: Buffer;
  try {
    rawBody = await getRawBody(request);
  } catch {
    return NextResponse.json({ error: 'No body' }, { status: 400 });
  }
  const signature = request.headers.get('stripe-signature');

  if (!signature) {
    console.error('[Stripe Webhook] No signature header');
    return NextResponse.json({ error: 'No signature' }, { status: 400 });
  }

  // Verify webhook signature
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch (err) {
    console.error('[Stripe Webhook] Signature verification failed:', err);
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 });
  }

  console.log(`[Stripe Webhook] Received event: ${event.type} ${event.id}`);

  const result = await applyStripeEventOnce('platform', event, (client) => routeEvent(client, event));
  return NextResponse.json(result.body, { status: result.status });
}

async function routeEvent(client: TransactionClient, event: Stripe.Event): Promise<HandlerResult> {
  switch (event.type) {
    case 'checkout.session.completed':
      return handleCheckoutCompleted(client, event.data.object as Stripe.Checkout.Session);

    case 'customer.subscription.created':
    case 'customer.subscription.updated':
      return handleSubscriptionChange(client, event.data.object as Stripe.Subscription);

    case 'customer.subscription.deleted':
      return handleSubscriptionCanceled(client, event.data.object as Stripe.Subscription);

    case 'invoice.payment_succeeded':
      return handleInvoice(client, event.data.object as Stripe.Invoice, true);

    case 'invoice.payment_failed':
      return handleInvoice(client, event.data.object as Stripe.Invoice, false);

    default:
      return { outcome: 'ignored', detail: 'unhandled event type' };
  }
}

/**
 * Successful checkout — grant the tier recorded in OUR intent, to the member
 * recorded in OUR intent. Metadata on the session is not consulted.
 */
async function handleCheckoutCompleted(
  client: TransactionClient,
  session: Stripe.Checkout.Session
): Promise<HandlerResult> {
  const intent = await getCheckoutIntent(client, session.id);
  if (!intent) {
    // Every Checkout Session on this account is created by our own server, so a
    // PAID session with no intent can only be one opened by the pre-#1819 code.
    // Never grant from metadata. Instead fail (500) so Stripe keeps retrying and
    // the delivery shows as failing until an operator reconciles it by hand.
    const paid = session.payment_status === 'paid' || session.payment_status === 'no_payment_required';
    if (session.mode === 'subscription' && paid) {
      console.error('[Stripe Webhook] UNRECONCILED paid checkout with no server intent — reconcile by hand', {
        sessionId: session.id,
      });
      throw new Error('unreconciled paid checkout session (no server intent)');
    }
    return { outcome: 'refused', detail: 'no server checkout intent for this session' };
  }
  if (intent.kind !== 'membership') {
    await markIntentCompleted(client, session.id);
    return { outcome: 'ignored', detail: `non-membership intent (${intent.kind})` };
  }
  if (intent.completed_at) {
    return { outcome: 'ignored', detail: 'intent already completed' };
  }
  if (session.mode !== 'subscription' || session.status !== 'complete') {
    return { outcome: 'refused', detail: `session not a completed subscription (${session.mode}/${session.status})` };
  }
  if (session.payment_status !== 'paid' && session.payment_status !== 'no_payment_required') {
    return { outcome: 'refused', detail: `session not paid (${session.payment_status})` };
  }

  const memberId = intent.member_id;
  const tier = intent.tier;
  const customerId = stripeId(session.customer);
  const subscriptionId = stripeId(session.subscription);
  if (!memberId || !customerId || !subscriptionId || !['personal', 'pro'].includes(tier)) {
    return { outcome: 'refused', detail: 'intent or session incomplete' };
  }

  // A member already linked to a different Stripe customer is not silently relinked.
  const existing = await client.query(
    'SELECT stripe_customer_id FROM members WHERE id = $1 FOR UPDATE',
    [memberId]
  );
  if (existing.rows.length !== 1) {
    return { outcome: 'refused', detail: 'intent member no longer exists' };
  }
  const storedCustomer = existing.rows[0].stripe_customer_id as string | null;
  if (storedCustomer && storedCustomer !== customerId) {
    return { outcome: 'refused', detail: 'member is linked to a different Stripe customer' };
  }

  // The same Stripe customer may not be attached to a second member.
  const otherOwner = await client.query(
    'SELECT id FROM members WHERE stripe_customer_id = $1 AND id <> $2',
    [customerId, memberId]
  );
  if (otherOwner.rows.length > 0) {
    return { outcome: 'refused', detail: 'Stripe customer already belongs to another member' };
  }

  const expiresAt = new Date();
  if (intent.billing_interval === 'year') {
    expiresAt.setFullYear(expiresAt.getFullYear() + 1);
  } else {
    expiresAt.setMonth(expiresAt.getMonth() + 1);
  }

  await client.query(
    `UPDATE members SET
      tier = $1,
      stripe_customer_id = $2,
      stripe_subscription_id = $3,
      subscription_active = true,
      subscription_expires_at = $4,
      updated_at = NOW()
    WHERE id = $5`,
    [tier, customerId, subscriptionId, expiresAt, memberId]
  );
  await markIntentCompleted(client, session.id);

  console.log(`[Stripe Webhook] Applied ${tier} from checkout ${session.id}`);
  return { outcome: 'applied' };
}

async function markIntentCompleted(client: TransactionClient, sessionId: string): Promise<void> {
  await client.query(
    'UPDATE stripe_checkout_intents SET completed_at = NOW() WHERE stripe_session_id = $1 AND completed_at IS NULL',
    [sessionId]
  );
}

/**
 * Subscription changes — applied only to the member who already owns both the
 * customer and the subscription. A `created` event that arrives before the
 * checkout has linked them is ignored; checkout.session.completed grants access.
 */
async function handleSubscriptionChange(
  client: TransactionClient,
  subscription: Stripe.Subscription
): Promise<HandlerResult> {
  const memberId = await resolveSubscriptionOwner(
    client,
    subscription.id,
    stripeId(subscription.customer)
  );
  if (!memberId) {
    return { outcome: 'ignored', detail: 'no member owns this customer+subscription' };
  }

  // Tier changes are decided from the subscription's LIVE status in Stripe, not
  // from the status in the event, so a late or out-of-order event cannot end
  // or restore a tier wrongly (#1819). This is a read; nothing is changed in
  // Stripe. If the read fails, nothing is written and the handler fails, so the
  // transaction rolls back and Stripe retries this same event.
  const customerId = stripeId(subscription.customer);
  if (await mayChangeTier(client, memberId, subscription.status)) {
    let live: Stripe.Subscription;
    try {
      live = await getStripe().subscriptions.retrieve(subscription.id, {}, { timeout: LIVE_READ_TIMEOUT_MS });
    } catch (error) {
      const e = error as { type?: string; code?: string };
      // Searchable tag: Stripe retries for about 3 days. If this keeps appearing
      // for a subscription past that window, reconcile its tier by hand.
      console.error('[Stripe Webhook] SUBSCRIPTION_STATUS_UNREAD — tier unchanged, Stripe will retry; reconcile by hand if it persists', {
        subscriptionId: subscription.id,
        eventStatus: subscription.status,
        errorType: e?.type ?? 'unknown',
        errorCode: e?.code ?? null,
      });
      throw new Error('live subscription status unavailable');
    }
    if (live.id !== subscription.id || stripeId(live.customer) !== customerId) {
      return { outcome: 'refused', detail: 'live subscription does not match the event' };
    }
    subscription = live;
    const subscriptionId = subscription.id;

    // `canceled` and `incomplete_expired` are final: the link is cleared, as on
    // deletion. `unpaid` can still recover, so the link is kept.
    if (ENDED_SUBSCRIPTION_STATUSES.has(subscription.status)) {
      await downgradeToFree(client, memberId, subscriptionId, { unlinkSubscription: true });
      return { outcome: 'applied', detail: `subscription ${subscription.status}: tier ended` };
    }
    if (subscription.status === 'unpaid') {
      await downgradeToFree(client, memberId, subscriptionId, { unlinkSubscription: false });
      return { outcome: 'applied', detail: 'subscription unpaid: tier ended, link kept' };
    }
    if (ACTIVE_SUBSCRIPTION_STATUSES.has(subscription.status)) {
      const restored = await restorePaidTier(client, memberId, subscriptionId, periodEnd(subscription));
      if (restored) return { outcome: 'applied', detail: `subscription recovered: ${restored} restored` };
    }
  }

  const isActive = ACTIVE_SUBSCRIPTION_STATUSES.has(subscription.status);
  const currentPeriodEnd = periodEnd(subscription);

  await client.query(
    `UPDATE members SET
      subscription_active = $1,
      subscription_expires_at = $2,
      updated_at = NOW()
    WHERE id = $3`,
    [isActive, currentPeriodEnd, memberId]
  );
  return { outcome: 'applied' };
}

/**
 * Cancellation — downgrade only the owning member.
 */
async function handleSubscriptionCanceled(
  client: TransactionClient,
  subscription: Stripe.Subscription
): Promise<HandlerResult> {
  const memberId = await resolveSubscriptionOwner(
    client,
    subscription.id,
    stripeId(subscription.customer)
  );
  if (!memberId) {
    return { outcome: 'ignored', detail: 'no member owns this customer+subscription' };
  }

  await downgradeToFree(client, memberId, subscription.id, { unlinkSubscription: true });
  return { outcome: 'applied' };
}

/** Subscription statuses that are final in Stripe and end the paid tier. */
const ENDED_SUBSCRIPTION_STATUSES: ReadonlySet<string> = new Set(['canceled', 'incomplete_expired']);
const ACTIVE_SUBSCRIPTION_STATUSES: ReadonlySet<string> = new Set(['active', 'trialing']);
const PAID_TIERS: ReadonlySet<string> = new Set(['personal', 'pro']);
/** Bound on the live status read, which runs while the event is locked. */
const LIVE_READ_TIMEOUT_MS = 10_000;

function periodEnd(subscription: Stripe.Subscription): Date {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const subAny = subscription as any;
  return new Date(
    (subAny.current_period_end || Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60) * 1000
  );
}

/**
 * Whether this event could end or restore the paid tier, and so needs the live
 * status: an ending status, or an active one for a member currently on free.
 */
async function mayChangeTier(client: TransactionClient, memberId: string, eventStatus: string): Promise<boolean> {
  if (ENDED_SUBSCRIPTION_STATUSES.has(eventStatus) || eventStatus === 'unpaid') return true;
  if (!ACTIVE_SUBSCRIPTION_STATUSES.has(eventStatus)) return false;
  const { rows } = await client.query('SELECT tier FROM members WHERE id = $1', [memberId]);
  return rows[0]?.tier === 'free';
}

/**
 * Restore the paid tier after a recovery. The tier comes from OUR record: the
 * member's most recent completed membership checkout, never from the event.
 * Returns the restored tier, or null when there is no such record.
 */
async function restorePaidTier(
  client: TransactionClient,
  memberId: string,
  subscriptionId: string,
  expiresAt: Date
): Promise<string | null> {
  const { rows } = await client.query(
    `SELECT tier FROM stripe_checkout_intents
      WHERE member_id = $1 AND kind = 'membership' AND completed_at IS NOT NULL
      ORDER BY completed_at DESC LIMIT 1`,
    [memberId]
  );
  const tier = rows[0]?.tier as string | undefined;
  if (!tier || !PAID_TIERS.has(tier)) {
    console.warn('[Stripe Webhook] subscription recovered but no completed membership checkout to restore from');
    return null;
  }
  await client.query(
    `UPDATE members SET
      tier = $1,
      subscription_active = true,
      subscription_expires_at = $2,
      updated_at = NOW()
    WHERE id = $3 AND stripe_subscription_id = $4`,
    [tier, expiresAt, memberId, subscriptionId]
  );
  return tier;
}

async function downgradeToFree(
  client: TransactionClient,
  memberId: string,
  subscriptionId: string,
  { unlinkSubscription }: { unlinkSubscription: boolean }
): Promise<void> {
  // Scoped to the subscription the event is about, so a member relinked to a
  // new subscription in the meantime is not touched.
  await client.query(
    `UPDATE members SET
      tier = 'free',
      subscription_active = false,
      subscription_expires_at = NULL,
      stripe_subscription_id = ${unlinkSubscription ? 'NULL' : 'stripe_subscription_id'},
      updated_at = NOW()
    WHERE id = $1 AND stripe_subscription_id = $2`,
    [memberId, subscriptionId]
  );
}

/**
 * Invoice outcome — keyed by the stored subscription AND customer.
 */
async function handleInvoice(
  client: TransactionClient,
  invoice: Stripe.Invoice,
  paid: boolean
): Promise<HandlerResult> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const invoiceAny = invoice as any;
  const memberId = await resolveSubscriptionOwner(
    client,
    stripeId(invoiceAny.subscription),
    stripeId(invoice.customer)
  );
  if (!memberId) {
    return { outcome: 'ignored', detail: 'no member owns this customer+subscription' };
  }

  await client.query(
    `UPDATE members SET
      subscription_active = $1,
      updated_at = NOW()
    WHERE id = $2`,
    [paid, memberId]
  );
  return { outcome: 'applied' };
}
