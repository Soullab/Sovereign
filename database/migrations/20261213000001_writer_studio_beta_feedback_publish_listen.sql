-- WRITERS-STUDIO-SMALL-BETA-01 / B3 — beta feedback from Publish and Listen
-- Founder approval 2026-12-13 ("Approve migration"). The feedback route already accepts the
-- publish and listen screens, but the studio_mode check from 20260929000005 allowed only
-- home/write/develop/review, so a note sent from Publish or Listen failed with 500.
-- This only widens the allowed screen names. Nothing else changes. Idempotent.
-- Rollback: 20261213000001_writer_studio_beta_feedback_publish_listen_rollback.rollback

BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE writer_studio_beta_feedback
  DROP CONSTRAINT IF EXISTS writer_studio_beta_feedback_studio_mode_check;

ALTER TABLE writer_studio_beta_feedback
  ADD CONSTRAINT writer_studio_beta_feedback_studio_mode_check
  CHECK (studio_mode IN ('home','write','develop','review','publish','listen'));

COMMIT;
