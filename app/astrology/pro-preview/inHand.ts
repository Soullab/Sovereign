/**
 * The one thing the astrologer has in hand on the natal chart, and what MAIA
 * points back at (ASTRO-PRO-MAIA-RELATIONAL, founder-authorized 2026-12-01).
 * Pure: no React, no network. The request fields and the highlight model are
 * derived here so they can be tested without a browser.
 */
import type { ProAskFocus, ProShowItem } from '@/lib/astrology/proAskFocus';

export type InHand =
  | { kind: 'body'; name: string }
  | { kind: 'aspect'; a: string; b: string; type?: string }
  | { kind: 'parallel'; a: string; b: string; type?: string }
  | { kind: 'house'; house: number };

/** Fields of the ask request for what is in hand: a body goes as `point`, the rest as `focus`. */
export function requestFieldsFor(item: InHand | null): { point?: string; focus?: ProAskFocus } {
  if (!item) return {};
  if (item.kind === 'body') return { point: item.name };
  if (item.kind === 'house') return { focus: { kind: 'house', house: item.house } };
  // An aspect carries the type the grid showed, so one shown under the member's
  // own orbs can be checked by the server against that type's angle.
  if (item.kind === 'aspect' && item.type) return { focus: { kind: 'aspect', a: item.a, b: item.b, type: item.type } };
  return { focus: { kind: item.kind, a: item.a, b: item.b } };
}

/**
 * Sections whose answers are read against the natal chart, so the natal
 * selection goes with the question and MAIA's highlights land on the natal
 * wheel (M1 context integrity, 2026-12-02). The server accepts a point and a
 * focus for exactly these sections.
 */
const NATAL_GROUNDED = new Set(['natal', 'transits', 'progressed']);
export function usesNatalSelection(section: string): boolean {
  return NATAL_GROUNDED.has(section);
}

/** In the astrologer's words: "the Sun conjunction Moon", "house 4", "Venus". */
export function describeInHand(item: InHand): string {
  switch (item.kind) {
    case 'body': return item.name;
    case 'house': return `house ${item.house}`;
    case 'aspect': return `the ${item.a} ${item.type ?? 'aspect to'} ${item.b}`;
    case 'parallel': return `the ${item.a} ${item.type ?? 'parallel'} ${item.b} in declination`;
  }
}

export function sameInHand(x: InHand | null, y: InHand | null): boolean {
  if (!x || !y) return x === y;
  if (x.kind !== y.kind) return false;
  if (x.kind === 'body' && y.kind === 'body') return x.name === y.name;
  if (x.kind === 'house' && y.kind === 'house') return x.house === y.house;
  if ((x.kind === 'aspect' || x.kind === 'parallel') && (y.kind === 'aspect' || y.kind === 'parallel')) {
    return pairMatches(x.a, x.b, y.a, y.b);
  }
  return false;
}

export function pairMatches(a1: string, b1: string, a2: string, b2: string): boolean {
  return (a1 === a2 && b1 === b2) || (a1 === b2 && b1 === a2);
}

/** How MAIA's show items read aloud or in a label: "Moon", "Moon trine Neptune", "house 4". */
export function describeShowItem(item: ProShowItem): string {
  if (item.kind === 'body') return item.name;
  if (item.kind === 'house') return `house ${item.house}`;
  return `${item.a} ${item.type} ${item.b}`;
}

/** Keep only well-formed show items from a server reply; the server has already validated them against the chart. */
export function parseShowItems(value: unknown): ProShowItem[] {
  if (!Array.isArray(value)) return [];
  const out: ProShowItem[] = [];
  for (const raw of value.slice(0, 6)) {
    if (!raw || typeof raw !== 'object') continue;
    const v = raw as Record<string, unknown>;
    if (v.kind === 'body' && typeof v.name === 'string' && v.name) out.push({ kind: 'body', name: v.name });
    else if (v.kind === 'house' && Number.isInteger(v.house) && (v.house as number) >= 1 && (v.house as number) <= 12) {
      out.push({ kind: 'house', house: v.house as number });
    } else if (v.kind === 'aspect' && typeof v.a === 'string' && typeof v.b === 'string' && typeof v.type === 'string') {
      out.push({ kind: 'aspect', a: v.a, b: v.b, type: v.type });
    }
  }
  return out;
}

