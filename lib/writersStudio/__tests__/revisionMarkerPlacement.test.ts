/**
 * A proposed change's marker sits in the page margin, never on the writer's words (walk 2026-12-03, item 6).
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { MARKER_STEP, MIN_LEFT, revisionMarkerPlacements } from '../revisionMarkerPlacement';

const PAGE_LEFT = 396;
/* The walk at 1440x900 with the default panels: the page's region starts at 360, its text at 396. Room for one marker. */
const MARGIN_LEFT = 360;

describe('where a change marker sits', () => {
  test('the walk case: a change in the middle of a line is marked in the margin, not on the word before it', () => {
    /* "The harbour woke slowly": "woke" began at x=517; the old marker was drawn at 483, over "harbour". */
    const places = revisionMarkerPlacements([{ id: 1, left: 517, top: 264 }], PAGE_LEFT, MARGIN_LEFT);
    expect(places.get(1)).toEqual({ left: PAGE_LEFT - MARKER_STEP, top: 263, inMargin: true });
  });

  test('changes on different lines each sit in the margin', () => {
    const places = revisionMarkerPlacements(
      [{ id: 1, left: 517, top: 264 }, { id: 2, left: 800, top: 300 }], PAGE_LEFT, MARGIN_LEFT);
    expect(places.get(1)).toEqual({ left: PAGE_LEFT - MARKER_STEP, top: 263, inMargin: true });
    expect(places.get(2)).toEqual({ left: PAGE_LEFT - MARKER_STEP, top: 299, inMargin: true });
  });

  test('⛔ a marker in the margin never reaches the text, and never leaves the page\'s own region', () => {
    const anchors = [
      { id: 1, left: 396, top: 264 }, { id: 2, left: 700, top: 264 }, { id: 3, left: 1000, top: 300 },
      { id: 4, left: 396, top: 336 }, { id: 5, left: 398, top: 337 }, { id: 6, left: 900, top: 338 },
    ];
    for (const marginLeft of [360, 300, 200, 0]) {
      for (const place of revisionMarkerPlacements(anchors, PAGE_LEFT, marginLeft).values()) {
        if (!place.inMargin) continue;
        expect(place.left + MARKER_STEP).toBeLessThanOrEqual(PAGE_LEFT);
        expect(place.left).toBeGreaterThanOrEqual(Math.max(marginLeft, MIN_LEFT));
      }
    }
  });

  test('a second change on one line, with room for one marker, keeps its old place beside its word (review 2026-12-04)', () => {
    /* Stepping it further out put it over the panel left of the page, where it took that panel\'s clicks. */
    const places = revisionMarkerPlacements(
      [{ id: 2, left: 700, top: 266.4 }, { id: 1, left: 517, top: 266.6 }], PAGE_LEFT, MARGIN_LEFT);
    expect(places.get(1)).toEqual({ left: PAGE_LEFT - MARKER_STEP, top: 265.6, inMargin: true });
    expect(places.get(2)).toEqual({ left: 700 - MARKER_STEP, top: 265.4, inMargin: false });
  });

  test('with a wider margin, changes on one line step outward, the leftmost nearest the text', () => {
    const places = revisionMarkerPlacements(
      [{ id: 2, left: 700, top: 266 }, { id: 1, left: 517, top: 264 }], PAGE_LEFT, 300);
    expect(places.get(1)).toMatchObject({ left: PAGE_LEFT - MARKER_STEP, inMargin: true });
    expect(places.get(2)).toMatchObject({ left: PAGE_LEFT - 2 * MARKER_STEP, inMargin: true });
  });

  test('⛔ phone width, no margin: every marker keeps its own old place; no two share a spot (review 2026-12-04)', () => {
    const places = revisionMarkerPlacements(
      [{ id: 1, left: 120, top: 264 }, { id: 2, left: 260, top: 264 }], 16, 0);
    expect(places.get(1)).toEqual({ left: 120 - MARKER_STEP, top: 263, inMargin: false });
    expect(places.get(2)).toEqual({ left: 260 - MARKER_STEP, top: 263, inMargin: false });
  });

  test('an unmeasured margin claims no room: markers keep their old place; an unmeasured change gets none', () => {
    const places = revisionMarkerPlacements([{ id: 1, left: 517, top: 264 }], Number.NaN, Number.NaN);
    expect(places.get(1)).toEqual({ left: 517 - MARKER_STEP, top: 263, inMargin: false });
    expect(revisionMarkerPlacements([{ id: 1, left: Number.NaN, top: 264 }], PAGE_LEFT, MARGIN_LEFT).size).toBe(0);
  });

  test('a marker never leaves the left of the window', () => {
    expect(revisionMarkerPlacements([{ id: 1, left: 20, top: 100 }], 16, 0).get(1)!.left).toBe(MIN_LEFT);
  });

  test('the layer places its markers by this rule, with the margin it measured', () => {
    const layer = readFileSync(join(process.cwd(), 'app/dev/writers-studio-pc3-live/RevisionManuscriptLayer.tsx'), 'utf8');
    expect(layer).toContain('revisionMarkerPlacements(');
    expect(layer).toContain("editor.closest('main')");
    expect(layer).not.toContain('first.left - 34');
  });
});

describe('the composer beside the page keeps clear of "Report a bug"', () => {
  test('the room the hidden footer kept is kept while a conversation is beside the page', () => {
    const css = readFileSync(join(process.cwd(), 'app/dev/writers-studio-p4r1/p4r1-live.css'), 'utf8');
    expect(css).toContain(".p4r1-root .fr-maia:has([data-write-conversation-beside='true']) .fr-mbody{padding-bottom:52px}");
  });
});
