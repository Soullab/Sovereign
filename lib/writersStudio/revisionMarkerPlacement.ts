/**
 * Where a proposed change's marker (Δ1, Δ2 …) sits beside the manuscript page.
 *
 * Walk 2026-12-03 (#1800 comment 7395748757, item 6; seen again at 2cb949c82b): the marker was drawn 34px to the left
 * of the changed word, on the same line, so it sat on the letters of the word before it ("The harb[Δ1] woke"). A writer
 * could not read their own sentence under it.
 *
 * THE RULE. A marker sits in the page's left margin, level with the line its change starts on, WHILE THE MARGIN HAS
 * ROOM FOR IT. The margin is the space between `marginLeft` (the left edge of the page's own region) and `pageLeft`
 * (where the text starts). On a line with several changes, the leftmost takes the place beside the text and each
 * further one steps outward, as far as the margin holds.
 *
 * ⚠️ WHEN THE MARGIN HAS NO ROOM, THE OLD PLACE (review 2026-12-04). A marker the margin cannot hold sits where it
 *    always did: 34px left of its changed word, which can be on the word before it. That is the defect above, kept for
 *    those markers on purpose, because the two alternatives were worse: stepping further out put markers over the
 *    panel to the left of the page, where they took its clicks; and at phone width (no margin at all) every marker
 *    landed on the same spot, so only one change could be opened. At 1440x900 with the default panels the margin holds
 *    one marker, so this is the second and later change on one line, and every change at phone width.
 *
 * Positions are viewport coordinates, as the layer measures them. Pure: no DOM, no state.
 */
export interface MarkerAnchor {
  readonly id: number;
  /** The first rectangle of the change, in viewport coordinates. */
  readonly left: number;
  readonly top: number;
}

export interface MarkerPlace {
  readonly left: number;
  readonly top: number;
  /** True when the marker is in the margin, off the words. */
  readonly inMargin: boolean;
}

/** Room one marker takes, with its gap: the marker is 30px wide at least (p4r1-live.css `.p4r1-revision-marker`). */
export const MARKER_STEP = 34;
export const MIN_LEFT = 10;
/** Two changes are on the same line when their tops are this close; a line of manuscript text is far taller. */
const SAME_LINE = 6;

export function revisionMarkerPlacements(
  anchors: readonly MarkerAnchor[], pageLeft: number, marginLeft: number,
): Map<number, MarkerPlace> {
  const out = new Map<number, MarkerPlace>();
  const measured = [...anchors]
    .filter((anchor) => Number.isFinite(anchor.left) && Number.isFinite(anchor.top))
    .sort((a, b) => a.top - b.top || a.left - b.left || a.id - b.id);
  const room = Number.isFinite(pageLeft) && Number.isFinite(marginLeft)
    ? Math.max(0, Math.floor((pageLeft - Math.max(marginLeft, MIN_LEFT)) / MARKER_STEP)) : 0;

  /* Lines first, then left to right within a line: two rectangles on one line can differ in `top` by a fraction. */
  const lines: MarkerAnchor[][] = [];
  for (const anchor of measured) {
    const line = lines[lines.length - 1];
    if (line && Math.abs(anchor.top - line[0]!.top) <= SAME_LINE) line.push(anchor);
    else lines.push([anchor]);
  }
  for (const line of lines) {
    line.sort((a, b) => a.left - b.left || a.id - b.id);
    line.forEach((anchor, index) => {
      out.set(anchor.id, index < room
        ? { left: pageLeft - MARKER_STEP * (index + 1), top: anchor.top - 1, inMargin: true }
        : { left: Math.max(MIN_LEFT, anchor.left - MARKER_STEP), top: anchor.top - 1, inMargin: false });
    });
  }
  return out;
}
