-- TEAM-INVITE-MAIL-01: the founder approves each Co-Lab once before Soullab emails its
-- invitations automatically (founder ruling, same pattern as practitioner_mail_grants).
--
-- A Co-Lab with no row, or a revoked row, is NOT approved: its invitations are still created and
-- the inviter shares the link by hand, but no automatic email is sent (fail closed).
--
-- Privacy: ids and timestamps only. No recipient, subject or body.
--
-- Additive only. Requires studio_teams.

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
  IF to_regclass('public.studio_teams') IS NULL THEN
    RAISE EXCEPTION 'colab_invite_mail_grants: studio_teams is missing';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS colab_invite_mail_grants (
  team_id     uuid PRIMARY KEY REFERENCES studio_teams(id) ON DELETE CASCADE,
  approved_by text,
  approved_at timestamptz,
  revoked_at  timestamptz,
  revoked_by  text,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF (SELECT COUNT(*) FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'colab_invite_mail_grants'
         AND column_name IN ('team_id','approved_by','approved_at','revoked_at','revoked_by','updated_at')) <> 6 THEN
    RAISE EXCEPTION 'colab_invite_mail_grants: unexpected column shape';
  END IF;
END $$;

COMMENT ON TABLE colab_invite_mail_grants IS
  'Founder approval for automatic invitation email, per Co-Lab. Approved = approved_at set and revoked_at NULL. Ids and timestamps only.';

COMMIT;
