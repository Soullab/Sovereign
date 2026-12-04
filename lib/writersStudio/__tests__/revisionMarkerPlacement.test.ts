/**
 * A proposed change's marker sits in the page margin, never on the writer's words (walk 2026-12-03, item 6).
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { MARKER_STEP, MIN_LEFT, revisionMarkerPlacements } from '../revisionMarkerPlacement';

const PAGE_LEFT = 396;

describe('where a change marker sits', () => {
  test('the walk case: a change in the middle of a line is marked in the margin, not on the word before it', () => {
    /* "The harbour woke slowly": "woke" began at x=517; the old marker was drawn at 483, over "harbour". */
    const places = revisionMarkerPlacements([{ id: 1, left: 517, top: 264 }], PAGE_LEFT);
    expect(places.get(1)).toEqual({ left: PAGE_LEFT - MARKER_STEP, top: 263 });
  });

  test('⛔ no marker starts at or right of the page text, wherever its change is', () => {
    const anchors = [
      { id: 1, left: 396, top: 264 }, { id: 2, left: 700, top: 264 }, { id: 3, left: 1000, top: 300 },
      { id: 4, left: 396, top: 336 }, { id: 5, left: 398, top: 337 }, { id: 6, left: 900, top: 338 },
    ];
    for (const place of revisionMarkerPlacements(anchors, PAGE_LEFT).values()) {
      expect(place.left + MARKER_STEP).toBeLessThanOrEqual(PAGE_LEFT);
    }
  });

  test('changes on the same line each get their own place, the leftmost nearest the text', () => {
    const places = revisionMarkerPlacements(
      [{ id: 2, left: 700, top: 266 }, { id: 1, left: 517, top: 264 }], PAGE_LEFT);
    expect(places.get(1)!.left).toBe(PAGE_LEFT - MARKER_STEP);
    expect(places.get(2)!.left).toBe(PAGE_LEFT - 2 * MARKER_STEP);
  });

  test('changes on different lines both sit beside the text', () => {
    const places = revisionMarkerPlacements(
      [{ id: 1, left: 517, top: 264 }, { id: 2, left: 800, top: 300 }], PAGE_LEFT);
    expect(places.get(1)!.left).toBe(PAGE_LEFT - MARKER_STEP);
    expect(places.get(2)!.left).toBe(PAGE_LEFT - MARKER_STEP);
    expect(places.get(2)!.top).toBe(299);
  });

  test('a marker never leaves the left of the window', () => {
    const places = revisionMarkerPlacements([{ id: 1, left: 40, top: 100 }], 20);
    expect(places.get(1)!.left).toBe(MIN_LEFT);
  });

  test('an unmeasured page or change places nothing', () => {
    expect(revisionMarkerPlacements([{ id: 1, left: 517, top: 264 }], Number.NaN).size).toBe(0);
    expect(revisionMarkerPlacements([{ id: 1, left: Number.NaN, top: 264 }], PAGE_LEFT).size).toBe(0);
  });

  test('the layer places its markers by this rule and no longer beside the changed word', () => {
    const layer = readFileSync(join(process.cwd(), 'app/dev/writers-studio-pc3-live/RevisionManuscriptLayer.tsx'), 'utf8');
    expect(layer).toContain('revisionMarkerPlacements(');
    expect(layer).not.toContain('first.left - 34');
  });
});

describe('the composer beside the page keeps clear of "Report a bug"', () => {
  test('the room the hidden footer kept is kept while a conversation is beside the page', () => {
    const css = readFileSync(join(process.cwd(), 'app/dev/writers-studio-p4r1/p4r1-live.css'), 'utf8');
    expect(css).toContain(".p4r1-root .fr-maia:has([data-write-conversation-beside='true']) .fr-mbody{padding-bottom:52px}");
  });
});
