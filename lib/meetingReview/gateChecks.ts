/**
 * Co-Lab gate, section 9: meeting review (#1895, Stage 1b).
 *
 * The four checks the meeting contract requires (docs/design/contracts/session-room-meeting.md,
 * "Release gate"), plus the Q3.1 integrity check. Each is a COUNT of violating rows: zero
 * passes, anything else fails. They read the database only and are shared by
 * scripts/verify-constitution-colab.ts and the rehearsal tests, so the gate and the
 * rehearsal can never disagree about what a violation is.
 */

/** A participant of a meeting review: role 'participant', and a member of the meeting's Co-Lab. */
const IS_REVIEW_PARTICIPANT = (encounterAlias: string, participantIdExpr: string) => `EXISTS (
  SELECT 1 FROM encounter_participants ep
    JOIN studio_team_members tm ON tm.team_id = ${encounterAlias}.team_id AND tm.member_id = ep.member_id
   WHERE ep.id = ${participantIdExpr} AND ep.encounter_id = ${encounterAlias}.id AND ep.role = 'participant')`;

/** The participant's latest current-generation answer for a purpose, at or before a moment. */
const LATEST_ANSWER = (encounterAlias: string, participantIdExpr: string, purpose: string, atExpr: string) => `(
  SELECT ce.action FROM encounter_consent_events ce
   WHERE ce.encounter_id = ${encounterAlias}.id AND ce.participant_id = ${participantIdExpr}
     AND ce.purpose = '${purpose}' AND ce.legacy_provenance = FALSE
     AND ce.agreement_version = ${encounterAlias}.consent_agreement_version
     AND ce.generation = ${encounterAlias}.consent_generation
     AND ce.decided_at <= ${atExpr}
   ORDER BY ce.decided_at DESC, ce.id DESC LIMIT 1)`;

export interface MeetingGateCheck {
  id: string;
  pass: string;
  fail: string;
  sql: string;
}

export const MEETING_GATE_TABLES = [
  'encounter_contributions',
  'encounter_contribution_revisions',
  'transcript_turn_attributions',
  'encounter_review_grants',
] as const;

export const MEETING_GATE_CHECKS: MeetingGateCheck[] = [
  {
    id: '9.1a',
    pass: 'Every meeting note belongs to a participant of that meeting',
    fail: 'meeting note(s) belong to someone who is not a participant of the meeting',
    sql: `SELECT COUNT(*)::int AS n FROM encounter_reflections r JOIN encounters e ON e.id = r.encounter_id
           WHERE r.author_role = 'participant'
             AND (r.author_participant_id IS NULL OR NOT ${IS_REVIEW_PARTICIPANT('e', 'r.author_participant_id')})`,
  },
  {
    id: '9.1b',
    pass: 'Every open review grant names a member of the meeting’s Co-Lab, proposed by a participant',
    fail: 'review grant(s) name someone outside the meeting’s Co-Lab, or were proposed by a non-participant',
    sql: `SELECT COUNT(*)::int AS n FROM encounter_review_grants g JOIN encounters e ON e.id = g.encounter_id
           WHERE g.withdrawn_at IS NULL
             AND (NOT EXISTS (SELECT 1 FROM studio_team_members tm WHERE tm.team_id = e.team_id AND tm.member_id = g.recipient_member_id)
                  OR NOT ${IS_REVIEW_PARTICIPANT('e', 'g.proposed_by_participant_id')})`,
  },
  {
    id: '9.2',
    pass: 'No MAIA reading exists on a meeting record without every speaker’s maia_attendance',
    fail: 'MAIA reading(s) exist on a meeting record where a speaker lacked maia_attendance (or was unmapped) when it was made',
    sql: `WITH readings AS (
            SELECT m.encounter_id, m.created_at FROM encounter_moments m WHERE m.artifact_type = 'ai_candidate'
            UNION ALL
            SELECT i.encounter_id, i.created_at FROM encounter_interpretations i WHERE i.artifact_type = 'ai_candidate'
          )
          SELECT COUNT(*)::int AS n FROM readings rd JOIN encounters e ON e.id = rd.encounter_id
           WHERE e.review_mode = 'participants' AND (
             EXISTS (SELECT 1 FROM transcript_turns t
                      WHERE t.encounter_id = e.id AND t.withdrawn_at IS NULL
                        AND NOT EXISTS (SELECT 1 FROM transcript_turn_attributions a WHERE a.turn_id = t.id))
             OR EXISTS (SELECT 1 FROM transcript_turn_attributions a JOIN transcript_turns t ON t.id = a.turn_id
                         WHERE a.encounter_id = e.id AND t.withdrawn_at IS NULL
                           AND COALESCE(${LATEST_ANSWER('e', 'a.speaker_participant_id', 'maia_attendance', 'rd.created_at')}, 'none') <> 'grant'))`,
  },
  {
    id: '9.3',
    pass: 'Every accepted meeting decision names the participant who accepted it, at a live revision',
    fail: 'accepted meeting decision(s) lack a participant acceptor, or stand on a quarantined revision',
    sql: `SELECT COUNT(*)::int AS n FROM encounter_contributions c JOIN encounters e ON e.id = c.encounter_id
           WHERE c.status = 'accepted' AND (
             c.accepted_by_participant_id IS NULL
             OR NOT ${IS_REVIEW_PARTICIPANT('e', 'c.accepted_by_participant_id')}
             OR NOT EXISTS (SELECT 1 FROM encounter_contribution_revisions r
                             WHERE r.contribution_id = c.id AND r.revision = c.accepted_revision AND r.quarantined_at IS NULL))`,
  },
  {
    id: '9.4',
    pass: 'Nothing from a meeting is carried into Co-Lab without share_artifact from whoever accepted it',
    fail: 'meeting item(s) carried into Co-Lab without the acceptor’s share_artifact',
    sql: `SELECT COUNT(*)::int AS n FROM encounter_contributions c JOIN encounters e ON e.id = c.encounter_id
           WHERE c.carried_decision_id IS NOT NULL AND (
             c.status <> 'accepted' OR c.accepted_by_participant_id IS NULL
             OR COALESCE(${LATEST_ANSWER('e', 'c.accepted_by_participant_id', 'share_artifact', 'clock_timestamp()')}, 'none') <> 'grant')`,
  },
  {
    id: '9.5',
    pass: 'No live meeting decision rests on withdrawn words (Q3.1)',
    fail: 'live meeting revision(s) rest on a withdrawn turn',
    sql: `SELECT COUNT(*)::int AS n FROM encounter_contribution_revisions r
           WHERE r.quarantined_at IS NULL
             AND EXISTS (SELECT 1 FROM transcript_turns t WHERE t.id = ANY(r.depends_on_turn_ids) AND t.withdrawn_at IS NOT NULL)`,
  },
];
