/**
 * THE PLACE OF A PASSAGE, followed through the writer's own saves.
 *
 * Founder rulings 2026-12-03 (#1800 comments 7381979945, 7381995530): "Place mark"; "Refuse only if I changed it".
 * Design: #1800 comment 7381962445.
 *
 * A mark is `{ start, length, digest }`: where the passage sits in the section's projected body (UTF-16 code units),
 * and the sha256 of the body the mark was last true for. It holds no manuscript text.
 *
 * Why this and not "find the words again" (`placeAnchor.ts`): re-deriving a place from text cannot tell "the writer
 * rewrote the passage and typed the same words elsewhere" from "the writer inserted text before the passage". Moving
 * the mark at each save can, because each save is one known step from one known body to the next.
 *
 * ⛔ A mark is TRUSTED only when its digest matches the body in hand (`readMark`). A write to the section that did
 * not move the mark changes the body, the digest no longer matches, and the mark is "not known": it degrades to
 * today's rules, never to a wrong place.
 * ⛔ A mark is RETIRED when a save touches the passage itself. That is the writer changing the passage, and the
 * ruling is that "Use it" then refuses until they select it again. Retirement is one-way.
 * ⛔ `moveMark` proves its own result: the characters in the slot before and after must be identical, or it retires.
 *
 * Pure: no database, no clock. NOTHING READS A MARK YET: this module and the write at open ship dark.
 */
import { createHash } from 'node:crypto';

export interface PassageMark { readonly start: number; readonly length: number; readonly digest: string }

export function digestOfBody(body: string): string {
  return createHash('sha256').update(body, 'utf8').digest('hex');
}

/** A mark for `passage` in `body`, when the passage is there exactly once (the opening law already requires that). */
export function markFor(body: string, passage: string): PassageMark | null {
  if (passage.length === 0) return null;
  const first = body.indexOf(passage);
  if (first < 0 || body.indexOf(passage, first + 1) >= 0) return null;
  return { start: first, length: passage.length, digest: digestOfBody(body) };
}

export type MarkReading =
  /** The mark is true for this body: the passage is exactly these characters at this place. */
  | { readonly kind: 'placed'; readonly start: number; readonly text: string }
  /** The body is not the one the mark was last true for. Nothing is known; today's rules decide. */
  | { readonly kind: 'not_known' };

export function readMark(mark: PassageMark, body: string): MarkReading {
  if (digestOfBody(body) !== mark.digest || mark.start + mark.length > body.length) return { kind: 'not_known' };
  return { kind: 'placed', start: mark.start, text: body.slice(mark.start, mark.start + mark.length) };
}

export type MarkMove =
  | { readonly kind: 'moved'; readonly mark: PassageMark }
  /** The save changed the passage itself (or the mark was not true for `oldBody`). One-way. */
  | { readonly kind: 'retired'; readonly reason: 'passage_changed' | 'mark_not_true_for_old_body' };

/**
 * One save: `oldBody` became `newBody`. Where is the passage now?
 *
 * The change is read as ONE stretch: everything between the longest common prefix and the longest common suffix.
 *  - wholly before the passage → the mark shifts by the change in length;
 *  - wholly after it → the mark stays;
 *  - touching it → retired.
 * Text inserted exactly at either edge of the passage is OUTSIDE it (the passage is the words that were selected).
 * A save that changed text on both sides of the passage is one stretch that covers it, and retires the mark: strict,
 * and recoverable by selecting the passage again.
 */
export function moveMark(mark: PassageMark, oldBody: string, newBody: string): MarkMove {
  if (readMark(mark, oldBody).kind !== 'placed') return { kind: 'retired', reason: 'mark_not_true_for_old_body' };
  if (oldBody === newBody) return { kind: 'moved', mark };
  const limit = Math.min(oldBody.length, newBody.length);
  let prefix = 0;
  while (prefix < limit && oldBody.charCodeAt(prefix) === newBody.charCodeAt(prefix)) prefix += 1;
  /* The suffix is measured on its own, NOT capped by the prefix. Where typed text begins or ends with the same
     characters as its neighbour ("Then " before "The harbour"), prefix and suffix overlap and the one stretch of
     change can honestly be placed anywhere in the overlap; capping the suffix would push it into the passage. */
  let suffix = 0;
  while (suffix < limit
    && oldBody.charCodeAt(oldBody.length - 1 - suffix) === newBody.charCodeAt(newBody.length - 1 - suffix)) suffix += 1;
  const end = mark.start + mark.length;
  let start: number;
  if (end <= prefix) start = mark.start;                                                   // change is after
  else if (mark.start >= oldBody.length - suffix) start = mark.start + (newBody.length - oldBody.length); // before
  else return { kind: 'retired', reason: 'passage_changed' };
  /* The proof: the same characters, or nothing. */
  if (newBody.slice(start, start + mark.length) !== oldBody.slice(mark.start, end)) {
    return { kind: 'retired', reason: 'passage_changed' };
  }
  return { kind: 'moved', mark: { start, length: mark.length, digest: digestOfBody(newBody) } };
}
