/**
 * Typed artifacts (canon: SESSION_ROOM_LIVING_ENCOUNTER). MAIA output is only ever an
 * `ai_candidate`. Only a human act makes an `accepted_recognition`. A
 * `developmental_synthesis` is never created in H1 (no longitudinal evidence exists).
 */
import { everAttributed } from './attribution';
import { excludedFromMaia } from './consent';
import type { AiCandidate, Grounding, MeetingState } from './types';

/**
 * Brief rule 9: grounding means attached materials. A citation naming anything MAIA was not
 * shown makes a reply 'ungrounded'. A reply is 'grounded' only if every citation is known
 * and at least one names an attached material; citing only meeting turns is 'uncited'.
 */
export function grounding(citations: string[], citableTurnIds: string[], materialIds: string[]): Grounding {
  if (citations.length === 0) return 'uncited';
  const turns = new Set(citableTurnIds);
  const materials = new Set(materialIds);
  if (!citations.every((c) => turns.has(c) || materials.has(c))) return 'ungrounded';
  return citations.some((c) => materials.has(c)) ? 'grounded' : 'uncited';
}

/** Does any of these turns belong (at any point of its attribution) to an excluded person? */
export function touchesExcluded(state: MeetingState, turnIds: string[], excluded = excludedFromMaia(state)): boolean {
  return turnIds.some((t) => [...everAttributed(state, t)].some((p) => excluded.has(p)));
}

export function newCandidate(fields: Omit<AiCandidate, 'type' | 'label' | 'withdrawn' | 'withdrawnReason'>): AiCandidate {
  return { type: 'ai_candidate', label: 'MAIA candidate (provisional)', withdrawn: false, withdrawnReason: null, ...fields };
}

/**
 * Withdraw every candidate, and every recognition accepted from one, that derives from a
 * turn attributed to someone whose consent no longer covers it. Withdrawn artifacts stay
 * in state, marked, and their ids go into the trace; they leave the shared view and the
 * handoff proposals. Nothing is silently deleted. Run after every event that creates or
 * could expose derived output.
 */
export function refreshWithdrawals(state: MeetingState): string[] {
  const excluded = excludedFromMaia(state);
  const withdrawn: string[] = [];
  for (const a of state.artifacts) {
    if (a.type === 'human_reflection' || a.withdrawn) continue;
    if (touchesExcluded(state, a.derivedFromTurnIds, excluded)) {
      a.withdrawn = true;
      a.withdrawnReason = 'consent_no_longer_covers_a_source_turn';
      withdrawn.push(a.artifactId);
    }
  }
  return withdrawn;
}

export function findArtifact(state: MeetingState, artifactId: string) {
  return state.artifacts.find((a) => a.artifactId === artifactId);
}
