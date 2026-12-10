-- #1819 / GHSA-4x75-4w7h-7966 — server-held payment authority.
--
-- Additive only. No existing table or row is altered.
--
-- stripe_checkout_intents: every Checkout Session this server creates, bound
--   to the identity that was verified at creation time. Webhooks grant
--   entitlements only through an intent, never through Stripe metadata.
-- stripe_webhook_events: durable ledger, so each Stripe event is applied
--   exactly once and failures are retried instead of silently dropped.

CREATE TABLE IF NOT EXISTS stripe_checkout_intents (
  stripe_session_id  TEXT PRIMARY KEY,
  kind               TEXT NOT NULL CHECK (kind IN ('membership', 'patron', 'practitioner_client')),
  member_id          UUID REFERENCES members(id) ON DELETE SET NULL,
  client_id          UUID,
  practitioner_id    UUID,
  tier               TEXT NOT NULL,
  billing_interval   TEXT NOT NULL,
  amount_cents       INTEGER NOT NULL CHECK (amount_cents > 0),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at       TIMESTAMPTZ,
  -- No "membership needs member_id" CHECK: with ON DELETE SET NULL it would
  -- block member erasure. The route always writes it; the webhook refuses an
  -- intent whose member is gone.
  CONSTRAINT practitioner_intent_has_client
    CHECK (kind <> 'practitioner_client' OR (client_id IS NOT NULL AND practitioner_id IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_stripe_checkout_intents_member
  ON stripe_checkout_intents (member_id) WHERE member_id IS NOT NULL;

-- One Stripe customer / subscription belongs to at most one member. Production
-- had 0 duplicates on 2026-12-10 (read-only check), so these build cleanly.
CREATE UNIQUE INDEX IF NOT EXISTS uq_members_stripe_customer_id
  ON members (stripe_customer_id) WHERE stripe_customer_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_members_stripe_subscription_id
  ON members (stripe_subscription_id) WHERE stripe_subscription_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS stripe_webhook_events (
  event_id      TEXT NOT NULL,
  endpoint      TEXT NOT NULL CHECK (endpoint IN ('platform', 'connect')),
  event_type    TEXT NOT NULL,
  received_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at  TIMESTAMPTZ,
  outcome       TEXT CHECK (outcome IN ('applied', 'refused', 'ignored')),
  detail        TEXT,
  PRIMARY KEY (endpoint, event_id)
);
