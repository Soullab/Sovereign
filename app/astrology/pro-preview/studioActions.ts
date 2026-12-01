/**
 * Pure helpers for the Studio's Stage 1 actions (ASTRO-STUDIO engagement review
 * 2026-12-01): asking MAIA from a table row or an Explore question, keeping a
 * deep reading, and saying plainly whether an answer was kept. No React, no network.
 */
import type { InHand } from './inHand';

/** The widest-screen threshold at which the open tool stays beside MAIA (D2). */
export const WIDE_MIN_PX = 1400;

/** What the ask route binds a deep reading's kept thread to: `ask.<section>.<subject>.<other>`. */
export function deepSubjectKey(subject: string): string {
  return `ask.deep.${subject}.`;
}

/** The note under a kept (or not kept) exchange. Null when the member has turned keeping off. */
export function keptNote(keepOn: boolean, kept: unknown): string | null {
  if (!keepOn) return null;
  if (kept === true) return 'Kept with this chart';
  if (kept === false) return 'Not kept — this answer could not be saved just now';
  return null;
}

/** The latest kept deep reading from GET /api/astrology/pro/conversation, or null. */
export function latestKeptReading(body: unknown): { threadId: string; text: string } | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as { threadId?: unknown; turns?: unknown };
  if (typeof b.threadId !== 'string' || !Array.isArray(b.turns)) return null;
  for (let i = b.turns.length - 1; i >= 0; i--) {
    const a = (b.turns[i] as { a?: unknown } | null)?.a;
    if (typeof a === 'string' && a.trim()) return { threadId: b.threadId, text: a };
  }
  return null;
}

/** The in-hand item a Research row names, or null when it names nothing selectable. */
export function researchBodyTarget(name: unknown): InHand | null {
  return typeof name === 'string' && name.trim() ? { kind: 'body', name } : null;
}
export function researchHouseTarget(house: unknown): InHand | null {
  return typeof house === 'number' && Number.isInteger(house) && house >= 1 && house <= 12 ? { kind: 'house', house } : null;
}
export function researchAspectTarget(a: unknown, b: unknown, type: unknown): InHand | null {
  if (typeof a !== 'string' || typeof b !== 'string' || typeof type !== 'string' || !a || !b || !type) return null;
  return { kind: 'aspect', a, b, type };
}

/** The house MAIA is showing, only when it is exactly one: the Elemental wheel can mark a single house. */
export function singleHighlightedHouse(items: ReadonlyArray<{ kind: string; house?: number }>): number | null {
  const houses = items.filter((i) => i.kind === 'house' && typeof i.house === 'number').map((i) => i.house as number);
  return houses.length === 1 ? houses[0] : null;
}

/** Something MAIA is showing that the Elemental wheel cannot draw (bodies, aspects, several houses). */
export function hasUndrawableHighlights(items: ReadonlyArray<{ kind: string }>): boolean {
  const houses = items.filter((i) => i.kind === 'house').length;
  return items.some((i) => i.kind !== 'house') || houses > 1;
}
