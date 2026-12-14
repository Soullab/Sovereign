/**
 * New Work's opening conversation, on the writer's side (founder ruling 2026-12-14: in Ordinary it stays with the Work).
 * While they talk there is no Work yet, so the view holds it; "I'm ready to begin" keeps it with the Work it begins. Nothing is
 * written to browser storage, and a conversation the writer leaves is never saved.
 */
import { apiFetch } from '@/lib/http/apiBase';
import { declaredSanctuaryPosture } from '@/lib/sanctuary/currentClientPosture';

/** One Ordinary exchange with the server's receipt for it. Sanctuary exchanges have no receipt and are never in this list. */
export type KeptExchange = { words: string; reply: string; receipt: string };
export type OpeningToKeep = { openingId: string; exchanges: readonly KeptExchange[] };

/** A fresh id for one opening. `randomUUID` is missing outside secure pages, so the same shape is made from random bytes there. */
export function newOpeningId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40; b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Set in Write's address when a Work has just begun from its conversation, so it opens beside the page. Read once. */
export const OPENING_TALK_PARAM = 'talk';
export const OPENING_TALK_VALUE = 'opening';

/** Resolves only once the server has said the whole conversation is kept. Safe to repeat: the same opening is kept once. */
export async function keepOpeningConversation(manuscriptId: string, opening: OpeningToKeep): Promise<void> {
  const r = await apiFetch(`/api/sovereign/manuscripts/${encodeURIComponent(manuscriptId)}/opening-conversation`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ openingId: opening.openingId, exchanges: opening.exchanges, ...declaredSanctuaryPosture() }),
  });
  if (!r.ok) throw new Error('opening-conversation:' + r.status);
}

export async function deleteOpeningConversation(manuscriptId: string, threadId: string): Promise<boolean> {
  try {
    const r = await apiFetch(
      `/api/sovereign/manuscripts/${encodeURIComponent(manuscriptId)}/opening-conversation?thread=${encodeURIComponent(threadId)}`,
      { method: 'DELETE' });
    return r.ok || r.status === 404;
  } catch { return false; }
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
