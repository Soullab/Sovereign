-- Voice turn events — content-free speak-mode diagnostics that survive a deploy.
--
-- Founder direction 2026-12-13: speak-mode cut-offs could not be attributed because voice
-- telemetry was console-only and every container swap discarded it. This table keeps the
-- same allowlisted events so a cut-off can be traced to the path that ended the turn.
--
-- CONTENT-FREE BY CONSTRUCTION (lib/voice/voiceTurnEvents.ts writes it):
--   * no transcript, interim, words or any member expression — counts, timings, booleans,
--     and short code words from an allowlisted set of keys only;
--   * platform is a coarse family ('ios-safari', 'mac-chrome', …), never the user agent;
--   * member_id is the SIGNED-IN member (session authority), never a client claim, and the
--     row is removed with the account (ON DELETE CASCADE);
--   * kept 30 days (VOICE_TURN_EVENTS_RETENTION_DAYS), pruned by the writer.

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS voice_turn_events (
  id          bigserial PRIMARY KEY,
  member_id   uuid REFERENCES members(id) ON DELETE CASCADE,
  event       text NOT NULL CHECK (event ~ '^[a-z0-9_]{1,64}$'),
  platform    text NOT NULL DEFAULT 'unknown' CHECK (platform ~ '^[a-z0-9-]{1,32}$'),
  metadata    jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS voice_turn_events_member_time
  ON voice_turn_events (member_id, created_at DESC);
CREATE INDEX IF NOT EXISTS voice_turn_events_created
  ON voice_turn_events (created_at);

COMMENT ON TABLE voice_turn_events IS
  'Content-free speak-mode diagnostics (event, coarse platform, numeric/boolean/code metadata). No words or user agent. Signed-in member only; cascades with the account; 30-day retention.';

COMMIT;
