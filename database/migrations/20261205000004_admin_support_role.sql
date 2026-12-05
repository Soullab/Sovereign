-- ADMIN-SUPPORT-ROLE: allow members.admin_role = 'admin_support'.
--
-- Founder rulings, 2026-12-05 (Soullab/Sovereign#2422): one new least-privilege admin role,
-- "admin support", for the marketing team (Heather, Debra, Nathan, Lauri Jan), scoped to the
-- marketing workspace. This migration only widens the allowed values. It grants the role to
-- nobody: each grant is a separate, owner-only act through /api/admin/members/admin-role,
-- recorded in admin_role_grants.
--
-- The original constraint was declared inline (20260612100001_admin_roles.sql), so its name is
-- whatever PostgreSQL generated. This finds every CHECK constraint on members that mentions
-- admin_role, drops it, and adds one named constraint with the same five values plus the new one.
-- NULL stays allowed (no admin standing), exactly as before.
--
-- Idempotent: if a constraint already admits 'admin_support', nothing changes.
-- Order-independent beyond requiring members.admin_role.

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
DECLARE
  c record;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'members' AND column_name = 'admin_role'
  ) THEN
    RAISE EXCEPTION 'admin_support_role: members.admin_role is missing';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.members'::regclass
       AND contype = 'c'
       AND pg_get_constraintdef(oid) LIKE '%admin_role%'
       AND pg_get_constraintdef(oid) LIKE '%admin_support%'
  ) THEN
    RAISE NOTICE 'admin_support_role: already applied';
    RETURN;
  END IF;

  FOR c IN
    SELECT conname FROM pg_constraint
     WHERE conrelid = 'public.members'::regclass
       AND contype = 'c'
       AND pg_get_constraintdef(oid) LIKE '%admin_role%'
  LOOP
    EXECUTE format('ALTER TABLE members DROP CONSTRAINT %I', c.conname);
  END LOOP;

  ALTER TABLE members
    ADD CONSTRAINT members_admin_role_check
    CHECK (admin_role IS NULL OR admin_role IN
      ('founder', 'cto', 'practitioner_admin', 'operations', 'tester', 'admin_support'));
END $$;

-- Shape check: exactly one admin_role CHECK constraint, and it admits the new value.
DO $$
DECLARE
  n int;
BEGIN
  SELECT COUNT(*) INTO n FROM pg_constraint
   WHERE conrelid = 'public.members'::regclass
     AND contype = 'c'
     AND pg_get_constraintdef(oid) LIKE '%admin_role%';
  IF n <> 1 THEN
    RAISE EXCEPTION 'admin_support_role: expected 1 admin_role CHECK constraint, found %', n;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.members'::regclass
       AND contype = 'c'
       AND pg_get_constraintdef(oid) LIKE '%admin_support%'
  ) THEN
    RAISE EXCEPTION 'admin_support_role: constraint does not admit admin_support';
  END IF;
END $$;

COMMIT;
