-- Team Library pilot — contributors, one founder-declared shared collection, image review
-- copies, withdrawal and duplicate suggestions (MKA-10, owner record #1819; Team Library
-- origin #2422).
--
-- Founder rulings 2026-12-07:
--   F-A  named admin_support people may contribute, one at a time, into a collection the
--        founder declares. "Founder alone imports" holds everywhere else.
--   F-B  images exist here only as re-encoded, metadata-stripped review copies, with the
--        contributor's description. Originals never reach this server.
--   F-C  scoped #1972 lift: MAIA may read a collection the founder marks maia_readable, only
--        in the founder's own conversation, through the governed path. (Wiring waits on D-3.)
--   B6   (2026-12-16, "Everything, now") team members may ask MAIA about collections the
--        founder scopes to the team. reader_scope: 'founder' (default) or 'team', set by the
--        founder only. A team asker never reaches a founder-scoped collection.
--   ORIGIN (2026-12-16, Kelly "yes"): each source may say where it came from (e.g. "AIN
--        Obsidian vault"), so the team and MAIA can see who brought what in, and from where.
--   D1   pilot build authorized (local, fictional data); D2 local non-model duplicate
--        suggestions, founder approves every change.
--
-- Collections are plural from day one (MKA-10 R3.2): the pilot simply has one row. Human
-- reading is unchanged: the founder and admin_support read the whole Team Library (ruling
-- 2026-12-05). Collection membership grants CONTRIBUTION only; narrowing reading to
-- collection audiences is a separate founder decision.
--
-- Idempotent + self-protecting. One transaction. Depends on 20261205000001 (guarded).
-- Rollback: 20261208000001_team_library_pilot_rollback.rollback.

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
  IF to_regclass('public.team_library_sources') IS NULL
     OR to_regclass('public.team_library_events') IS NULL THEN
    RAISE EXCEPTION 'Team Library pilot: prerequisite 20261205000001_team_library_wu1 not applied';
  END IF;
END $$;

-- ── Sources: kind, description, text fingerprint, injection flags ───────────
ALTER TABLE team_library_sources
  ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'document',
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS text_fingerprint TEXT,
  ADD COLUMN IF NOT EXISTS injection_flags TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS injection_cleared_by UUID REFERENCES members(id),
  ADD COLUMN IF NOT EXISTS injection_cleared_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'team_library_sources_kind_check') THEN
    ALTER TABLE team_library_sources
      ADD CONSTRAINT team_library_sources_kind_check CHECK (kind IN ('document', 'image_review_copy'));
  END IF;
  -- A review copy is only ever stored with the contributor's own words about it.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'team_library_image_needs_description') THEN
    ALTER TABLE team_library_sources
      ADD CONSTRAINT team_library_image_needs_description
      CHECK (kind <> 'image_review_copy' OR (description IS NOT NULL AND length(btrim(description)) > 0));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'team_library_fingerprint_shape') THEN
    ALTER TABLE team_library_sources
      ADD CONSTRAINT team_library_fingerprint_shape CHECK (text_fingerprint IS NULL OR text_fingerprint ~ '^[0-9a-f]{64}$');
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_team_library_sources_fingerprint ON team_library_sources (text_fingerprint);

-- kind joins the write-once identity columns.
CREATE OR REPLACE FUNCTION team_library_sources_identity_write_once() RETURNS trigger AS $$
BEGIN
  IF NEW.checksum IS DISTINCT FROM OLD.checksum
     OR NEW.storage_key IS DISTINCT FROM OLD.storage_key
     OR NEW.original_filename IS DISTINCT FROM OLD.original_filename
     OR NEW.byte_size IS DISTINCT FROM OLD.byte_size
     OR NEW.uploaded_by IS DISTINCT FROM OLD.uploaded_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.kind IS DISTINCT FROM OLD.kind THEN
    RAISE EXCEPTION 'team_library_sources identity columns are write-once';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- ── Collections (plural; the pilot has one) ─────────────────────────────────
