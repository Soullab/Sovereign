/**
 * Team Library material for one MAIA conversation turn (pilot B4, founder ruling F-C).
 *
 * The one place a conversation route asks for Team Library material. Order is the law:
 *
 *   1. Sanctuary  → nothing. Decided before any session lookup, database read or log.
 *   2. Flag off   → nothing.
 *   3. Identity   → re-verified HERE from the signed-in session; a caller-supplied `userId`
 *                   is never authority on its own. The session member must also BE the
 *                   turn's member.
 *   4. Policy     → retrieveTeamKnowledge reads the asker's role from the database and
 *                   applies the asker policy (founder: every maia_readable collection;
 *                   team roles, B6: only those scoped 'team'), in SQL, before ranking.
 *   5. Record     → which sources were read, under the asker's name, with the session and
 *                   exchange the answer is recorded under (provenance). Never the question text.
 *
 * A turn that receives material is marked on the orchestrator's response (`teamLibrary`), and
 * no post-turn writer may derive the founder's personal memory from its answer.
 *
 * Every failure is closed: no material, and the turn continues without it.
 */
import { getCurrentSession } from '@/lib/auth/serverSessions';

import { teamLibraryEnabled } from './flag';
import { retrieveTeamKnowledge, type TeamCitation } from './retrieve';
import { logEvent } from './store';

export interface TurnInput {
  message: string;
  /** The turn's member id as the route resolved it. Compared, never trusted. */
  userId: string | null | undefined;
  sanctuary: boolean;
  /** Where the answer will be recorded, so the transcript turn links to its sources. */
  sessionId?: string | null;
  exchangeId?: string | null;
}

export interface TurnMaterial {
  block: string | null;
  citations: TeamCitation[];
  /** Why there is no material, for logs and tests. Never shown to the member. */
  reason: 'sanctuary' | 'disabled' | 'no_session' | 'identity_mismatch' | 'none_in_scope' | 'failed' | 'retrieved';
}

export interface TurnDeps {
  enabled: () => boolean;
  sessionMemberId: () => Promise<string | null>;
  retrieve: typeof retrieveTeamKnowledge;
  record: (memberId: string, sourceIds: string[], turn: { sessionId: string | null; exchangeId: string | null }) => Promise<void>;
}

export const defaultTurnDeps: TurnDeps = {
  enabled: teamLibraryEnabled,
  sessionMemberId: async () => (await getCurrentSession())?.memberId ?? null,
  retrieve: retrieveTeamKnowledge,
  record: (memberId, sourceIds, turn) =>
    logEvent(memberId, 'search', null, {
      via: 'maia_turn',
      sources: sourceIds,
      session_id: turn.sessionId,
      exchange_id: turn.exchangeId,
    }),
};

const NOTHING = (reason: TurnMaterial['reason']): TurnMaterial => ({ block: null, citations: [], reason });

export async function teamLibraryMaterialForTurn(
  input: TurnInput,
  deps: TurnDeps = defaultTurnDeps,
): Promise<TurnMaterial> {
  if (input.sanctuary) return NOTHING('sanctuary');
  if (!deps.enabled()) return NOTHING('disabled');

  try {
    const memberId = await deps.sessionMemberId();
    if (!memberId) return NOTHING('no_session');
    if (!input.userId || input.userId !== memberId) return NOTHING('identity_mismatch');

    const result = await deps.retrieve({ memberId, sanctuary: false }, input.message);
    if (!result.block || result.citations.length === 0) return NOTHING('none_in_scope');

    const sourceIds = [...new Set(result.citations.map((c) => c.source_id))];
    try {
      await deps.record(memberId, sourceIds, { sessionId: input.sessionId ?? null, exchangeId: input.exchangeId ?? null });
    } catch {
      // A read that cannot be recorded is not served: provenance is part of the grant.
      return NOTHING('failed');
    }
    return { block: result.block, citations: result.citations, reason: 'retrieved' };
  } catch {
    return NOTHING('failed');
  }
}
