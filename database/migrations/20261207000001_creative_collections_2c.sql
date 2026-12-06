-- Creative Collections — slice 2C (Creative Field, Soullab/Sovereign#2417).
--
-- Founder rulings 2026-12-06: originals live in the vault, never permanently on production;
-- D1 originals are sealed in the browser to the vault key, so production holds only ciphertext
-- it cannot open; D2 review copies are app-encrypted, authenticated, revocable and expiring;
-- D3 vault plus a versioned backup; D4 access through the existing admin roles, no new access
-- system; worker limits accepted in #1913.
--
-- Separation: organizational creative work only. These tables never reference media_assets,
-- the Team Library, member conversations or anything Sanctuary touches. No filename, caption,
-- camera metadata or location is stored anywhere here: those travel only inside the sealed
-- manifest, which only the vault can open.
--
-- Custody: an original is 'preserved' only after the worker reports matching fingerprints for
-- the vault copy and its backup; only then is the staged ciphertext deleted.
--
-- Idempotent + self-protecting. One transaction (migration lock-timeout law).
-- Rollback: 20261207000001_creative_collections_2c_rollback.rollback (refuses while originals exist).

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables
                 WHERE table_schema = 'public' AND table_name = 'members') THEN
    RAISE EXCEPTION 'Creative Collections 2C: prerequisite table "members" missing; refusing to create FKs into it';
  END IF;
END $$;

