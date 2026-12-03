-- LOCAL CANDIDATE: where a passage conversation's passage sits. Not deployed. Not applied anywhere but throwaway
-- fictional databases. Founder ruling 2026-12-03 (#1800 comments 7381979945, 7381995530): "Place mark";
-- "Yes, write it for review". Applying it to production is NOT authorized by that ruling.
--
-- WHY. "Use it" identifies a passage by its characters (found exactly once in the section). It does not know WHERE
-- the passage is. If the writer rewrites the passage by hand and the same words stand once elsewhere, the characters
-- alone point at the wrong place. This table records the place when the conversation opens, so it can be followed
-- through the writer's own saves instead of re-derived from similar-looking text.
--
-- WHAT IT HOLDS. Numbers and a digest. NO manuscript text.
--   slot_start, slot_length : the passage's position in the section's projected body, in UTF-16 code units.
--   body_digest             : sha256 (hex) of the projected section body the mark was last true for.
--                             A mark is trusted only when this matches the section as read. Any write to the section
--                             that did not maintain the mark therefore makes it "not known", never wrong.
--   retired_at              : set when the writer changed the passage itself. A retired mark is never revived.
--
-- THIS MIGRATION ALONE CHANGES NO BEHAVIOUR. Nothing reads the table yet. Existing conversations get no row and
-- keep today's rules (founder ruling: "Refuse only if I changed it").
--
-- ERASURE (R20 / Class A reviewer: please rule on this choice). Unlike writer_editorial_chain_origins, which is
-- RESTRICT and deleted by name inside r20 erasure, this row hangs from its proposal chain ON DELETE CASCADE. The
-- existing erasure function deletes the member's proposal_chains rows, which removes the marks with them, so that
-- function is NOT redefined here. The row holds no member content; it cannot outlive its chain; it is never
-- evidence of anything by itself. If the reviewer prefers the RESTRICT + delete-by-name convention, the erasure
-- function must be amended in the R20 lane instead, and this FK changed to RESTRICT.
BEGIN;

CREATE TABLE writer_editorial_passage_marks (
  proposal_chain_id UUID PRIMARY KEY
    REFERENCES proposal_chains (id) ON UPDATE RESTRICT ON DELETE CASCADE,
  member_id         UUID NOT NULL,
  draft_id          UUID NOT NULL,
  target_section_id UUID NOT NULL,
  slot_start        INTEGER NOT NULL CHECK (slot_start >= 0),
  slot_length       INTEGER NOT NULL CHECK (slot_length > 0),
  body_digest       TEXT NOT NULL CHECK (body_digest ~ '^[0-9a-f]{64}$'),
  retired_at        TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The saves that must find a section's live marks.
CREATE INDEX wepm_live_section_idx
  ON writer_editorial_passage_marks (draft_id, target_section_id)
  WHERE retired_at IS NULL;

-- Identity is fixed; only the place, its digest and retirement may move. A retired mark stays retired.
CREATE FUNCTION writer_editorial_passage_mark_guard()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.proposal_chain_id IS DISTINCT FROM OLD.proposal_chain_id
     OR NEW.member_id IS DISTINCT FROM OLD.member_id
     OR NEW.draft_id IS DISTINCT FROM OLD.draft_id
     OR NEW.target_section_id IS DISTINCT FROM OLD.target_section_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'passage_mark_identity_immutable' USING ERRCODE = '23514';
  END IF;
  IF OLD.retired_at IS NOT NULL THEN
    RAISE EXCEPTION 'passage_mark_retired' USING ERRCODE = '23514';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
CREATE TRIGGER wepm_guard BEFORE UPDATE ON writer_editorial_passage_marks
  FOR EACH ROW EXECUTE FUNCTION writer_editorial_passage_mark_guard();

-- The mark must belong to the member who owns the chain, and name the chain's own draft and section.
CREATE FUNCTION writer_editorial_passage_mark_validate_insert()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM proposal_chains c
     WHERE c.id = NEW.proposal_chain_id AND c.member_id = NEW.member_id
       AND c.draft_id = NEW.draft_id AND c.target_section_id = NEW.target_section_id
  ) THEN
    RAISE EXCEPTION 'passage_mark_chain_mismatch' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER wepm_validate_insert BEFORE INSERT ON writer_editorial_passage_marks
  FOR EACH ROW EXECUTE FUNCTION writer_editorial_passage_mark_validate_insert();

COMMIT;

-- ROLLBACK (safe at any time: nothing depends on this table; conversations fall back to today's rules):
-- BEGIN;
-- DROP TRIGGER wepm_validate_insert ON writer_editorial_passage_marks;
-- DROP TRIGGER wepm_guard ON writer_editorial_passage_marks;
-- DROP FUNCTION writer_editorial_passage_mark_validate_insert();
-- DROP FUNCTION writer_editorial_passage_mark_guard();
-- DROP TABLE writer_editorial_passage_marks;
-- COMMIT;
