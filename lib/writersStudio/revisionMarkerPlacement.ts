/**
 * Where a proposed change's marker (Δ1, Δ2 …) sits beside the manuscript page.
 *
 * Walk 2026-12-03 (#1800 comment 7395748757, item 6; seen again at 2cb949c82b): the marker was drawn 34px to the left
 * of the changed word, on the same line, so it sat on the letters of the word before it ("The harb[Δ1] woke"). A writer
 * could not read their own sentence under it.
 *
 * THE RULE. A marker sits in the page's left margin, level with the line its change starts on, and never on the words.
 * When several changes start on the same line, the first (leftmost) takes the place beside the text and each further one
 * steps one place further out. Positions are viewport coordinates, as the layer measures them.
 *
 * ⚠️ The margin beside the page is about one marker wide. A second or third marker on one line therefore reaches over
 *    the edge of the panel to the left of the page. That is off the writer's words, which is the point of the rule; it
 *    is not hidden by this function. Nothing is clamped past `MIN_LEFT`, so with many changes on one line the outermost
 *    markers can share a place.
 *
 * Pure: no DOM, no state.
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
}

/** Room one marker takes, with its gap: the marker is 30px wide at least (p4r1-live.css `.p4r1-revision-marker`). */
export const MARKER_STEP = 34;
export const MIN_LEFT = 10;
/** Two changes are on the same line when their tops are this close; a line of manuscript text is far taller. */
const SAME_LINE = 6;

export function revisionMarkerPlacements(
  anchors: readonly MarkerAnchor[], pageLeft: number,
): Map<number, MarkerPlace> {
  const out = new Map<number, MarkerPlace>();
  if (!Number.isFinite(pageLeft)) return out;
  const ordered = [...anchors]
    .filter((anchor) => Number.isFinite(anchor.left) && Number.isFinite(anchor.top))
    .sort((a, b) => a.top - b.top || a.left - b.left || a.id - b.id);
  let lineTop: number | null = null;
  let onLine = 0;
  for (const anchor of ordered) {
    if (lineTop === null || Math.abs(anchor.top - lineTop) > SAME_LINE) { lineTop = anchor.top; onLine = 0; }
    out.set(anchor.id, {
      left: Math.max(MIN_LEFT, pageLeft - MARKER_STEP * (onLine + 1)),
      top: anchor.top - 1,
    });
    onLine += 1;
  }
  return out;
}
