-- Astrology Studio stewardship evidence substrate (ASTRO-PRO-04, Soullab/Sovereign#1893).
-- Contract: docs/programme/ASTROLOGY-STUDIO-RELEASE-EVIDENCE-01.md (founder-ratified 2026-11-30).
-- Ruling Q1: parallel tables following the shared contract until a studio-keyed
-- shared schema exists. Additive, admin-only, structural evidence only:
-- no birth data, charts, relationship identities, member/chart ids or conversation text.
-- Rollback: 20261130000001_astrology_studio_release_evidence_rollback.rollback

CREATE TABLE IF NOT EXISTS astrology_studio_releases (
  release_key TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  phase TEXT NOT NULL,
  candidate_sha TEXT NOT NULL,
  canonical_parent_sha TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'candidate'
    CHECK (status IN ('draft','candidate','founder_witness','beta','released','held','rolled_back')),
  rollback_plan TEXT NOT NULL,
  migration_set JSONB NOT NULL DEFAULT '[]'::jsonb,
  feature_flags JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- Contract §2: calculation-bearing identity. Evidence about calculation binds to these as well as the SHA.
  engine_identity JSONB NOT NULL DEFAULT '{}'::jsonb,
  fixture_set TEXT,
  interpretation_identity TEXT,
  tradition_set JSONB NOT NULL DEFAULT '[]'::jsonb,
  what_changed TEXT,
  remains_uncertain TEXT,
  falsifier TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS astrology_studio_release_evidence (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  release_key TEXT NOT NULL REFERENCES astrology_studio_releases(release_key) ON DELETE RESTRICT,
  gate_id TEXT NOT NULL CHECK (gate_id IN ('G0','G1','G2','G3','G4','G5','G6','G7','G8','G9','G10')),
  status TEXT NOT NULL CHECK (status IN ('grey','green','amber','red')),
  evidence_type TEXT NOT NULL,
  summary TEXT NOT NULL,
  evidence_ref TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  recorded_by TEXT,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_astrology_studio_release_evidence_release_gate_time
  ON astrology_studio_release_evidence (release_key, gate_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS astrology_studio_metric_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  release_key TEXT NOT NULL REFERENCES astrology_studio_releases(release_key) ON DELETE RESTRICT,
  metric_id TEXT NOT NULL,
  window_start TIMESTAMPTZ,
  window_end TIMESTAMPTZ,
  value NUMERIC,
  numerator BIGINT,
  denominator BIGINT,
  sample_count BIGINT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'grey'
    CHECK (status IN ('grey','green','amber','red')),
  notes TEXT,
  calculated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (window_start IS NULL OR window_end IS NULL OR window_end >= window_start),
  CHECK (sample_count >= 0),
  CHECK (numerator IS NULL OR numerator >= 0),
  CHECK (denominator IS NULL OR denominator > 0),
  CHECK (numerator IS NULL OR denominator IS NULL OR numerator <= denominator)
);

CREATE INDEX IF NOT EXISTS idx_astrology_studio_metric_snapshots_release_metric_time
  ON astrology_studio_metric_snapshots (release_key, metric_id, calculated_at DESC);

-- Every release status change is recorded; the release row holds only the latest status.
CREATE TABLE IF NOT EXISTS astrology_studio_release_status_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  release_key TEXT NOT NULL REFERENCES astrology_studio_releases(release_key) ON DELETE RESTRICT,
  from_status TEXT,
  to_status TEXT NOT NULL
    CHECK (to_status IN ('draft','candidate','founder_witness','beta','released','held','rolled_back')),
  runtime_sha TEXT,
  changed_by TEXT,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_astrology_studio_release_status_events_release_time
  ON astrology_studio_release_status_events (release_key, changed_at DESC);

-- Append-only in the database, not only by convention: evidence, snapshots and
-- status events refuse UPDATE and DELETE. The rollback drops the tables (and triggers).
CREATE OR REPLACE FUNCTION astrology_studio_refuse_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Astrology Studio stewardship evidence is append-only (% on %)', TG_OP, TG_TABLE_NAME;
END;
$$;

DROP TRIGGER IF EXISTS astrology_studio_release_evidence_append_only ON astrology_studio_release_evidence;
CREATE TRIGGER astrology_studio_release_evidence_append_only
  BEFORE UPDATE OR DELETE ON astrology_studio_release_evidence
  FOR EACH ROW EXECUTE FUNCTION astrology_studio_refuse_mutation();

DROP TRIGGER IF EXISTS astrology_studio_metric_snapshots_append_only ON astrology_studio_metric_snapshots;
CREATE TRIGGER astrology_studio_metric_snapshots_append_only
  BEFORE UPDATE OR DELETE ON astrology_studio_metric_snapshots
  FOR EACH ROW EXECUTE FUNCTION astrology_studio_refuse_mutation();

DROP TRIGGER IF EXISTS astrology_studio_release_status_events_append_only ON astrology_studio_release_status_events;
CREATE TRIGGER astrology_studio_release_status_events_append_only
  BEFORE UPDATE OR DELETE ON astrology_studio_release_status_events
  FOR EACH ROW EXECUTE FUNCTION astrology_studio_refuse_mutation();

-- TRUNCATE skips row triggers, so it is refused at statement level on every stewardship table.
DROP TRIGGER IF EXISTS astrology_studio_releases_no_truncate ON astrology_studio_releases;
CREATE TRIGGER astrology_studio_releases_no_truncate
  BEFORE TRUNCATE ON astrology_studio_releases
  FOR EACH STATEMENT EXECUTE FUNCTION astrology_studio_refuse_mutation();

DROP TRIGGER IF EXISTS astrology_studio_release_evidence_no_truncate ON astrology_studio_release_evidence;
CREATE TRIGGER astrology_studio_release_evidence_no_truncate
  BEFORE TRUNCATE ON astrology_studio_release_evidence
  FOR EACH STATEMENT EXECUTE FUNCTION astrology_studio_refuse_mutation();

DROP TRIGGER IF EXISTS astrology_studio_metric_snapshots_no_truncate ON astrology_studio_metric_snapshots;
CREATE TRIGGER astrology_studio_metric_snapshots_no_truncate
  BEFORE TRUNCATE ON astrology_studio_metric_snapshots
  FOR EACH STATEMENT EXECUTE FUNCTION astrology_studio_refuse_mutation();

DROP TRIGGER IF EXISTS astrology_studio_release_status_events_no_truncate ON astrology_studio_release_status_events;
CREATE TRIGGER astrology_studio_release_status_events_no_truncate
  BEFORE TRUNCATE ON astrology_studio_release_status_events
  FOR EACH STATEMENT EXECUTE FUNCTION astrology_studio_refuse_mutation();

-- A release's identity is fixed once declared (contract §2: evidence never carries over to a
-- changed head). Only status and the three declaration notes may change; deletion is refused.
CREATE OR REPLACE FUNCTION astrology_studio_guard_release_identity() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Astrology Studio releases are not deleted (release %)', OLD.release_key;
  END IF;
  IF (NEW.release_key, NEW.title, NEW.phase, NEW.candidate_sha, NEW.canonical_parent_sha,
      NEW.rollback_plan, NEW.migration_set, NEW.feature_flags, NEW.engine_identity,
      NEW.fixture_set, NEW.interpretation_identity, NEW.tradition_set, NEW.created_by, NEW.created_at)
     IS DISTINCT FROM
     (OLD.release_key, OLD.title, OLD.phase, OLD.candidate_sha, OLD.canonical_parent_sha,
      OLD.rollback_plan, OLD.migration_set, OLD.feature_flags, OLD.engine_identity,
      OLD.fixture_set, OLD.interpretation_identity, OLD.tradition_set, OLD.created_by, OLD.created_at) THEN
    RAISE EXCEPTION 'Astrology Studio release identity is fixed; declare a new release key instead (release %)', OLD.release_key;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS astrology_studio_releases_identity_fixed ON astrology_studio_releases;
CREATE TRIGGER astrology_studio_releases_identity_fixed
  BEFORE UPDATE OR DELETE ON astrology_studio_releases
  FOR EACH ROW EXECUTE FUNCTION astrology_studio_guard_release_identity();

COMMENT ON TABLE astrology_studio_releases IS
  'Release identity and stewardship declarations for Astrology Studio; no member data.';
COMMENT ON TABLE astrology_studio_release_evidence IS
  'Append-only gate evidence for Astrology Studio releases; payloads must remain structural (ASTRO-METRICS-PRIVACY-01).';
COMMENT ON TABLE astrology_studio_metric_snapshots IS
  'Aggregated Astrology Studio stewardship metrics; no chart inputs, interpretations or conversation content.';
