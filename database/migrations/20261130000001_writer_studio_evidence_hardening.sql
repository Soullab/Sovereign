-- WS-EVIDENCE-HARDENING-01 (WRITERS-STUDIO-STEWARDSHIP-01)
-- Makes the Writer's Studio release-evidence ledger trustworthy before it holds data.
--   D1  release identity: full 40-hex source SHA + local image ID
--   D3  append-only enforced in the database, not by convention
--       evidence can no longer be erased by deleting its release
--       every status change is recorded in an append-only transitions ledger
-- Additive. Witnessed 2026-11-30: all three evidence tables held 0 rows in production,
-- so no existing data is reinterpreted. Structural metadata only; no member content.
-- Deliberately NOT listed in required_migrations.txt: if this has not run, only the
-- admin stewardship page fails to read; the application still boots.
-- Rollback: database/rollbacks/20261130000001_writer_studio_evidence_hardening_ROLLBACK.sql

BEGIN;

SET LOCAL lock_timeout = '5s';

-- ── D1: release identity ────────────────────────────────────────────────
ALTER TABLE writer_studio_releases
  ADD COLUMN IF NOT EXISTS source_sha TEXT,
  ADD COLUMN IF NOT EXISTS image_id TEXT;

ALTER TABLE writer_studio_releases
  DROP CONSTRAINT IF EXISTS writer_studio_releases_source_sha_format,
  DROP CONSTRAINT IF EXISTS writer_studio_releases_image_id_format,
  DROP CONSTRAINT IF EXISTS writer_studio_releases_candidate_is_source_prefix;

ALTER TABLE writer_studio_releases
  ADD CONSTRAINT writer_studio_releases_source_sha_format
    CHECK (source_sha IS NULL OR source_sha ~ '^[0-9a-f]{40}$'),
  ADD CONSTRAINT writer_studio_releases_image_id_format
    CHECK (image_id IS NULL OR image_id ~ '^sha256:[0-9a-f]{64}$'),
  ADD CONSTRAINT writer_studio_releases_candidate_is_source_prefix
    CHECK (source_sha IS NULL OR left(source_sha, length(candidate_sha)) = candidate_sha);

-- ── D3: deleting a release must never erase its evidence ────────────────
ALTER TABLE writer_studio_release_evidence
  DROP CONSTRAINT IF EXISTS writer_studio_release_evidence_release_key_fkey;
ALTER TABLE writer_studio_release_evidence
  ADD CONSTRAINT writer_studio_release_evidence_release_key_fkey
    FOREIGN KEY (release_key) REFERENCES writer_studio_releases(release_key) ON DELETE RESTRICT;

ALTER TABLE writer_studio_metric_snapshots
  DROP CONSTRAINT IF EXISTS writer_studio_metric_snapshots_release_key_fkey;
ALTER TABLE writer_studio_metric_snapshots
  ADD CONSTRAINT writer_studio_metric_snapshots_release_key_fkey
    FOREIGN KEY (release_key) REFERENCES writer_studio_releases(release_key) ON DELETE RESTRICT;

-- ── D3: transitions ledger ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS writer_studio_release_transitions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  release_key TEXT NOT NULL REFERENCES writer_studio_releases(release_key) ON DELETE RESTRICT,
  from_status TEXT NOT NULL,
  to_status TEXT NOT NULL,
  requirements JSONB NOT NULL DEFAULT '{}'::jsonb,
  actor TEXT NOT NULL,
  at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_writer_studio_release_transitions_release_time
  ON writer_studio_release_transitions (release_key, at DESC);

-- ── D3: append-only enforcement ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION writer_studio_refuse_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'writer_studio_append_only: % on % is refused', TG_OP, TG_TABLE_NAME
    USING ERRCODE = 'check_violation';
END;
$$;

DROP TRIGGER IF EXISTS writer_studio_release_evidence_append_only ON writer_studio_release_evidence;
CREATE TRIGGER writer_studio_release_evidence_append_only
  BEFORE UPDATE OR DELETE ON writer_studio_release_evidence
  FOR EACH ROW EXECUTE FUNCTION writer_studio_refuse_mutation();

DROP TRIGGER IF EXISTS writer_studio_metric_snapshots_append_only ON writer_studio_metric_snapshots;
CREATE TRIGGER writer_studio_metric_snapshots_append_only
  BEFORE UPDATE OR DELETE ON writer_studio_metric_snapshots
  FOR EACH ROW EXECUTE FUNCTION writer_studio_refuse_mutation();

DROP TRIGGER IF EXISTS writer_studio_release_transitions_append_only ON writer_studio_release_transitions;
CREATE TRIGGER writer_studio_release_transitions_append_only
  BEFORE UPDATE OR DELETE ON writer_studio_release_transitions
  FOR EACH ROW EXECUTE FUNCTION writer_studio_refuse_mutation();

DROP TRIGGER IF EXISTS writer_studio_releases_no_delete ON writer_studio_releases;
CREATE TRIGGER writer_studio_releases_no_delete
  BEFORE DELETE ON writer_studio_releases
  FOR EACH ROW EXECUTE FUNCTION writer_studio_refuse_mutation();

-- Release identity is immutable; image_id may only be bound once (NULL → value).
CREATE OR REPLACE FUNCTION writer_studio_release_identity_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.release_key IS DISTINCT FROM OLD.release_key
     OR NEW.candidate_sha IS DISTINCT FROM OLD.candidate_sha
     OR NEW.canonical_parent_sha IS DISTINCT FROM OLD.canonical_parent_sha
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR (OLD.source_sha IS NOT NULL AND NEW.source_sha IS DISTINCT FROM OLD.source_sha)
     OR (OLD.image_id IS NOT NULL AND NEW.image_id IS DISTINCT FROM OLD.image_id) THEN
    RAISE EXCEPTION 'writer_studio_release_identity_immutable: % may not change its identity', OLD.release_key
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS writer_studio_releases_identity_guard ON writer_studio_releases;
CREATE TRIGGER writer_studio_releases_identity_guard
  BEFORE UPDATE ON writer_studio_releases
  FOR EACH ROW EXECUTE FUNCTION writer_studio_release_identity_guard();

COMMENT ON TABLE writer_studio_release_transitions IS
  'Append-only record of every Writer''s Studio release status change: who, from, to, and on which requirements.';
COMMENT ON TABLE writer_studio_release_evidence IS
  'Append-only (trigger-enforced) gate evidence for Writer''s Studio releases; payloads must remain structural and content-free.';
COMMENT ON TABLE writer_studio_metric_snapshots IS
  'Append-only (trigger-enforced) aggregated Writer''s Studio stewardship metrics; no raw manuscript/source/prompt content.';

COMMIT;
