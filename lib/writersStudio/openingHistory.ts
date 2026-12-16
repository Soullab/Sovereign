/**
 * The history the arrival route is handed for one New Work exchange, computed the same way in the browser (to send it) and on
 * the server (to check a kept exchange was answered from exactly the kept exchanges before it). Pure; no imports.
 */
export type HistoryTurn = { speaker: 'author' | 'maia'; body: string };

/**
 * The arrival route accepts at most 20 prior turns. A conversation has no question limit, so a long one sends its
 * opening exchange (what's calling them) and the most recent turns, never a refusal.
 */
export const ARRIVAL_HISTORY_WINDOW = 20;
export function arrivalHistoryWindow<T>(turns: readonly T[]): T[] {
  if (turns.length <= ARRIVAL_HISTORY_WINDOW) return [...turns];
  return [...turns.slice(0, 2), ...turns.slice(turns.length - (ARRIVAL_HISTORY_WINDOW - 2))];
}

/** What MAIA was handed before exchange `i` of a kept conversation: the kept exchanges before it, windowed. */
export function historyBefore(exchanges: readonly { words: string; reply: string }[], i: number): HistoryTurn[] {
  return arrivalHistoryWindow(exchanges.slice(0, i).flatMap((x): HistoryTurn[] => [
    { speaker: 'author', body: x.words }, { speaker: 'maia', body: x.reply },
  ]));
}
