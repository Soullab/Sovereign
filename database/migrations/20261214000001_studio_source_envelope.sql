-- Writer's Studio Sources: an encrypted original for each upload (local branch; not applied in production).
--
-- A row with source_envelope holds only the wrapped key and cipher metadata; its original lives as ciphertext in the
-- vault under studio-sources/. The constraint keeps the two shapes apart: an encrypted row may only point into that
-- namespace, and a row pointing there must carry its envelope. Legacy (founder workbench) rows are unchanged.

ALTER TABLE workbench_uploads ADD COLUMN IF NOT EXISTS source_envelope JSONB;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'workbench_uploads_envelope_ref_ck'
  ) THEN
    ALTER TABLE workbench_uploads ADD CONSTRAINT workbench_uploads_envelope_ref_ck CHECK (
      (source_envelope IS NULL AND storage_path NOT LIKE 'studio-sources/%')
      OR (source_envelope IS NOT NULL AND storage_path LIKE 'studio-sources/%' AND sanctuary = FALSE
          AND transcription_draft IS NULL)
    );
  END IF;
END $$;
