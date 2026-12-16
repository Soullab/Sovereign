-- Dream Team workspace: Suggestions (Soullab/Sovereign#2422).
--
-- Founder approval 2026-12-16. Each workspace member may share a suggestion (a new function, a
-- change, an addition); everyone on the team sees them all. Only the founder sets a status.
-- Authors cannot edit or delete in this cut. Internal planning material only: no member
-- content beyond the author's member id and what they chose to write.
--
-- Idempotent (IF NOT EXISTS). Rollback: 20261216000001_team_suggestions_rollback.rollback.

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS team_suggestions (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id      UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  kind           TEXT NOT NULL CHECK (kind IN ('function', 'change', 'addition', 'other')),
  body           TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  status         TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'noted', 'planned', 'not_now')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status_set_at  TIMESTAMPTZ,
  status_set_by  UUID REFERENCES members(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_team_suggestions_created ON team_suggestions (created_at DESC);

COMMENT ON TABLE team_suggestions IS 'Dream Team workspace suggestions (#2422). Visible to the whole workspace; status is founder-only. Internal planning only.';

COMMIT;
