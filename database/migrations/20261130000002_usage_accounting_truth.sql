-- USAGE-ACCOUNTING-01: durable, recoverable turn accounting (Soullab/Sovereign#2422).
--
-- Principle (founder, 2026-11-30): saved member turns in `conversation_turns` are the
-- source of truth for how many turns there were. `usage_daily.text_turns` is a fast
-- cache for the dignity pause only; a reconciler raises it to the truth, never lowers it.
--
-- Erasure ruling (founder, 2026-11-30): raw turns follow erasure. A separate daily
-- aggregate holds NO member id, NO anon id, NO content and NO tokens. It is written
-- once at UTC day close and never rebuilt. Small categories (< 10) are suppressed by
-- the reader (lib/limits/usageAccounting.ts), never shown exact.
--
-- Additive only: one view, one table, one trigger. No existing row is changed.
-- Order-independent: guarded on the tables it reads.

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
  IF to_regclass('public.conversation_turns') IS NULL THEN
    RAISE EXCEPTION 'usage_accounting_truth: conversation_turns is missing';
  END IF;
  IF to_regclass('public.usage_daily') IS NULL THEN
    RAISE EXCEPTION 'usage_accounting_truth: usage_daily is missing';
  END IF;
END $$;

-- Truth: member utterances saved per identity per UTC day. A view, so it stores
-- nothing and follows erasure automatically.
CREATE OR REPLACE VIEW usage_turns_truth_daily AS
SELECT
  t.user_id,
  (t.created_at AT TIME ZONE 'UTC')::date AS usage_date,
  COUNT(*)::int AS member_turns
FROM conversation_turns t
WHERE t.role = 'user'
GROUP BY t.user_id, (t.created_at AT TIME ZONE 'UTC')::date;

COMMENT ON VIEW usage_turns_truth_daily IS
  'USAGE-ACCOUNTING-01: source of truth for turn counts (saved member utterances per identity per UTC day). usage_daily.text_turns is a cache of this.';

-- Anonymous daily totals that outlive erasure. No identity column of any kind.
CREATE TABLE IF NOT EXISTS usage_daily_aggregate (
  usage_date          DATE PRIMARY KEY,
  member_turns        INTEGER NOT NULL CHECK (member_turns >= 0),
  anon_turns          INTEGER NOT NULL CHECK (anon_turns >= 0),
  unattributed_turns  INTEGER NOT NULL CHECK (unattributed_turns >= 0),
  active_members      INTEGER NOT NULL CHECK (active_members >= 0),
  active_anon         INTEGER NOT NULL CHECK (active_anon >= 0),
  written_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE usage_daily_aggregate IS
  'USAGE-ACCOUNTING-01: anonymous per-day totals, written once at UTC day close, never rebuilt. Survives member erasure by design (founder ruling 2026-11-30). No member id, anon id, content or tokens. Readers suppress categories under 10.';

-- Written once: an existing day is never rewritten.
CREATE OR REPLACE FUNCTION usage_daily_aggregate_refuse_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'usage_daily_aggregate rows are written once at day close and never rebuilt';
END $$;

DROP TRIGGER IF EXISTS usage_daily_aggregate_write_once ON usage_daily_aggregate;
CREATE TRIGGER usage_daily_aggregate_write_once
  BEFORE UPDATE ON usage_daily_aggregate
  FOR EACH ROW EXECUTE FUNCTION usage_daily_aggregate_refuse_update();

-- Post-create shape check: the aggregate must carry no identity column.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'usage_daily_aggregate'
       AND column_name IN ('member_id', 'anon_id', 'user_id', 'session_id', 'content')
  ) THEN
    RAISE EXCEPTION 'usage_daily_aggregate must not carry an identity or content column';
  END IF;
END $$;

COMMIT;