export interface HighlightModel {
  active: boolean;
  bodies: ReadonlySet<string>;
  houses: ReadonlySet<number>;
  aspects: ReadonlyArray<{ a: string; b: string; type: string }>;
}

export function buildHighlightModel(items: readonly ProShowItem[]): HighlightModel {
  const bodies = new Set<string>();
  const houses = new Set<number>();
  const aspects: Array<{ a: string; b: string; type: string }> = [];
  for (const item of items) {
    if (item.kind === 'body') bodies.add(item.name);
    else if (item.kind === 'house') houses.add(item.house);
    else aspects.push({ a: item.a, b: item.b, type: item.type });
  }
  return { active: items.length > 0, bodies, houses, aspects };
}

export function aspectHighlighted(model: HighlightModel, a: string, b: string, type: string): boolean {
  return model.aspects.some((x) => x.type === type && pairMatches(x.a, x.b, a, b));
}

/** Item-aware ways in, shown first when something is in hand. They fill the box; the member sends. */
export function inHandStarters(item: InHand | null, mentor: boolean): string[] {
  if (!item) return [];
  const where = 'Show me where this sits on the wheel.';
  switch (item.kind) {
    case 'aspect':
      return mentor
        ? ['How do astrologers weigh an aspect like this, and what does orb change?', where]
        : ['What does this aspect mean here?', where];
    case 'parallel':
      return mentor
        ? ['How do parallels and contraparallels work, and how do they differ from aspects by sign?', where]
        : ['What does this parallel add to the picture?', where];
    case 'house':
      return mentor
        ? ['How does this house work in Spiralogic?', 'How do traditions read a house by what it holds and what rules it?']
        : ['How does this house work in Spiralogic?', 'What is happening in this house here?', where];
    case 'body':
      return mentor
        ? [`How do astrologers read ${item.name} by sign, house and aspect?`, where]
        : [`What stands out about ${item.name} here?`, where];
  }
}

/** Plain text for speech: no markdown marks read out as symbols. */
export function plainForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/[*_]{1,2}([^*_\n]+)[*_]{1,2}/g, '$1')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

/** The member's plain words for a failed voice request, by HTTP status. */
export function voiceStatusMessage(status: number): string {
  if (status === 410) return 'Voice isn’t switched on here yet. You can type your question.';
  if (status === 401) return 'Please sign in again to use voice.';
  if (status === 413) return 'That recording was too long. Try a shorter one.';
  return 'Voice didn’t work just now. You can type your question.';
}

/** The member's plain words for a microphone failure, by DOMException name. */
export function micErrorMessage(name: string | undefined): string {
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Microphone access is blocked. Allow it in your browser’s settings, or type your question.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone was found. You can type your question.';
  if (name === 'NotReadableError') return 'The microphone is in use by something else. You can type your question.';
  return 'The microphone could not start. You can type your question.';
}

/** Add a transcript to what is already in the box, within the box's limit. */
export function mergeTranscript(existing: string, transcript: string, max = 600): string {
  const base = existing.trim();
  return (base ? `${base} ${transcript.trim()}` : transcript.trim()).slice(0, max);
}

/** An Explore suggestion fills an empty box, or goes on a new line under the member's own draft. */
export function mergeSuggestion(existing: string, suggestion: string, max = 600): string {
  const base = existing.trim();
  const add = suggestion.trim();
  if (!base) return add.slice(0, max);
  if (base.includes(add)) return existing;
  return `${base}\n${add}`.slice(0, max);
}
