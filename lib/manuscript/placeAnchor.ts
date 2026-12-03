/**
 * WHERE a passage sits, so identical words elsewhere are never mistaken for it.
 *
 * Founder 2026-12-03: "A writer must be able to trust that MAIA is working on the exact passage they intended."
 *
 * The exact-once law says WHICH characters; it cannot say WHERE. If the writer rewrites the passage by hand and the
 * same words happen to stand once somewhere else in the section, exact-once alone would take that other place for the
 * passage. A recovery snapshot knows better: it holds the section as it was when an edit of this conversation was
 * applied, so the few characters on either side of the passage's slot are known. Those are the anchor.
 *
 * ⛔ An anchor only ever REFUSES. It never chooses between two occurrences and never locates a passage that the
 * exact-once law has not already located. A passage found once whose neighbours are not the anchor's is not the
 * passage, and nothing is replaced.
 * ⛔ Deliberately strict: a hand edit within ANCHOR_SPAN characters of the passage also fails the anchor. The writer
 * is then asked to select the passage again, which is recoverable; replacing the wrong words is not.
 * ⚠️ A conversation with no applied edit has no snapshot and therefore no anchor: its original passage is still held
 * by exact-once alone. Closing that needs the place recorded when the conversation opens (a schema change).
 *
 * Pure: no database, no clock. Offsets are UTF-16 code units throughout, on both sides of every comparison.
 */
export const ANCHOR_SPAN = 16;

export interface PlaceAnchor { readonly left: string; readonly right: string }

/** The index of `part` in `body` when it occurs exactly once; otherwise null. */
export function uniqueIndex(body: string, part: string): number | null {
  if (part.length === 0) return null;
  const first = body.indexOf(part);
  if (first < 0 || body.indexOf(part, first + 1) >= 0) return null;
  return first;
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
