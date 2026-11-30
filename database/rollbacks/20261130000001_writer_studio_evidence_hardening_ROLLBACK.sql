-- ROLLBACK — WS-EVIDENCE-HARDENING-01
-- Restores the 20260930000001 shape of the Writer's Studio evidence tables.
-- Application code must be reverted with the corresponding PR commit first: the hardened
-- route reads source_sha / image_id / writer_studio_release_transitions.
--
-- Refuses (rather than silently discarding evidence) if any transition has been recorded
-- or any release carries a bound source_sha / image_id. Those are evidence; removing them
-- is a separate, founder-authorized act.

BEGIN;

SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
  IF to_regclass('writer_studio_release_transitions') IS NOT NULL
     AND EXISTS (SELECT 1 FROM writer_studio_release_transitions) THEN
    RAISE EXCEPTION 'rollback refused: writer_studio_release_transitions holds evidence';
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'writer_studio_releases' AND column_name = 'source_sha'
  ) AND EXISTS (
    SELECT 1 FROM writer_studio_releases WHERE source_sha IS NOT NULL OR image_id IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'rollback refused: writer_studio_releases holds bound identities';
  END IF;
END;
$$;

DROP TRIGGER IF EXISTS writer_studio_releases_identity_guard ON writer_studio_releases;
DROP TRIGGER IF EXISTS writer_studio_releases_no_delete ON writer_studio_releases;
DROP TRIGGER IF EXISTS writer_studio_release_evidence_append_only ON writer_studio_release_evidence;
DROP TRIGGER IF EXISTS writer_studio_metric_snapshots_append_only ON writer_studio_metric_snapshots;
DROP TABLE IF EXISTS writer_studio_release_transitions;
DROP FUNCTION IF EXISTS writer_studio_release_identity_guard();
DROP FUNCTION IF EXISTS writer_studio_refuse_mutation();

ALTER TABLE writer_studio_release_evidence
  DROP CONSTRAINT IF EXISTS writer_studio_release_evidence_release_key_fkey;
ALTER TABLE writer_studio_release_evidence
  ADD CONSTRAINT writer_studio_release_evidence_release_key_fkey
    FOREIGN KEY (release_key) REFERENCES writer_studio_releases(release_key) ON DELETE CASCADE;

ALTER TABLE writer_studio_metric_snapshots
  DROP CONSTRAINT IF EXISTS writer_studio_metric_snapshots_release_key_fkey;
ALTER TABLE writer_studio_metric_snapshots
  ADD CONSTRAINT writer_studio_metric_snapshots_release_key_fkey
    FOREIGN KEY (release_key) REFERENCES writer_studio_releases(release_key) ON DELETE CASCADE;

ALTER TABLE writer_studio_releases
  DROP CONSTRAINT IF EXISTS writer_studio_releases_candidate_is_source_prefix,
  DROP CONSTRAINT IF EXISTS writer_studio_releases_image_id_format,
  DROP CONSTRAINT IF EXISTS writer_studio_releases_source_sha_format,
  DROP COLUMN IF EXISTS image_id,
  DROP COLUMN IF EXISTS source_sha;

COMMENT ON TABLE writer_studio_release_evidence IS
  'Append-only gate evidence for Writer''s Studio releases; payloads must remain structural and content-free.';
COMMENT ON TABLE writer_studio_metric_snapshots IS
  'Aggregated Writer''s Studio stewardship metrics; no raw manuscript/source/prompt content.';

COMMIT;
