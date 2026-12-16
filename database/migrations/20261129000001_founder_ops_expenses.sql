-- MAIA Ops: founder expense ledger
-- Purpose: record what Soullab pays for (subscriptions, AI usage, hosting, software)
--          so the founder can see monthly totals, recurring costs and failed payments.
-- Part of: /founder/* operational command center (founder-only, see lib/founder/founderAuth)
--
-- Data rules:
--   * Business costs only. No member data, no member ids, no conversation content.
--   * Never store card numbers, bank details or payment credentials. `reference` holds an
--     invoice or receipt number at most.
--   * Amounts are integer cents to keep arithmetic exact.
-- Requires 20260407200001_founder_ops_tables.sql (ops_activity_log, update_updated_at_column).

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS ops_expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  incurred_on DATE NOT NULL,
  vendor TEXT NOT NULL CHECK (length(trim(vendor)) BETWEEN 1 AND 120),
  description TEXT CHECK (description IS NULL OR length(description) <= 500),
  category TEXT NOT NULL DEFAULT 'other'
    CHECK (category IN ('ai_subscription','ai_api','hosting','software','domains','app_store','services','other')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
  recurrence TEXT NOT NULL DEFAULT 'one_off'
    CHECK (recurrence IN ('one_off','monthly','yearly')),
  status TEXT NOT NULL DEFAULT 'paid'
    CHECK (status IN ('paid','failed','refunded','expected')),
  source TEXT CHECK (source IS NULL OR length(source) <= 200),
  reference TEXT CHECK (reference IS NULL OR length(reference) <= 120),
  metadata JSONB DEFAULT '{}',
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ops_expenses_incurred ON ops_expenses(incurred_on DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_ops_expenses_category ON ops_expenses(category) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_ops_expenses_status ON ops_expenses(status) WHERE deleted_at IS NULL AND status <> 'paid';

DROP TRIGGER IF EXISTS ops_expenses_updated_at ON ops_expenses;
CREATE TRIGGER ops_expenses_updated_at
  BEFORE UPDATE ON ops_expenses
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Let the existing ops audit trail record expense changes too.
ALTER TABLE ops_activity_log DROP CONSTRAINT IF EXISTS ops_activity_log_entity_type_check;
ALTER TABLE ops_activity_log ADD CONSTRAINT ops_activity_log_entity_type_check
  CHECK (entity_type IN ('task','contact','content','expense'));

COMMIT;
