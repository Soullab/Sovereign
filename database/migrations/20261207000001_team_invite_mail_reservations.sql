-- TEAM-INVITE-MAIL-01: capacity counter for Co-Lab invitation email sent through Soullab's own
-- SMTP identity (noreply@soullab.life). Co-Lab invitation mail has its own admission and its own
-- budget (lib/email/teamInviteMailCapacity.ts); it never draws on the sign-in-code budget.
--
-- Privacy: this table holds ids and timestamps only. It never holds a recipient address, subject
-- or body. Ids are set to NULL (not cascaded) when the invite, inviter or Co-Lab is deleted, so
-- the daily budgets keep counting what was admitted.
--
-- Additive only. Requires team_invites, members and studio_teams.

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
  IF to_regclass('public.team_invites') IS NULL
     OR to_regclass('public.members') IS NULL
     OR to_regclass('public.studio_teams') IS NULL THEN
    RAISE EXCEPTION 'team_invite_mail_reservations: team_invites, members and studio_teams are required';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS team_invite_mail_reservations (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind                text NOT NULL CHECK (kind IN ('invite', 'existing_member')),
  invite_id           uuid REFERENCES team_invites(id) ON DELETE SET NULL,
  inviter_id          uuid REFERENCES members(id) ON DELETE SET NULL,
  team_id             uuid REFERENCES studio_teams(id) ON DELETE SET NULL,
  recipient_member_id uuid REFERENCES members(id) ON DELETE SET NULL,
  reserved_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_team_invite_mail_res_time
  ON team_invite_mail_reservations (reserved_at);
CREATE INDEX IF NOT EXISTS idx_team_invite_mail_res_inviter_time
  ON team_invite_mail_reservations (inviter_id, reserved_at);
CREATE INDEX IF NOT EXISTS idx_team_invite_mail_res_invite
  ON team_invite_mail_reservations (invite_id);
CREATE INDEX IF NOT EXISTS idx_team_invite_mail_res_member_team
  ON team_invite_mail_reservations (team_id, recipient_member_id);

DO $$
BEGIN
  IF (SELECT COUNT(*) FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'team_invite_mail_reservations'
         AND column_name IN ('id','kind','invite_id','inviter_id','team_id','recipient_member_id','reserved_at')) <> 7 THEN
    RAISE EXCEPTION 'team_invite_mail_reservations: unexpected column shape';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
              AND table_name = 'team_invite_mail_reservations'
              AND column_name IN ('recipient','recipient_email','email','subject','body','message')) THEN
    RAISE EXCEPTION 'team_invite_mail_reservations must not hold recipient or content columns';
  END IF;
END $$;

COMMENT ON TABLE team_invite_mail_reservations IS
  'Capacity counter only. One row per admitted Co-Lab invitation email. Ids and timestamps; no recipient address, subject or body.';

COMMIT;
