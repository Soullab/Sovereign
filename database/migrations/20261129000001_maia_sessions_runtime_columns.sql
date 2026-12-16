-- maia_sessions: the two columns that request handlers used to add at runtime.
--
-- Until now lib/sovereign/sessionManager.ts::initializeSessionTable() ran
--   CREATE TABLE IF NOT EXISTS maia_sessions (... turn_count, conversation_history ...)
--   ALTER TABLE maia_sessions ADD COLUMN IF NOT EXISTS conversation_history ...
-- on every MAIA turn. 20260210200001_fix_session_schema.sql creates maia_sessions
-- WITHOUT those two columns, so a database built only from migrations depended on
-- that runtime DDL. Request handlers no longer run DDL (least-privilege database role),
-- so the columns move here.
--
-- Production and staging already have both columns (verified 2026-11-29: turn_count
-- integer NOT NULL DEFAULT 0; conversation_history jsonb DEFAULT '[]'::jsonb). The guards
-- below make this a no-op there and take NO lock on maia_sessions: ALTER TABLE runs only
-- if a column is actually missing.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
  IF to_regclass('public.maia_sessions') IS NULL THEN
    RAISE EXCEPTION 'maia_sessions missing: apply 20260210200001_fix_session_schema.sql first';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'maia_sessions'
                    AND column_name = 'turn_count') THEN
    ALTER TABLE public.maia_sessions ADD COLUMN turn_count INTEGER NOT NULL DEFAULT 0;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'maia_sessions'
                    AND column_name = 'conversation_history') THEN
    ALTER TABLE public.maia_sessions ADD COLUMN conversation_history JSONB DEFAULT '[]'::jsonb;
  END IF;
END $$;

-- Post-condition: both columns present with the expected types.
DO $$
BEGIN
  IF (SELECT count(*) FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'maia_sessions'
         AND ((column_name = 'turn_count' AND data_type = 'integer')
           OR (column_name = 'conversation_history' AND data_type = 'jsonb'))) <> 2 THEN
    RAISE EXCEPTION 'maia_sessions runtime columns not in expected shape';
  END IF;
END $$;

COMMIT;