CREATE TABLE IF NOT EXISTS team_library_collections (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name                   TEXT NOT NULL UNIQUE CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  maia_readable          BOOLEAN NOT NULL DEFAULT FALSE,   -- F-C: set by the founder only
  maia_readable_set_by   UUID REFERENCES members(id),
  maia_readable_set_at   TIMESTAMPTZ,
  created_by             UUID NOT NULL REFERENCES members(id),
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Provenance: where a source came from, in the uploader's words. Optional, one line.
ALTER TABLE team_library_sources ADD COLUMN IF NOT EXISTS origin TEXT;
ALTER TABLE team_library_sources DROP CONSTRAINT IF EXISTS team_library_origin_shape;
ALTER TABLE team_library_sources ADD CONSTRAINT team_library_origin_shape
  CHECK (origin IS NULL OR (length(origin) BETWEEN 1 AND 200 AND position(E'\n' IN origin) = 0));

-- B6: who MAIA may read a collection for. Added separately so a database that already has
-- the table gains the columns too. Every existing collection stays 'founder'.
ALTER TABLE team_library_collections
  ADD COLUMN IF NOT EXISTS reader_scope        TEXT NOT NULL DEFAULT 'founder',
  ADD COLUMN IF NOT EXISTS reader_scope_set_by UUID REFERENCES members(id),
  ADD COLUMN IF NOT EXISTS reader_scope_set_at TIMESTAMPTZ;
ALTER TABLE team_library_collections DROP CONSTRAINT IF EXISTS team_library_collections_reader_scope_check;
ALTER TABLE team_library_collections ADD CONSTRAINT team_library_collections_reader_scope_check
  CHECK (reader_scope IN ('founder', 'team'));

-- Who may contribute into a collection. One row per named person (F-A, F3).
CREATE TABLE IF NOT EXISTS team_library_collection_members (
  collection_id  UUID NOT NULL REFERENCES team_library_collections(id) ON DELETE CASCADE,
  member_id      UUID NOT NULL REFERENCES members(id),
  role           TEXT NOT NULL DEFAULT 'contributor' CHECK (role IN ('contributor')),
  added_by       UUID NOT NULL REFERENCES members(id),
  added_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (collection_id, member_id)
);

CREATE TABLE IF NOT EXISTS team_library_collection_items (
  collection_id  UUID NOT NULL REFERENCES team_library_collections(id) ON DELETE CASCADE,
  source_id      UUID NOT NULL REFERENCES team_library_sources(id) ON DELETE CASCADE,
  added_by       UUID NOT NULL REFERENCES members(id),
  added_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (collection_id, source_id)
);
CREATE INDEX IF NOT EXISTS idx_team_library_collection_items_source ON team_library_collection_items (source_id);

-- ── Events: the pilot's acts ────────────────────────────────────────────────
ALTER TABLE team_library_events DROP CONSTRAINT IF EXISTS team_library_events_action_check;
ALTER TABLE team_library_events ADD CONSTRAINT team_library_events_action_check CHECK (action IN (
  'import', 'duplicate_refused', 'authority_set', 'read',
  'contribute', 'refused', 'withdraw', 'search',
  'collection_create', 'contributor_added', 'contributor_removed', 'maia_readable_set',
  'injection_cleared', 'reader_scope_set'
));

-- ── Post-change shape check ─────────────────────────────────────────────────
DO $$
BEGIN
  IF (SELECT COUNT(*) FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name IN ('team_library_collections','team_library_collection_members','team_library_collection_items')) <> 3
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns
                    WHERE table_name = 'team_library_sources' AND column_name = 'text_fingerprint')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns
                    WHERE table_name = 'team_library_collections' AND column_name = 'reader_scope') THEN
    RAISE EXCEPTION 'Team Library pilot: shape check failed';
  END IF;
END $$;

COMMIT;
