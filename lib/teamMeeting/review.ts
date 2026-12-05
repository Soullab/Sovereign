/**
 * After the meeting: the shared review view, private threads and handoff proposals.
 * Every view is for a named participant of THIS meeting; anyone else is refused, which is
 * what keeps one team's meeting out of another's reach.
 */
import { touchesExcluded } from './artifacts';
import { history, presented } from './attribution';
import { allowed, CONSENT_RULE } from './consent';
import type { HandoffProposal, MeetingState, RefusalCode, SharedArtifact, ThreadEntry } from './types';

type Refused = { ok: false; refusal: RefusalCode };

function isParticipant(state: MeetingState, id: string): boolean {
  return state.setup.participants.some((p) => p.id === id);
}

export interface SharedView {
  meetingId: string;
  /** The consent rule in force: a placeholder, never a ratified group-consent design. */
  consentRule: typeof CONSENT_RULE;
  turns: Array<{ turnId: string; at: number; speaker: ReturnType<typeof presented>; text: string; attributionHistory: ReturnType<typeof history> }>;
  artifacts: SharedArtifact[];
  withdrawnCount: number;
}

export function sharedView(state: MeetingState, viewerId: string): { ok: true; view: SharedView } | Refused {
  if (!isParticipant(state, viewerId)) return { ok: false, refusal: 'unknown_participant' };
  // A turn stays in the shared record only while everyone it has been attributed to keeps
  // retain_transcript.
  const turns = state.turns
    .filter((t) => history(state, t.turnId).every((a) => allowed(state, a.speakerId, 'retain_transcript')))
    .map((t) => ({ turnId: t.turnId, at: t.at, speaker: presented(state, t.turnId), text: t.text, attributionHistory: history(state, t.turnId) }));
  const visible = state.artifacts.filter((a) => a.type === 'human_reflection' || !a.withdrawn);
  return {
    ok: true,
    view: {
      meetingId: state.setup.meetingId,
      consentRule: CONSENT_RULE,
      turns,
      artifacts: visible.map((a) => JSON.parse(JSON.stringify(a))),
      withdrawnCount: state.artifacts.length - visible.length,
    },
  };
}

export function privateThread(state: MeetingState, viewerId: string, ownerId: string): { ok: true; entries: ThreadEntry[]; withheldCount: number } | Refused {
  if (!isParticipant(state, viewerId)) return { ok: false, refusal: 'unknown_participant' };
  if (viewerId !== ownerId) return { ok: false, refusal: 'not_owner' };
  // A MAIA reply does not outlive the consent of its sources. It is withheld, counted and
  // kept in state, as withdrawn artifacts are; the owner's own words always remain.
  const all = state.threads[ownerId] ?? [];
  const readable = all.filter((e) => !(e.author === 'maia' && touchesExcluded(state, e.derivedFromTurnIds)));
  return { ok: true, entries: readable.map((e) => ({ ...e, citations: [...e.citations], derivedFromTurnIds: [...e.derivedFromTurnIds] })), withheldCount: all.length - readable.length };
}

export function handoffProposals(state: MeetingState, viewerId: string): { ok: true; proposals: HandoffProposal[] } | Refused {
  if (!isParticipant(state, viewerId)) return { ok: false, refusal: 'unknown_participant' };
  const proposals: HandoffProposal[] = state.artifacts
    .filter((a) => a.type === 'accepted_recognition' && a.kind === 'commitment' && !a.withdrawn)
    .map((a) => ({ proposalId: `handoff-${a.artifactId}`, fromArtifactId: a.artifactId, text: a.text, status: 'awaiting_human_approval' as const, target: null }));
  return { ok: true, proposals };
}
