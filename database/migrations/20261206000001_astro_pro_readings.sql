-- ================================================
-- ASTROLOGY PRO: THE ASTROLOGER'S READING (READING-DESK-01)
-- Migration: 20261206000001_astro_pro_readings.sql
--
-- The reading an astrologer writes about one chart in the Pro studio: their
-- own words, chart facts they chose to insert, and passages they chose to add
-- from a MAIA answer (always marked as MAIA's). One reading per owner per
-- chart. The chart is either one of the owner's saved charts or, when
-- saved_chart_id is NULL, the astrologer's own chart.
--
-- FOUNDER RULINGS 2026-12-06 (owner issue #1893):
--   R1  "No persistence of member notes" is reopened for the astrologer's
--       reading ONLY. "My notes" in the Pro preview stays as it was: unsaved.
--   R2  Stored by the practitioner_client_notes doctrine, in its own table:
--       encrypted from birth, no plaintext column, no visibility column,
--       owner-private, erased with the chart or the member. This decides
--       NOTHING about which registry is the client of record: there is
--       deliberately no link to practitioner_clients or studio_people.
--   R3  Class A plus B; a security review follows the build.
--
-- ENCRYPTED FROM BIRTH. Free text about an identified person is PHI by
-- default (docs/security/free-text-phi-doctrine.md). This table is new and has
-- no legacy rows, so there is deliberately NO plaintext content column and no
-- Stage A dual-write. The whole reading document (blocks, evidence labels,
-- MAIA passages) is one ciphertext.
--
-- SCOPE DECISIONS DELIBERATELY NOT MODELLED:
--   * No `visibility` column. A reading is owner-private, full stop. Client
--     delivery or sharing is not built and has not been ruled.
--   * No link to MAIA memory, Writer's Studio or any export.
--   * No plaintext title, summary, search column or hash of the content.
--   * No link to practitioner_clients or studio_people (see R2).
--
-- ERASURE: the saved_chart_id and owner_member_id foreign keys both cascade,
-- so deleting a saved chart deletes its reading, and deleting the member
-- deletes every reading they own, in the same statement.
-- ================================================
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS astro_pro_readings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

  owner_member_id uuid NOT NULL REFERENCES members(id) ON DELETE CASCADE,

  -- NULL means the astrologer's own chart.
  saved_chart_id uuid NULL REFERENCES astrology_pro_saved_charts(id) ON DELETE CASCADE,

  -- PHI: ciphertext only. AAD is bound to
  -- (table, column, rowId, ownerId=owner_member_id) by the accessor.
  content_enc text NOT NULL,
  content_enc_meta jsonb NOT NULL,

  -- Optimistic concurrency token: a save must name the version it read.
  version integer NOT NULL DEFAULT 1,

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Exactly one reading per (owner, chart) ...
CREATE UNIQUE INDEX IF NOT EXISTS uq_astro_pro_readings_owner_chart
  ON astro_pro_readings (owner_member_id, saved_chart_id)
  WHERE saved_chart_id IS NOT NULL;

-- ... and exactly one for the astrologer's own chart (NULLs are distinct to a
-- plain unique index, so the own-chart reading needs its own partial index).
CREATE UNIQUE INDEX IF NOT EXISTS uq_astro_pro_readings_owner_own
  ON astro_pro_readings (owner_member_id)
  WHERE saved_chart_id IS NULL;

COMMENT ON TABLE astro_pro_readings IS
  'The astrologer''s own reading of one chart (Pro studio). PHI-encrypted at rest with no plaintext column. Owner-private: no sharing, no visibility column, never read by MAIA, no link to practitioner_clients or studio_people. Erased with the chart or the member (ON DELETE CASCADE).';

COMMENT ON COLUMN astro_pro_readings.content_enc IS
  'AES-256-GCM ciphertext of the reading document (JSON: blocks of astrologer text, chart evidence, and passages marked as from MAIA). There is no plaintext sibling column by design; see docs/security/free-text-phi-doctrine.md.';

COMMENT ON COLUMN astro_pro_readings.content_enc_meta IS
  'Encryption metadata (iv, tag, kid, v, encrypted_at) required to decrypt content_enc.';

COMMENT ON COLUMN astro_pro_readings.owner_member_id IS
  'Author and owner. Server-derived from the session; never accepted from a request body or query parameter.';

COMMENT ON COLUMN astro_pro_readings.saved_chart_id IS
  'The owner''s saved chart this reading is about; NULL means the astrologer''s own chart. Ownership of the chart is checked by the store before any write.';

COMMENT ON COLUMN astro_pro_readings.version IS
  'Optimistic concurrency token. A save names the version it read; a mismatch is refused, never merged.';

COMMIT;
