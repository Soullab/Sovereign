-- Field Day State — a practitioner's day-scoped inner weather, custom words,
-- inspiration line and chosen quote for the Studio Field state strip.
--
-- Person-authored and PERSONAL: one row per practitioner per day, never
-- team-shared (there is deliberately no team_id column). Previously device-local
-- (localStorage); this lets the same day follow the practitioner across devices.
-- The system computes nothing here — every value is something the person chose or wrote.
--
-- NULL = never set that day; '' (weather / inspiration) = the person cleared it.
-- The distinction stops an old device from re-uploading a value that was
-- deliberately cleared elsewhere.

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS field_day_state (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  practitioner_id uuid NOT NULL REFERENCES practitioners(id) ON DELETE CASCADE,
  day             date NOT NULL,
  weather         text,
  custom_words    text[] NOT NULL DEFAULT '{}',
  inspiration     text,
  quote_index     integer CHECK (quote_index IS NULL OR quote_index >= 0),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (practitioner_id, day)
);

COMMENT ON TABLE field_day_state IS
  'Personal, per-practitioner, day-scoped Studio Field state strip: inner weather, custom weather words, "what inspires you" line, chosen quote index. Person-authored; never team-shared; no system inference.';

COMMIT;
