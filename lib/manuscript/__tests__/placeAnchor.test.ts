/**
 * Where a passage sits (founder 2026-12-03: identical words elsewhere are never mistaken for it).
 * ⛔ What must be ABSENT: any acceptance of words that are not in the slot the applied edit wrote into.
 */
import { ANCHOR_SPAN, anchorOfSlot, readsAtAnchor, uniqueIndex } from '../placeAnchor';

const ORIGINAL = 'The harbour woke slowly,';
const WORDING = 'The harbour woke, boat by boat,';
const before = `She looked out over the water for a long time. ${ORIGINAL} and the salt on the rails caught the first light.`;
const page = (passage: string) => before.replace(ORIGINAL, passage);
const anchor = anchorOfSlot(before, ORIGINAL)!;

test('the anchor is the neighbours of the replaced text, a fixed span on each side', () => {
  expect(anchor).toEqual({ left: ' for a long time. '.slice(-ANCHOR_SPAN), right: ' and the salt on the rails'.slice(0, ANCHOR_SPAN) });
});

test('whatever wording stands in the slot reads at the anchor', () => {
  expect(readsAtAnchor(page(WORDING), WORDING, anchor)).toBe(true);
  expect(readsAtAnchor(page(ORIGINAL), ORIGINAL, anchor)).toBe(true);
});

test('⛔ the slot was rewritten by hand and the same words stand once elsewhere: not the passage', () => {
  const body = `${page('The harbour stirred,')} Much later she wrote: ${WORDING} and stopped.`;
  expect(uniqueIndex(body, WORDING)).not.toBeNull();   // exact-once alone would have accepted it
  expect(readsAtAnchor(body, WORDING, anchor)).toBe(false);
});

test('⛔ the original words survive only inside a hand-changed variant: not the passage', () => {
  const body = page('The harbour woke slowly, boat after boat,');
  expect(uniqueIndex(body, ORIGINAL)).not.toBeNull();
  expect(readsAtAnchor(body, ORIGINAL, anchor)).toBe(false);
});

test.each([
  ['absent', page('The harbour stirred,')],
  ['twice', `${page(WORDING)} ${WORDING}`],
  ['a neighbour on the left changed', page(WORDING).replace('long time.', 'long while.')],
  ['a neighbour on the right changed', page(WORDING).replace('and the salt', 'while the salt')],
])('⛔ %s: refused', (_n, body) => {
  expect(readsAtAnchor(body, WORDING, anchor)).toBe(false);
});

test('changes beyond the span, before or after, do not disturb it', () => {
  expect(readsAtAnchor(`A new opening line. ${page(WORDING)} A new closing line.`.replace('She looked', 'He looked'), WORDING, anchor)).toBe(true);
});

describe('at the edge of a section', () => {
  const edge = `${ORIGINAL} and the salt on the rails caught the first light.`;
  const edgeAnchor = anchorOfSlot(edge, ORIGINAL)!;
  test('the anchor is shorter there, and text added beyond the edge does not break it', () => {
    expect(edgeAnchor.left).toBe('');
    expect(readsAtAnchor(`A line added above. ${edge.replace(ORIGINAL, WORDING)}`, WORDING, edgeAnchor)).toBe(true);
  });
  test('⛔ the side that has neighbours must still hold', () => {
    expect(readsAtAnchor(edge.replace(ORIGINAL, WORDING).replace('and the salt', 'while the salt'), WORDING, edgeAnchor)).toBe(false);
  });
});

test('no anchor from a snapshot that does not hold the replaced text exactly once; an empty wording is never located', () => {
  expect(anchorOfSlot(before, 'not there')).toBeNull();
  expect(anchorOfSlot(`${ORIGINAL} ${ORIGINAL}`, ORIGINAL)).toBeNull();
  expect(uniqueIndex(before, '')).toBeNull();
});
