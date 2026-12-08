/**
 * Session ownership for the Sanctuary purge (R20, #1793, verification 4 F1).
 *
 * The MAIA turn log (maia_turns) has no member column, so the purge can only
 * delete it on the strength of maia_sessions.member_id. That is sound only if
 * ownership cannot be ACQUIRED after the fact. The rule every writer of
 * maia_sessions follows:
 *
 *  1. member_id is set once, when the row is created, to the verified member
 *     (or NULL for a guest), and is never adopted, reassigned or cleared.
 *  2. A row is never created for an id that already holds a MAIA turn log, or
 *     conversation turns of anyone other than the creator: those turns would
 *     otherwise become the creator's to purge.
 *
 * NO_FOREIGN_SESSION_EVIDENCE_SQL is rule 2, as a predicate over $1 (session
 * id) and $2 (the creator's member id, or NULL). Use it only to gate the
 * INSERT of a NEW row: combine it with "the row already exists" so an existing
 * row is still updated by its own conflict clause.
 */
export const NO_FOREIGN_SESSION_EVIDENCE_SQL = `(
         NOT EXISTS (SELECT 1 FROM maia_turns WHERE session_id = $1)
         AND NOT EXISTS (
           SELECT 1 FROM conversation_turns
            WHERE session_id = $1 AND user_id::text IS DISTINCT FROM $2::text
         )
       )`;

/**
 * The one ownership predicate (R20, #1793): member $2 owns session $1 when the
 * row records them as its owner, or, with no row yet, when nothing in the id is
 * someone else's (NO_FOREIGN_SESSION_EVIDENCE_SQL). An owner-less row is no
 * one's. Session creation (session/start, the finalizer's self-heal) and the
 * finalize route all decide ownership with these two predicates.
 *
 * Another member's turns under an id the member already owns do not take the
 * session away from its owner: that would let anyone who writes under a
 * session id keep the owner's Sanctuary content alive. The purge itself
 * touches only the owner's rows, and the turn log only with the owner's own
 * turns beside it (sanctuaryPurge.ts).
 */
export const SESSION_OWNED_BY_MEMBER_SQL = `(
         EXISTS (SELECT 1 FROM maia_sessions
                  WHERE id = $1 AND lower(member_id::text) = lower($2::text))
         OR (NOT EXISTS (SELECT 1 FROM maia_sessions WHERE id = $1)
             AND ${NO_FOREIGN_SESSION_EVIDENCE_SQL})
       )`;

/**
 * Another member's conversation turns under session $1 ($2 = the closing
 * member). A CONTINUITY close is refused when this holds, even for the recorded
 * owner: the session summary is built from every turn in the session, so it
 * would carry the other member's words under the owner's id. (A Sanctuary close
 * is not refused: it purges only the owner's own rows.)
 */
export const FOREIGN_TURNS_IN_SESSION_SQL = `EXISTS (
         SELECT 1 FROM conversation_turns
          WHERE session_id = $1 AND user_id::text IS DISTINCT FROM $2::text
       )`;
