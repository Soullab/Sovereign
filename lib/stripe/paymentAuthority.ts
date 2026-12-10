/**
 * Payment authority (#1819 / GHSA-4x75-4w7h-7966).
 *
 * Invariant: no client, browser, external service or unverified request may
 * determine whose financial record, subscription or entitlement is changed.
 *
 * - Identity comes only from the verified server session (callers resolve it
 *   with getMemberIdFromRequest / getClientSession before reaching here).
 * - Every Checkout Session we create is recorded as an intent, bound to that
 *   verified identity. Webhooks grant access only through an intent.
 * - Later subscription events are applied only to the member whose stored
 *   Stripe customer AND subscription match the event. Stripe metadata is
 *   never treated as identity.
 * - Each event is applied once, inside one transaction with its ledger row.
 */

import { query, transaction, type TransactionClient } from '@/lib/db/postgres';

export type IntentKind = 'membership' | 'patron' | 'practitioner_client';
export type WebhookEndpoint = 'platform' | 'connect';
export type WebhookOutcome = 'applied' | 'refused' | 'ignored';

export interface CheckoutIntent {
  stripe_session_id: string;
  kind: IntentKind;
  member_id: string | null;
  client_id: string | null;
  practitioner_id: string | null;
  tier: string;
  billing_interval: string;
  amount_cents: number;
  completed_at: string | null;
}

/**
 * A body identity field may be omitted, or may restate the verified identity.
 * Any other value is an attempt to act for someone else and is refused.
 */
export function bodyIdentityConflicts(supplied: unknown, verified: string | null): boolean {
  if (supplied === undefined || supplied === null || supplied === '') return false;
  return supplied !== verified;
}

export async function recordCheckoutIntent(intent: {
  stripeSessionId: string;
  kind: IntentKind;
  memberId: string | null;
  clientId?: string | null;
  practitionerId?: string | null;
  tier: string;
  billingInterval: string;
  amountCents: number;
}): Promise<void> {
  await query(
    `INSERT INTO stripe_checkout_intents
       (stripe_session_id, kind, member_id, client_id, practitioner_id,
        tier, billing_interval, amount_cents)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      intent.stripeSessionId,
      intent.kind,
      intent.memberId,
      intent.clientId ?? null,
      intent.practitionerId ?? null,
      intent.tier,
      intent.billingInterval,
      intent.amountCents,
    ],
  );
}

/**
 * Record the intent; if that fails, expire the Stripe session so nobody can
 * pay against a checkout the webhook would refuse. Rethrows the original error.
 */
export async function recordIntentOrExpire(
  stripe: { checkout: { sessions: { expire: (id: string, params?: unknown, options?: unknown) => Promise<unknown> } } },
  intent: Parameters<typeof recordCheckoutIntent>[0],
  options?: unknown,
): Promise<void> {
  try {
    await recordCheckoutIntent(intent);
  } catch (error) {
    try {
      await stripe.checkout.sessions.expire(intent.stripeSessionId, undefined, options);
    } catch (expireError) {
      console.error('[Stripe] could not expire unrecorded checkout session', intent.stripeSessionId, expireError);
    }
    throw error;
  }
}

export async function getCheckoutIntent(
  client: TransactionClient,
  stripeSessionId: string,
): Promise<CheckoutIntent | null> {
  const result = await client.query(
    `SELECT stripe_session_id, kind, member_id, client_id, practitioner_id,
            tier, billing_interval, amount_cents, completed_at
       FROM stripe_checkout_intents
      WHERE stripe_session_id = $1
      FOR UPDATE`,
    [stripeSessionId],
  );
  return (result.rows[0] as CheckoutIntent | undefined) ?? null;
}

export function stripeId(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && 'id' in value) {
    const id = (value as { id: unknown }).id;
    return typeof id === 'string' ? id : null;
  }
  return null;
}

/**
 * Resolve the member who owns a Stripe subscription. Both the subscription
 * and the customer must match what we stored at checkout. Metadata is ignored.
 */
export async function resolveSubscriptionOwner(
  client: TransactionClient,
  subscriptionId: string | null,
  customerId: string | null,
): Promise<string | null> {
  if (!subscriptionId || !customerId) return null;
  const result = await client.query(
    `SELECT id FROM members
      WHERE stripe_subscription_id = $1 AND stripe_customer_id = $2`,
    [subscriptionId, customerId],
  );
  if (result.rows.length !== 1) return null;
  return result.rows[0].id as string;
}

export interface LedgerResult {
  status: number;
  body: Record<string, unknown>;
}

/**
 * Apply a verified Stripe event exactly once.
 *
 * The ledger row and every write the handler makes share one transaction:
 * - an event already processed returns 200 without re-applying;
 * - a handler error rolls everything back and returns 500, so Stripe retries;
 * - a refusal (ownership mismatch, unknown intent) is recorded and returns
 *   200, because retrying cannot make it valid.
 */
export async function applyStripeEventOnce(
  endpoint: WebhookEndpoint,
  event: { id: string; type: string },
  handler: (client: TransactionClient) => Promise<{ outcome: WebhookOutcome; detail?: string }>,
): Promise<LedgerResult> {
  try {
    return await transaction(async (client) => {
      await client.query(
        `INSERT INTO stripe_webhook_events (event_id, endpoint, event_type)
         VALUES ($1, $2, $3)
         ON CONFLICT (endpoint, event_id) DO NOTHING`,
        [event.id, endpoint, event.type],
      );
      const locked = await client.query(
        `SELECT processed_at FROM stripe_webhook_events
          WHERE endpoint = $1 AND event_id = $2
          FOR UPDATE`,
        [endpoint, event.id],
      );
      if (locked.rows[0]?.processed_at) {
        return { status: 200, body: { received: true, duplicate: true } };
      }

      const { outcome, detail } = await handler(client);

      await client.query(
        `UPDATE stripe_webhook_events
            SET processed_at = NOW(), outcome = $3, detail = $4
          WHERE endpoint = $1 AND event_id = $2`,
        [endpoint, event.id, outcome, detail ?? null],
      );
      if (outcome === 'refused') {
        console.warn(`[Stripe ${endpoint}] refused ${event.type} ${event.id}: ${detail ?? ''}`);
      }
      return { status: 200, body: { received: true, outcome } };
    });
  } catch (error) {
    console.error(`[Stripe ${endpoint}] processing failed for ${event.type} ${event.id}; Stripe will retry`, error);
    return { status: 500, body: { error: 'Webhook processing failed' } };
  }
}
