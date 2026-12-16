-- Rollback for voice_turn_events (migration 20261213000002).
-- The table holds only content-free diagnostics with 30-day retention; dropping it loses no member work.
BEGIN;
DROP INDEX IF EXISTS voice_turn_events_member_time;
DROP INDEX IF EXISTS voice_turn_events_created;
DROP TABLE IF EXISTS voice_turn_events;
COMMIT;