-- ── Collections and who may see them ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS creative_collections (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title       TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  created_by  UUID NOT NULL REFERENCES members(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_at   TIMESTAMPTZ                                   -- closing a collection expires its review copies
);

-- An assignment is the only way a non-founder sees a collection. Revoking sets revoked_at;
-- rows are never deleted, so the record of who could see what stays complete.
CREATE TABLE IF NOT EXISTS creative_collection_members (
  collection_id UUID NOT NULL REFERENCES creative_collections(id),
  member_id     UUID NOT NULL REFERENCES members(id),
  added_by      UUID NOT NULL REFERENCES members(id),
  added_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at    TIMESTAMPTZ,
  PRIMARY KEY (collection_id, member_id)
);

-- ── Originals: sealed headers only ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS creative_originals (
  id              TEXT PRIMARY KEY CHECK (id ~ '^[0-9a-f]{32}$'),  -- the seal's random id
  collection_id   UUID NOT NULL REFERENCES creative_collections(id),
  uploaded_by     UUID NOT NULL REFERENCES members(id),
  sealed_header   JSONB NOT NULL,                                   -- public header: id, layout, vault key id
  vault_key_id    TEXT NOT NULL CHECK (vault_key_id ~ '^[0-9a-f]{16}$'),
  piece_size      INTEGER NOT NULL CHECK (piece_size > 0),
  piece_count     INTEGER NOT NULL CHECK (piece_count BETWEEN 1 AND 100000),
  people          TEXT NOT NULL CHECK (people IN ('none','consented')), -- declared by the uploader, write-once
  status          TEXT NOT NULL DEFAULT 'uploading'
                    CHECK (status IN ('uploading','staged','preserved','failed','purged')),
  manifest_received BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  staged_at       TIMESTAMPTZ,
  preserved_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_creative_originals_collection ON creative_originals (collection_id);
CREATE INDEX IF NOT EXISTS idx_creative_originals_status     ON creative_originals (status);

CREATE OR REPLACE FUNCTION creative_originals_guard() RETURNS trigger AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.collection_id IS DISTINCT FROM OLD.collection_id
     OR NEW.uploaded_by IS DISTINCT FROM OLD.uploaded_by
     OR NEW.sealed_header IS DISTINCT FROM OLD.sealed_header
     OR NEW.vault_key_id IS DISTINCT FROM OLD.vault_key_id
     OR NEW.piece_size IS DISTINCT FROM OLD.piece_size
     OR NEW.piece_count IS DISTINCT FROM OLD.piece_count
     OR NEW.people IS DISTINCT FROM OLD.people
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'creative_originals identity, rights and consent columns are write-once';
  END IF;
  -- Custody only moves forward: preserved and purged are final.
  IF OLD.status IN ('preserved','purged') AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'creative_originals: % is final', OLD.status;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS creative_originals_guard ON creative_originals;
CREATE TRIGGER creative_originals_guard
  BEFORE UPDATE ON creative_originals
  FOR EACH ROW EXECUTE FUNCTION creative_originals_guard();

CREATE OR REPLACE FUNCTION creative_originals_refuse_delete() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'creative_originals rows are never deleted (status records what happened)';
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS creative_originals_no_delete ON creative_originals;
CREATE TRIGGER creative_originals_no_delete
  BEFORE DELETE ON creative_originals
  FOR EACH ROW EXECUTE FUNCTION creative_originals_refuse_delete();

-- Which sealed pieces have arrived (the bytes live in staging, outside the media volume).
CREATE TABLE IF NOT EXISTS creative_upload_pieces (
  original_id    TEXT NOT NULL REFERENCES creative_originals(id),
  piece_index    INTEGER NOT NULL CHECK (piece_index >= 0),
  byte_size      INTEGER NOT NULL CHECK (byte_size > 0),
  sealed_sha256  TEXT NOT NULL CHECK (sealed_sha256 ~ '^[0-9a-f]{64}$'),  -- fingerprint of ciphertext
  received_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (original_id, piece_index)
);

-- ── Custody jobs: claimed by the pull-only worker under a lease ──────────────
CREATE TABLE IF NOT EXISTS creative_custody_jobs (
  original_id      TEXT PRIMARY KEY REFERENCES creative_originals(id),
  state            TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','claimed','done','failed')),
  lease_sha256     TEXT CHECK (lease_sha256 IS NULL OR lease_sha256 ~ '^[0-9a-f]{64}$'),
  lease_expires_at TIMESTAMPTZ,
  attempts         INTEGER NOT NULL DEFAULT 0,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notice_sent_at   TIMESTAMPTZ                                  -- the one quiet 48-hour notice
);
CREATE INDEX IF NOT EXISTS idx_creative_custody_jobs_state ON creative_custody_jobs (state, created_at);

-- Scoped credentials for the Mac Studio worker. Only a SHA-256 of the token is stored.
CREATE TABLE IF NOT EXISTS creative_worker_tokens (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token_sha256  TEXT NOT NULL UNIQUE CHECK (token_sha256 ~ '^[0-9a-f]{64}$'),
  label         TEXT NOT NULL CHECK (char_length(label) BETWEEN 1 AND 60),
  created_by    UUID NOT NULL REFERENCES members(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at    TIMESTAMPTZ
);

-- ── Review copies (D2): app-encrypted at rest, expiring, revocable ──────────
CREATE TABLE IF NOT EXISTS creative_review_copies (
  original_id  TEXT PRIMARY KEY REFERENCES creative_originals(id),
  kind         TEXT NOT NULL CHECK (kind IN ('image','video')),
  key_id       TEXT NOT NULL,
  byte_size    INTEGER NOT NULL CHECK (byte_size > 0),
  expires_at   TIMESTAMPTZ NOT NULL,
  revoked_at   TIMESTAMPTZ,
  stored_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── Events: append-only, content-free ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS creative_events (
  id             BIGSERIAL PRIMARY KEY,
  original_id    TEXT REFERENCES creative_originals(id),
  collection_id  UUID REFERENCES creative_collections(id),
  actor          TEXT NOT NULL CHECK (actor IN ('member','worker','system')),
  member_id      UUID REFERENCES members(id),
  worker_token_id UUID REFERENCES creative_worker_tokens(id),
  action         TEXT NOT NULL CHECK (action IN (
                   'collection_created','collection_closed','member_assigned','member_revoked',
                   'upload_started','piece_received','manifest_received','upload_staged','upload_purged',
                   'job_claimed','job_released','vault_written','backup_written','custody_verified',
                   'preserved','integrity_failed','restored','review_stored','review_viewed','review_revoked',
                   'worker_token_created','worker_token_revoked','access_refused','waiting_notice')),
  detail         JSONB NOT NULL DEFAULT '{}'::jsonb,
  at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- content-free: no key that could carry a name, caption, path or text
  CHECK (NOT (detail ?| ARRAY['name','filename','original_name','caption','title','note','path','text','content']))
);
CREATE INDEX IF NOT EXISTS idx_creative_events_original ON creative_events (original_id);
CREATE INDEX IF NOT EXISTS idx_creative_events_at       ON creative_events (at DESC);

CREATE OR REPLACE FUNCTION creative_events_refuse_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'creative_events is append-only';
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS creative_events_append_only ON creative_events;
CREATE TRIGGER creative_events_append_only
  BEFORE UPDATE OR DELETE ON creative_events
  FOR EACH ROW EXECUTE FUNCTION creative_events_refuse_change();

COMMIT;
