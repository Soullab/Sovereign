-- Team Soullab message notices: the durable reservation table behind the managed SMTP
-- boundary's team-notice allowance (founder "Yes, build email notices", 2026-12-16;
-- plan: team-message-notices-plan-2026-12-16.md).
--
-- One row = one notice the boundary admitted. The same rows serve three purposes:
--   * the notice budget (10 a minute, 100 a day), counted ONLY from this table, never from
--     auth_email_challenges, so notices can never use up the sign-in-code allowance;
--   * the debounce (one notice per recipient and conversation until it is read);
--   * a content-free record that a notice was admitted (who, which kind, which conversation,
--     when) -- never message text, subject, address or name.
--
-- Additive only. Both member references cascade, so this table never blocks account closure
-- and leaves nothing behind afterwards. Idempotent. One transaction.
-- Rollback: 20261216000002_team_notice_reservations_rollback.rollback.

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS team_notice_reservations (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_member_id UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  purpose             TEXT NOT NULL CHECK (purpose IN ('notify:dm', 'notify:mention')),
  -- 'dm:<thread uuid>' or 'channel:<channel uuid>'
  conversation_key    TEXT NOT NULL CHECK (conversation_key ~ '^(dm|channel):[0-9a-f-]{36}$'),
  reserved_at         TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

-- Budget window counts (minute and 24 hours).
CREATE INDEX IF NOT EXISTS idx_team_notice_reservations_reserved_at
  ON team_notice_reservations (reserved_at DESC);

-- Debounce lookup: latest notice for one recipient in one conversation.
CREATE INDEX IF NOT EXISTS idx_team_notice_reservations_recipient_conversation
  ON team_notice_reservations (recipient_member_id, conversation_key, reserved_at DESC);

COMMIT;
