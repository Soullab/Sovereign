/**
 * WHERE a passage sits, so identical words elsewhere are not taken for it.
 *
 * Founder 2026-12-03: "A writer must be able to trust that MAIA is working on the exact passage they intended."
 *
 * The exact-once law says WHICH characters; it cannot say WHERE. If the writer rewrites the passage by hand and the
 * same words happen to stand once somewhere else in the section, exact-once alone would take that other place for the
 * passage. A recovery snapshot knows better: it holds the section as it was when an edit of this conversation was
 * applied, with the passage at a known offset (its "slot").
 *
 * Two readings of the snapshot, in this order:
 *  1. ALIGNMENT. If everything the writer has changed since lies in one stretch that does not touch the slot, the
 *     slot's position now is known exactly, and the passage is there. A typo fixed right beside the passage is such
 *     a change, and does not disturb it.
 *  2. NEIGHBOURS. If the changes surround the slot (before AND after it), alignment cannot place it. Then the few
 *     characters on either side of the slot must still be the passage's neighbours.
 *
 * ⛔ This only ever REFUSES. It never chooses between two occurrences and never locates a passage the exact-once law
 * has not already located.
 * ⚠️ NOT A PROOF. "The writer rewrote the passage and typed the same words elsewhere" and "the writer inserted text
 * before the passage" can be the same change to the text, and BOTH readings share that: reading 1 places
 * "Intro. P" → "Intro. Q. More. P" as text inserted before P. Where changes surround the slot and its neighbours
 * recur (a refrain, a list), reading 2 can likewise accept identical words. Closing that needs the place tracked through the
 * writer's own edits, which the Studio does not record.
 * ⚠️ A conversation with no applied edit has no snapshot at all: its original passage is held by exact-once alone, and
 * a first "Use it" on the wrong occurrence would then anchor the wrong slot. Closing that needs the place recorded
 * when the conversation opens (a schema change).
 *
 * Pure: no database, no clock. Offsets are UTF-16 code units throughout, on both sides of every comparison.
 */
import { occurrences } from './exactText';

export const ANCHOR_SPAN = 16;

export interface PlaceAnchor { readonly left: string; readonly right: string }

/** The index of `part` in `body` when it occurs exactly once; otherwise null. */
export function uniqueIndex(body: string, part: string): number | null {
  /* The SAME count the applying law uses (`occurrences`, without overlap). A second counter that disagreed on
     self-overlapping text ("again and again" inside "again and again and again") let the place check be skipped
     where the law then found exactly one (review 2026-12-03). */
  return occurrences(body, part) === 1 ? body.indexOf(part) : null;
}

function neighbours(body: string, start: number, length: number): PlaceAnchor {
  return {
    left: body.slice(Math.max(0, start - ANCHOR_SPAN), start),
    right: body.slice(start + length, start + length + ANCHOR_SPAN),
  };
}

/**
 * The anchor of the slot an application wrote into: the neighbours of the text it replaced, in the section as it was
 * just before. Whatever wording has stood in that slot since has these same neighbours, unless the writer changed them.
 * Null when the replaced text is not exactly once in the snapshot (which the applying law forbids; the floor).
 */
export function anchorOfSlot(beforeBody: string, replaced: string): PlaceAnchor | null {
  const at = uniqueIndex(beforeBody, replaced);
  return at === null ? null : neighbours(beforeBody, at, replaced.length);
}

/** Does `body` read `wording` exactly once, in the anchored slot? */
export function readsAtAnchor(body: string, wording: string, anchor: PlaceAnchor): boolean {
  const at = uniqueIndex(body, wording);
  if (at === null) return false;
  const now = neighbours(body, at, wording.length);
  /* An anchor taken at the very start or end of a section is shorter than the span. Text added beyond that edge
     is not a change to the passage's neighbours, so the anchor is compared as far as it reaches and no further.
     ⚠️ At the edge itself the anchor on that side is empty and says nothing; the other side still must hold. */
  return now.left.endsWith(anchor.left) && now.right.startsWith(anchor.right);
}

/**
 * Where a slot of `snapshot` is in `body` now, when one stretch of change that does not touch it accounts for every
 * difference. Null when the slot was touched, or when the changes surround it.
 */
export function slotIndexNow(snapshot: string, slotStart: number, slotLength: number, body: string): number | null {
  const limit = Math.min(snapshot.length, body.length);
  let prefix = 0;
  while (prefix < limit && snapshot.charCodeAt(prefix) === body.charCodeAt(prefix)) prefix += 1;
  /* Measured on its own, not capped by the prefix: where the change begins or ends with the same characters as its
     neighbour, prefix and suffix overlap and the stretch can be placed anywhere in the overlap (`passageMark.ts`). */
  let suffix = 0;
  while (suffix < limit
    && snapshot.charCodeAt(snapshot.length - 1 - suffix) === body.charCodeAt(body.length - 1 - suffix)) suffix += 1;
  if (slotStart + slotLength <= prefix) return slotStart;
  if (slotStart >= snapshot.length - suffix) return slotStart + (body.length - snapshot.length);
  return null;
}

/** A snapshot of the section with the passage at a known offset. */
export interface PlacedPassage { readonly snapshot: string; readonly slotStart: number }

/** The section as an application LEFT it, with the wording it wrote in its slot. Null if the snapshot cannot place it. */
export function placedAfter(beforeBody: string, replaced: string, wording: string): PlacedPassage | null {
  const at = uniqueIndex(beforeBody, replaced);
  return at === null ? null
    : { snapshot: beforeBody.slice(0, at) + wording + beforeBody.slice(at + replaced.length), slotStart: at };
}

/** The section as it was just BEFORE an application, with the text it was about to replace in its slot. */
export function placedBefore(beforeBody: string, replaced: string): PlacedPassage | null {
  const at = uniqueIndex(beforeBody, replaced);
  return at === null ? null : { snapshot: beforeBody, slotStart: at };
}

/** Does `body` read `wording` exactly once, in the slot `placed` knows? Alignment first, then neighbours. */
export function standsInPlace(body: string, wording: string, placed: PlacedPassage): boolean {
  const at = uniqueIndex(body, wording);
  if (at === null) return false;
  const known = slotIndexNow(placed.snapshot, placed.slotStart, wording.length, body);
  if (known !== null) return at === known;
  return readsAtAnchor(body, wording, neighbours(placed.snapshot, placed.slotStart, wording.length));
}
