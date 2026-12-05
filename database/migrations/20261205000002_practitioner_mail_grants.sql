-- PRACTITIONER-MAIL-01: founder approves each practitioner once (founder ruling D3, 2026-12-05,
-- Soullab/Sovereign#1908). Practitioner mail goes out through Soullab's own SMTP identity
-- (noreply@soullab.life), never a vendor API, and only for an approved practitioner.
--
-- Privacy: neither table holds a recipient, subject or body. The founder sees counts, never
-- correspondence. Absence of a grant row means NOT approved (fail closed).
--
-- Additive only. Order-independent beyond requiring `practitioners`.

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
  IF to_regclass('public.practitioners') IS NULL THEN
    RAISE EXCEPTION 'practitioner_mail_grants: practitioners is missing';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS practitioner_mail_grants (
  practitioner_id uuid PRIMARY KEY REFERENCES practitioners(id) ON DELETE CASCADE,
  status          text NOT NULL CHECK (status IN ('approved', 'revoked')),
  daily_limit     integer NOT NULL DEFAULT 50 CHECK (daily_limit BETWEEN 1 AND 500),
  approved_by     text,
  approved_at     timestamptz,
  revoked_at      timestamptz,
  revoked_by      text,
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS practitioner_mail_reservations (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  practitioner_id uuid NOT NULL REFERENCES practitioners(id) ON DELETE CASCADE,
  purpose         text NOT NULL,
  source_ref      text,
  reserved_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_practitioner_mail_reservations_pract_time
  ON practitioner_mail_reservations (practitioner_id, reserved_at);
CREATE INDEX IF NOT EXISTS idx_practitioner_mail_reservations_time
  ON practitioner_mail_reservations (reserved_at);

DO $$
BEGIN
  IF (SELECT COUNT(*) FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'practitioner_mail_grants'
         AND column_name IN ('practitioner_id','status','daily_limit','approved_by','approved_at','revoked_at','revoked_by','updated_at')) <> 8 THEN
    RAISE EXCEPTION 'practitioner_mail_grants: unexpected column shape';
  END IF;
  IF (SELECT COUNT(*) FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'practitioner_mail_reservations'
         AND column_name IN ('id','practitioner_id','purpose','source_ref','reserved_at')) <> 5 THEN
    RAISE EXCEPTION 'practitioner_mail_reservations: unexpected column shape';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
              AND table_name = 'practitioner_mail_reservations'
              AND column_name IN ('recipient','recipient_email','subject','body')) THEN
    RAISE EXCEPTION 'practitioner_mail_reservations must not hold recipient or content columns';
  END IF;
END $$;

COMMENT ON TABLE practitioner_mail_reservations IS
  'Capacity counter only. One row per admitted practitioner send. No recipient, subject or body.';

COMMIT;
