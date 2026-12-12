-- Meeting review, Stage 1b (#1895). Contract: docs/design/contracts/session-room-meeting.md (v2.1).
--
-- The people who held a meeting review it together on the meeting Encounter. Additive only:
-- new tables, new nullable columns, widened CHECKs. Nothing is dropped or renamed, and no
-- existing row changes meaning (encounters.review_mode is NULL for every existing Encounter,
-- and every rule in this file applies only where it is 'participants').
--
-- Consent is NOT defined here. It is the EXP-21 Encounter consent law and its ledger
-- (encounter_consent_events), used unchanged.
--
-- Rollback: 20261206000002_meeting_review_stage1b_rollback.rollback (refuses while any
-- meeting-review record exists).
BEGIN;
SET LOCAL lock_timeout = '5s';

-- ── Prerequisites ───────────────────────────────────────────────────────────
DO $$
BEGIN
  IF to_regclass('public.encounters') IS NULL
     OR to_regclass('public.encounter_participants') IS NULL
     OR to_regclass('public.encounter_transcripts') IS NULL
     OR to_regclass('public.transcript_turns') IS NULL
     OR to_regclass('public.encounter_reflections') IS NULL
     OR to_regclass('public.encounter_consent_events') IS NULL
     OR to_regclass('public.studio_decisions') IS NULL THEN
    RAISE EXCEPTION 'meeting review 1b: an Encounter prerequisite table is missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conname = 'encounter_participants_encounter_id_id_key'
                    AND conrelid = 'encounter_participants'::regclass) THEN
    RAISE EXCEPTION 'meeting review 1b: requires the EXP-21 (encounter_id, id) key on encounter_participants';
  END IF;
END $$;

-- ── An Encounter opts into participant review explicitly ─────────────────────
-- NULL for every existing Encounter. Set to 'participants' when a participant first brings a
-- meeting record in through the meeting route. The practitioner-owned Encounter routes refuse
-- to read or write the record of an Encounter in this mode.
ALTER TABLE encounters ADD COLUMN IF NOT EXISTS review_mode TEXT NULL;
ALTER TABLE encounters DROP CONSTRAINT IF EXISTS encounters_review_mode_check;
ALTER TABLE encounters ADD CONSTRAINT encounters_review_mode_check
  CHECK (review_mode IS NULL OR (review_mode = 'participants' AND encounter_type = 'meeting'));

-- ── The meeting's intention (S2a, #1895): set by a participant, stored encrypted ──
-- Cleared when the participant who set it erases their account.
ALTER TABLE encounters
  ADD COLUMN IF NOT EXISTS meeting_intention_enc TEXT NULL,
  ADD COLUMN IF NOT EXISTS meeting_intention_enc_meta JSONB NULL,
  ADD COLUMN IF NOT EXISTS meeting_intention_set_by_participant_id UUID NULL,
  ADD COLUMN IF NOT EXISTS meeting_intention_set_at TIMESTAMPTZ NULL;
ALTER TABLE encounters DROP CONSTRAINT IF EXISTS encounters_meeting_intention_shape;
ALTER TABLE encounters ADD CONSTRAINT encounters_meeting_intention_shape
  CHECK ((meeting_intention_enc IS NULL AND meeting_intention_enc_meta IS NULL AND meeting_intention_set_by_participant_id IS NULL)
         OR (meeting_intention_enc IS NOT NULL AND meeting_intention_enc_meta IS NOT NULL
             AND meeting_intention_set_by_participant_id IS NOT NULL AND encounter_type = 'meeting'));

-- ── A meeting participant is a 'participant', not a practitioner or a client ──
ALTER TABLE encounter_participants DROP CONSTRAINT IF EXISTS encounter_participants_role_check;
ALTER TABLE encounter_participants ADD CONSTRAINT encounter_participants_role_check
  CHECK (role IN ('practitioner','client','supervisor','observer','participant'));

-- ── Who brought the record in (only they see it until consent allows others) ──
ALTER TABLE encounter_transcripts
  ADD COLUMN IF NOT EXISTS imported_by_participant_id UUID NULL;
