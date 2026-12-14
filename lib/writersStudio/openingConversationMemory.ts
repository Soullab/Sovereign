/**
 * New Work's opening conversation, held in this browser tab's memory only, so the writer can go from Write back to the
 * conversation it began from. Founder Q1 (2026-11-11) stands: the conversation is never stored. Nothing here reaches
 * the server, localStorage or sessionStorage; a reload or a closed tab lets it go. One conversation at a time: the
 * newest New Work replaces the one before it.
 */
export type OpeningTurn = { speaker: 'author' | 'maia'; body: string };

type Held = { turns: OpeningTurn[]; manuscriptId: string | null };

let held: Held | null = null;

/** The writer is leaving the conversation for Write. Not yet tied to a page: the Work is being created. */
export function holdOpeningConversation(turns: readonly OpeningTurn[]): void {
  held = turns.length > 0 ? { turns: [...turns], manuscriptId: null } : null;
}

/** The Work's first writing place now exists: the held conversation belongs to it. */
export function attachOpeningConversation(manuscriptId: string): void {
  if (held && held.manuscriptId === null) held = { ...held, manuscriptId };
}

/** The conversation that began this writing, if this tab still holds it. */
export function openingConversationFor(manuscriptId: string | null | undefined): readonly OpeningTurn[] | null {
  if (!held || !manuscriptId || held.manuscriptId !== manuscriptId) return null;
  return held.turns;
}

/** The conversation as it now stands, after the writer came back and said more. */
export function updateOpeningConversation(manuscriptId: string, turns: readonly OpeningTurn[]): void {
  if (held && held.manuscriptId === manuscriptId) held = { turns: [...turns], manuscriptId };
}

export function releaseOpeningConversation(): void {
  held = null;
}

/**
 * The arrival route accepts at most 20 prior turns. A conversation has no question limit, so a long one sends its
 * opening exchange (what's calling them) and the most recent turns, never a refusal.
 */
export const ARRIVAL_HISTORY_WINDOW = 20;
export function arrivalHistoryWindow<T>(turns: readonly T[]): T[] {
  if (turns.length <= ARRIVAL_HISTORY_WINDOW) return [...turns];
  return [...turns.slice(0, 2), ...turns.slice(turns.length - (ARRIVAL_HISTORY_WINDOW - 2))];
}
