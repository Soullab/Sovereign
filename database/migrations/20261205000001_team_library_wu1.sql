-- Team Library — WU-1 foundation ("founder vault, no team, no MAIA").
--
-- Owner record: SOULLAB-MARKETING-01 (Soullab/Sovereign#2422). Founder rulings 2026-12-05:
--   Q1 name "Team Library" (distinct from the member-facing MAIA Knowledge Field canon),
--   Q2 separate tables (no organizational rows in library_sources),
--   Q3 a least-privilege team role (arrives in WU-2; WU-1 is founder-only).
--
-- Constitutional boundary: these tables hold the founder's organizational documents. They
-- are never read by global Library retrieval (lib/library/*), member MAIA, Sanctuary,
-- practitioner, client or encounter paths. There is deliberately NO team_id here: in WU-1
-- only a founder session can reach any row. Scoping arrives with the team role in WU-2.
--
-- Provenance: originals are content-addressed (checksum) and write-once; the identity
-- columns of a source cannot be updated (trigger below); every import, refusal and
-- authority change is in an append-only event log.
--
-- Idempotent + self-protecting. Safe to re-run. One transaction (the file's own BEGIN/COMMIT,
-- per the migration lock-timeout law); any failure leaves nothing behind.
-- Rollback: 20261205000001_team_library_wu1_rollback.rollback (refuses while sources exist).

BEGIN;
SET LOCAL lock_timeout = '5s';

-- ── Prerequisite guards ─────────────────────────────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables
                 WHERE table_schema = 'public' AND table_name = 'members') THEN
    RAISE EXCEPTION 'Team Library WU-1: prerequisite table "members" missing; refusing to create FKs into it';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') THEN
    RAISE EXCEPTION 'Team Library WU-1: prerequisite extension "vector" missing';
  END IF;
END $$;

-- ── team_library_sources — one row per distinct original (by SHA-256) ────────
CREATE TABLE IF NOT EXISTS team_library_sources (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title               TEXT NOT NULL,
  original_filename   TEXT NOT NULL,
  mime                TEXT,
  byte_size           INTEGER NOT NULL CHECK (byte_size >= 0),
  checksum            TEXT NOT NULL UNIQUE CHECK (checksum ~ '^[0-9a-f]{64}$'), -- SHA-256 of original bytes
  storage_key         TEXT NOT NULL UNIQUE,                                     -- content-addressed, write-once
  extraction_status   TEXT NOT NULL DEFAULT 'pending'
                        CHECK (extraction_status IN ('pending','extracted','failed','unsupported')),
  extraction_notice   TEXT,                                                     -- e.g. scanned PDF, no text layer
  authority_state     TEXT NOT NULL DEFAULT 'working'
                        CHECK (authority_state IN ('foundational','current','working','exploratory','historical','superseded')),
  superseded_by_id    UUID REFERENCES team_library_sources(id),
  authority_set_by    UUID REFERENCES members(id),
  authority_set_at    TIMESTAMPTZ,
  uploaded_by         UUID NOT NULL REFERENCES members(id),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- A superseded source must name what replaced it, and never itself.
  CONSTRAINT team_library_superseded_needs_successor CHECK (
    (authority_state = 'superseded') = (superseded_by_id IS NOT NULL)
  ),
  CONSTRAINT team_library_not_self_superseded CHECK (superseded_by_id IS DISTINCT FROM id)
);
CREATE INDEX IF NOT EXISTS idx_team_library_sources_state   ON team_library_sources (authority_state);
CREATE INDEX IF NOT EXISTS idx_team_library_sources_created ON team_library_sources (created_at DESC);

-- Identity columns are write-once: the original a row describes can never be swapped.
CREATE OR REPLACE FUNCTION team_library_sources_identity_write_once() RETURNS trigger AS $$
BEGIN
  IF NEW.checksum IS DISTINCT FROM OLD.checksum
     OR NEW.storage_key IS DISTINCT FROM OLD.storage_key
     OR NEW.original_filename IS DISTINCT FROM OLD.original_filename
     OR NEW.byte_size IS DISTINCT FROM OLD.byte_size
     OR NEW.uploaded_by IS DISTINCT FROM OLD.uploaded_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'team_library_sources identity columns are write-once';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS team_library_sources_identity_guard ON team_library_sources;
CREATE TRIGGER team_library_sources_identity_guard
  BEFORE UPDATE ON team_library_sources
  FOR EACH ROW EXECUTE FUNCTION team_library_sources_identity_write_once();

-- ── team_library_chunks — extracted text, searchable locally ────────────────
CREATE TABLE IF NOT EXISTS team_library_chunks (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id    UUID NOT NULL REFERENCES team_library_sources(id) ON DELETE CASCADE,
  chunk_index  INTEGER NOT NULL CHECK (chunk_index >= 0),
  content      TEXT NOT NULL,
  anchor       TEXT,                                          -- page/section, for later citation
  content_tsv  TSVECTOR GENERATED ALWAYS AS (to_tsvector('english', content)) STORED,
  embedding    VECTOR(768),                                   -- local nomic-embed-text; NULL if Ollama was unavailable
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (source_id, chunk_index)
);
CREATE INDEX IF NOT EXISTS idx_team_library_chunks_source ON team_library_chunks (source_id);
CREATE INDEX IF NOT EXISTS idx_team_library_chunks_tsv    ON team_library_chunks USING GIN (content_tsv);

-- ── team_library_events — append-only audit ─────────────────────────────────
CREATE TABLE IF NOT EXISTS team_library_events (
  id          BIGSERIAL PRIMARY KEY,
  source_id   UUID REFERENCES team_library_sources(id) ON DELETE SET NULL,
  member_id   UUID NOT NULL REFERENCES members(id),
  action      TEXT NOT NULL CHECK (action IN ('import','duplicate_refused','authority_set','read')),
  detail      JSONB NOT NULL DEFAULT '{}'::jsonb,
  at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_team_library_events_source ON team_library_events (source_id);
CREATE INDEX IF NOT EXISTS idx_team_library_events_at     ON team_library_events (at DESC);

CREATE OR REPLACE FUNCTION team_library_events_refuse_change() RETURNS trigger AS $$
BEGIN
  -- ON DELETE SET NULL from a source deletion is the only permitted update.
  IF TG_OP = 'UPDATE'
     AND NEW.source_id IS NULL AND OLD.source_id IS NOT NULL
     AND NEW.member_id = OLD.member_id AND NEW.action = OLD.action
     AND NEW.detail = OLD.detail AND NEW.at = OLD.at THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'team_library_events is append-only';
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS team_library_events_append_only ON team_library_events;
CREATE TRIGGER team_library_events_append_only
  BEFORE UPDATE OR DELETE ON team_library_events
  FOR EACH ROW EXECUTE FUNCTION team_library_events_refuse_change();

-- ── Post-create shape check ─────────────────────────────────────────────────
DO $$
BEGIN
  IF (SELECT COUNT(*) FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name IN ('team_library_sources','team_library_chunks','team_library_events')) <> 3 THEN
    RAISE EXCEPTION 'Team Library WU-1: shape check failed (expected 3 tables)';
  END IF;
END $$;

COMMIT;