ALTER TABLE encounter_transcripts DROP CONSTRAINT IF EXISTS encounter_transcripts_importer_fk;
ALTER TABLE encounter_transcripts ADD CONSTRAINT encounter_transcripts_importer_fk
  FOREIGN KEY (encounter_id, imported_by_participant_id)
  REFERENCES encounter_participants (encounter_id, id) ON DELETE RESTRICT;

-- ── A speaker's withdrawn turn: the row stays, its words and typed label do not (Q3) ─
ALTER TABLE transcript_turns
  ADD COLUMN IF NOT EXISTS withdrawn_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS withdrawn_by_participant_id UUID NULL;
ALTER TABLE transcript_turns DROP CONSTRAINT IF EXISTS transcript_turns_withdrawn_by_fk;
ALTER TABLE transcript_turns ADD CONSTRAINT transcript_turns_withdrawn_by_fk
  FOREIGN KEY (encounter_id, withdrawn_by_participant_id)
  REFERENCES encounter_participants (encounter_id, id) ON DELETE RESTRICT;
ALTER TABLE transcript_turns DROP CONSTRAINT IF EXISTS transcript_turns_withdrawn_is_empty;
ALTER TABLE transcript_turns ADD CONSTRAINT transcript_turns_withdrawn_is_empty
  CHECK (withdrawn_at IS NULL
         OR (text IS NULL AND text_enc IS NULL AND text_enc_meta IS NULL AND speaker IS NULL
             AND withdrawn_by_participant_id IS NOT NULL));

-- ── Speaker attribution: append-only, every correction visible ───────────────
CREATE TABLE IF NOT EXISTS transcript_turn_attributions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id UUID NOT NULL REFERENCES encounters(id) ON DELETE CASCADE,
  turn_id UUID NOT NULL REFERENCES transcript_turns(id) ON DELETE CASCADE,
  speaker_participant_id UUID NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('claimed','corrected','confirmed')),
  by_participant_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (encounter_id, speaker_participant_id) REFERENCES encounter_participants (encounter_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (encounter_id, by_participant_id) REFERENCES encounter_participants (encounter_id, id) ON DELETE RESTRICT,
  -- Only the person a turn is attributed to can confirm it.
  CONSTRAINT transcript_turn_attributions_confirm_self CHECK (status <> 'confirmed' OR speaker_participant_id = by_participant_id)
);
CREATE INDEX IF NOT EXISTS idx_turn_attributions_turn ON transcript_turn_attributions (turn_id, created_at, id);
CREATE INDEX IF NOT EXISTS idx_turn_attributions_encounter ON transcript_turn_attributions (encounter_id);

-- ── Reflections: a person's note, private or shared ─────────────────────────
ALTER TABLE encounter_reflections DROP CONSTRAINT IF EXISTS encounter_reflections_author_role_check;
ALTER TABLE encounter_reflections ADD CONSTRAINT encounter_reflections_author_role_check
  CHECK (author_role IN ('practitioner','client','supervisor','participant'));
ALTER TABLE encounter_reflections
  ADD COLUMN IF NOT EXISTS visibility TEXT NOT NULL DEFAULT 'shared',
  ADD COLUMN IF NOT EXISTS author_participant_id UUID NULL;
ALTER TABLE encounter_reflections DROP CONSTRAINT IF EXISTS encounter_reflections_visibility_check;
ALTER TABLE encounter_reflections ADD CONSTRAINT encounter_reflections_visibility_check
  CHECK (visibility IN ('private','shared'));
ALTER TABLE encounter_reflections DROP CONSTRAINT IF EXISTS encounter_reflections_author_participant_fk;
ALTER TABLE encounter_reflections ADD CONSTRAINT encounter_reflections_author_participant_fk
  FOREIGN KEY (encounter_id, author_participant_id)
  REFERENCES encounter_participants (encounter_id, id) ON DELETE RESTRICT;
