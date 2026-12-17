-- SOUL-PORTRAIT-RECIPIENT-LOCK-01 (founder ruling 2026-12-05: "Lock to first recipient").
--
-- A sent Soul Portrait may be emailed again only to the address that first received it.
-- Emailing it to a different address requires a fresh consent attestation for that address,
-- after which the lock moves to the new address.
--
-- The address itself is never stored: only a keyed HMAC fingerprint
-- (lib/email/ledger/fingerprint.ts, EMAIL_LEDGER_FINGERPRINT_KEY) plus its key version.
-- A key rotation makes every stored fingerprint stale; a stale lock is treated as a
-- mismatch (fresh attestation required), never as a match.
--
-- Separate table, not a column on soul_portraits: that row is write-once after publish.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS soul_portrait_recipient_locks (
  portrait_id            UUID PRIMARY KEY REFERENCES soul_portraits(id) ON DELETE CASCADE,
  recipient_fingerprint  TEXT NOT NULL CHECK (recipient_fingerprint ~ '^[0-9a-f]{64}$'),
  key_version            INT  NOT NULL CHECK (key_version > 0),
  locked_by_member_id    UUID NOT NULL REFERENCES members(id),
  locked_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Shape check: the table must never carry a readable address or message content.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'soul_portrait_recipient_locks'
      AND column_name NOT IN ('portrait_id','recipient_fingerprint','key_version','locked_by_member_id','locked_at','updated_at')
  ) THEN
    RAISE EXCEPTION 'soul_portrait_recipient_locks has unexpected columns';
  END IF;
END $$;

COMMIT;
