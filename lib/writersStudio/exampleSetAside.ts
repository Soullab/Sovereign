/**
 * Declined examples ("Not this one"), remembered on this device per conversation.
 *
 * Founder 2026-12-02: a declined suggestion stays declined. Before this it was held only while the conversation was on screen,
 * keyed by bare reply number, so it was forgotten on reload and could hide the same reply number of a DIFFERENT conversation
 * (second independent review, finding 7).
 *
 * What is kept: reply numbers only, under the conversation's id. No words, no manuscript text, nothing about who the writer is.
 * Nothing is sent to MAIA or to the server. With no conversation id (nothing has been kept yet, or Sanctuary, where no
 * conversation is stored) nothing is written and nothing is read.
 *
 * It lives here, not in WorkConversation.tsx, because that file may never touch browser storage (workConversation.test.ts:
 * "identity is server truth, never browser storage"). The same split as editingLatitude.ts.
 */
const KEY = (threadId: string) => `ws:example-set-aside:${threadId}`;

export function readSetAside(threadId: string | null): ReadonlySet<number> {
  if (!threadId || typeof window === 'undefined') return new Set();
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(KEY(threadId)) ?? '[]');
    return new Set(Array.isArray(raw) ? raw.filter((n): n is number => Number.isSafeInteger(n) && n >= 0) : []);
  } catch { return new Set(); }
}

export function writeSetAside(threadId: string | null, indexes: ReadonlySet<number>): void {
  if (!threadId || typeof window === 'undefined') return;
  try { window.localStorage.setItem(KEY(threadId), JSON.stringify([...indexes])); } catch { /* a full or blocked store only loses the memory */ }
}
