-- MKT-CC-04: creative drafts in the marketing workspace (Soullab/Sovereign#2422).
--
-- Founder ruling, 2026-12-05 ("New Soullab table"): the team's draft texts live in Soullab's own
-- database, attributable and versioned. Internal planning material only: no member content, no
-- member data beyond the author's member id.
--
-- Four tables:
--   marketing_drafts          one row per piece of creative work, with its standing
--   marketing_draft_versions  every body text ever saved (append-only)
--   marketing_draft_comments  review comments (append-only)
--   marketing_draft_events    who changed what standing, and when (append-only)
--
-- Publication is NOT a status. "Approved as drafted" is the end of creative review.
-- "Authorized to publish" is a separate founder-only record on the draft (who, when, channel),
-- cleared whenever the text changes. Nothing in Soullab sends or posts these drafts.
--
-- Idempotent (IF NOT EXISTS). Rollback: 20261205000006_marketing_drafts_rollback.rollback.

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS marketing_drafts (
  id                         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title                      TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  kind                       TEXT NOT NULL CHECK (kind IN ('concept', 'essay', 'story', 'newsletter', 'invitation', 'campaign_asset')),
  status                     TEXT NOT NULL DEFAULT 'concept'
                               CHECK (status IN ('concept', 'drafting', 'in_review', 'approved')),
  roadmap_task_id            TEXT CHECK (roadmap_task_id IS NULL OR char_length(roadmap_task_id) <= 120),
  sources                    TEXT NOT NULL DEFAULT '' CHECK (char_length(sources) <= 4000),
  current_version            INTEGER NOT NULL DEFAULT 1 CHECK (current_version >= 1),
  created_by                 UUID NOT NULL REFERENCES members(id),
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  publication_authorized_by  UUID REFERENCES members(id),
  publication_authorized_at  TIMESTAMPTZ,
  publication_channel        TEXT CHECK (publication_channel IS NULL OR char_length(publication_channel) BETWEEN 1 AND 200),
  -- Authorization is all-or-nothing, and only for approved work.
  CONSTRAINT marketing_drafts_authorization_whole CHECK (
    (publication_authorized_by IS NULL AND publication_authorized_at IS NULL AND publication_channel IS NULL)
    OR (publication_authorized_by IS NOT NULL AND publication_authorized_at IS NOT NULL AND publication_channel IS NOT NULL
        AND status = 'approved')
  )
);

CREATE INDEX IF NOT EXISTS idx_marketing_drafts_updated ON marketing_drafts (updated_at DESC);

CREATE TABLE IF NOT EXISTS marketing_draft_versions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  draft_id    UUID NOT NULL REFERENCES marketing_drafts(id) ON DELETE RESTRICT,
  version     INTEGER NOT NULL CHECK (version >= 1),
  body        TEXT NOT NULL CHECK (char_length(body) <= 50000),
  note        TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  author_id   UUID NOT NULL REFERENCES members(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT marketing_draft_versions_unique UNIQUE (draft_id, version)
);

CREATE TABLE IF NOT EXISTS marketing_draft_comments (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  draft_id    UUID NOT NULL REFERENCES marketing_drafts(id) ON DELETE RESTRICT,
  version     INTEGER NOT NULL CHECK (version >= 1),
  body        TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  author_id   UUID NOT NULL REFERENCES members(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_marketing_draft_comments_draft ON marketing_draft_comments (draft_id, created_at);

CREATE TABLE IF NOT EXISTS marketing_draft_events (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  draft_id    UUID NOT NULL REFERENCES marketing_drafts(id) ON DELETE RESTRICT,
  action      TEXT NOT NULL CHECK (action IN ('created', 'revised', 'details', 'status', 'authorized', 'authorization_withdrawn', 'authorization_cleared')),
  actor_id    UUID NOT NULL REFERENCES members(id),
  actor_role  TEXT NOT NULL,
  detail      JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_marketing_draft_events_draft ON marketing_draft_events (draft_id, created_at);

COMMENT ON TABLE marketing_drafts IS 'MKT-CC-04 creative drafts (#2422). Internal planning only. Publication authorization is founder-only and cleared on any text change; nothing here sends or posts.';
COMMENT ON TABLE marketing_draft_versions IS 'Every saved body of a marketing draft. Append-only.';
COMMENT ON TABLE marketing_draft_comments IS 'Review comments on a marketing draft. Append-only.';
COMMENT ON TABLE marketing_draft_events IS 'Standing changes on a marketing draft: who, role, what. Append-only; holds no draft text.';

COMMIT;