-- A meeting participant's note always names the participant who wrote it.
ALTER TABLE encounter_reflections DROP CONSTRAINT IF EXISTS encounter_reflections_participant_named;
ALTER TABLE encounter_reflections ADD CONSTRAINT encounter_reflections_participant_named
  CHECK (author_role <> 'participant' OR author_participant_id IS NOT NULL);

-- ── Contributions: decisions, commitments and open questions (the Q3.1 anchor) ──
CREATE TABLE IF NOT EXISTS encounter_contributions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id UUID NOT NULL REFERENCES encounters(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('decision','commitment','open_question')),
  status TEXT NOT NULL DEFAULT 'proposed'
    CHECK (status IN ('proposed','accepted','declined','quarantined','withdrawn')),
  proposed_by_participant_id UUID NOT NULL,
  accepted_revision INTEGER NULL,
  accepted_by_participant_id UUID NULL,
  accepted_at TIMESTAMPTZ NULL,
  -- Reserved for the Co-Lab handoff (a later, separately authorized stage). Nothing in 1b
  -- writes it; gate check 4 fails if anything does without share_artifact.
  carried_decision_id UUID NULL REFERENCES studio_decisions(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (encounter_id, id),
  FOREIGN KEY (encounter_id, proposed_by_participant_id) REFERENCES encounter_participants (encounter_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (encounter_id, accepted_by_participant_id) REFERENCES encounter_participants (encounter_id, id) ON DELETE RESTRICT,
  -- Gate check 3, in the schema: an accepted item always names who accepted it, and when.
  CONSTRAINT encounter_contributions_accepted_named CHECK (
    status <> 'accepted'
    OR (accepted_by_participant_id IS NOT NULL AND accepted_revision IS NOT NULL AND accepted_at IS NOT NULL)),
  CONSTRAINT encounter_contributions_question_not_accepted CHECK (kind <> 'open_question' OR status <> 'accepted')
);
CREATE INDEX IF NOT EXISTS idx_encounter_contributions_encounter ON encounter_contributions (encounter_id, created_at);

CREATE TABLE IF NOT EXISTS encounter_contribution_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id UUID NOT NULL,
  contribution_id UUID NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  -- Encrypted { text, basisNote } (lib/security/phiAccessors/encounterTranscripts.ts).
  body_enc TEXT NULL,
  body_enc_meta JSONB NULL,
  -- 'derived': written from the record, citing the turns it rests on.
  -- 'independent': stands on its own, cites no turn, and carries the author's stated basis.
  basis TEXT NOT NULL CHECK (basis IN ('derived','independent')),
  depends_on_turn_ids UUID[] NOT NULL DEFAULT '{}',
  authored_by_participant_id UUID NOT NULL,
  quarantined_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (contribution_id, revision),
  FOREIGN KEY (encounter_id, contribution_id) REFERENCES encounter_contributions (encounter_id, id) ON DELETE CASCADE,
  FOREIGN KEY (encounter_id, authored_by_participant_id) REFERENCES encounter_participants (encounter_id, id) ON DELETE RESTRICT,
  CONSTRAINT encounter_contribution_revisions_basis_shape CHECK (
    (basis = 'derived' AND cardinality(depends_on_turn_ids) > 0)
    OR (basis = 'independent' AND cardinality(depends_on_turn_ids) = 0)),
  -- A live revision has its words; a quarantined one has none, and is never shown again.
  CONSTRAINT encounter_contribution_revisions_body_shape CHECK (
    (quarantined_at IS NULL AND body_enc IS NOT NULL AND body_enc_meta IS NOT NULL)
    OR (quarantined_at IS NOT NULL AND body_enc IS NULL AND body_enc_meta IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_contribution_revisions_contribution ON encounter_contribution_revisions (contribution_id, revision);
CREATE INDEX IF NOT EXISTS idx_contribution_revisions_depends ON encounter_contribution_revisions USING GIN (depends_on_turn_ids);

-- A revision is written once. The only permitted change is quarantine, which empties it.
-- Its basis and dependencies can never be rewritten ("nothing is silently relabelled").
CREATE OR REPLACE FUNCTION encounter_contribution_revision_guard()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'encounter-contribution-revision-immutable: revisions are never deleted';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.encounter_id IS DISTINCT FROM OLD.encounter_id
     OR NEW.contribution_id IS DISTINCT FROM OLD.contribution_id
     OR NEW.revision IS DISTINCT FROM OLD.revision
     OR NEW.basis IS DISTINCT FROM OLD.basis
     OR NEW.depends_on_turn_ids IS DISTINCT FROM OLD.depends_on_turn_ids
     OR NEW.authored_by_participant_id IS DISTINCT FROM OLD.authored_by_participant_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'encounter-contribution-revision-immutable: only quarantine may change a revision';
  END IF;
  IF OLD.quarantined_at IS NOT NULL THEN
    RAISE EXCEPTION 'encounter-contribution-revision-immutable: a quarantined revision is final';
  END IF;
  IF NEW.quarantined_at IS NULL THEN
    RAISE EXCEPTION 'encounter-contribution-revision-immutable: only quarantine may change a revision';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_encounter_contribution_revision_guard ON encounter_contribution_revisions;
CREATE TRIGGER trg_encounter_contribution_revision_guard
  BEFORE UPDATE OR DELETE ON encounter_contribution_revisions
  FOR EACH ROW EXECUTE FUNCTION encounter_contribution_revision_guard();

-- Attributions are append-only too: a correction adds a row, it never rewrites one.
CREATE OR REPLACE FUNCTION transcript_turn_attribution_append_only()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'turn-attribution-append-only: a correction adds a record, it never rewrites one';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_transcript_turn_attribution_append_only ON transcript_turn_attributions;
CREATE TRIGGER trg_transcript_turn_attribution_append_only
  BEFORE UPDATE ON transcript_turn_attributions
  FOR EACH ROW EXECUTE FUNCTION transcript_turn_attribution_append_only();

-- ── Review grants: one named recipient, approved by every participant ────────
CREATE TABLE IF NOT EXISTS encounter_review_grants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id UUID NOT NULL REFERENCES encounters(id) ON DELETE CASCADE,
  recipient_member_id UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  proposed_by_participant_id UUID NOT NULL,
  withdrawn_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (encounter_id, id),
  FOREIGN KEY (encounter_id, proposed_by_participant_id) REFERENCES encounter_participants (encounter_id, id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_encounter_review_grants_open
  ON encounter_review_grants (encounter_id, recipient_member_id) WHERE withdrawn_at IS NULL;

CREATE TABLE IF NOT EXISTS encounter_review_grant_approvals (
  encounter_id UUID NOT NULL,
  grant_id UUID NOT NULL,
  participant_id UUID NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('approve','decline')),
  decided_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (grant_id, participant_id),
  FOREIGN KEY (encounter_id, grant_id) REFERENCES encounter_review_grants (encounter_id, id) ON DELETE CASCADE,
  FOREIGN KEY (encounter_id, participant_id) REFERENCES encounter_participants (encounter_id, id) ON DELETE CASCADE
);

-- The intention's author must be a participant of the same meeting.
ALTER TABLE encounters DROP CONSTRAINT IF EXISTS encounters_meeting_intention_setter_fk;
ALTER TABLE encounters ADD CONSTRAINT encounters_meeting_intention_setter_fk
  FOREIGN KEY (id, meeting_intention_set_by_participant_id)
  REFERENCES encounter_participants (encounter_id, id) ON DELETE RESTRICT;

-- ── Post-create shape check ─────────────────────────────────────────────────
DO $$
BEGIN
  IF to_regclass('public.encounter_contributions') IS NULL
     OR to_regclass('public.encounter_contribution_revisions') IS NULL
     OR to_regclass('public.transcript_turn_attributions') IS NULL
     OR to_regclass('public.encounter_review_grants') IS NULL
     OR to_regclass('public.encounter_review_grant_approvals') IS NULL THEN
    RAISE EXCEPTION 'meeting review 1b: shape check failed';
  END IF;
END $$;

COMMIT;
