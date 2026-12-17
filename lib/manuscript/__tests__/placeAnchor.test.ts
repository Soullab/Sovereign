/**
 * Where a passage sits (founder 2026-12-03: identical words elsewhere are never mistaken for it).
 * ⛔ What must be ABSENT: any acceptance of words that are not in the slot the applied edit wrote into.
 */
import { ANCHOR_SPAN, anchorOfSlot, placedAfter, placedBefore, readsAtAnchor, slotIndexNow, standsInPlace, uniqueIndex } from '../placeAnchor';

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

/* Review 2026-12-03: neighbours alone were both too strict (a typo beside the passage broke it) and too loose. */
describe('standsInPlace: alignment first, then neighbours', () => {
  const placed = placedAfter(before, ORIGINAL, WORDING)!;
  const now = page(WORDING);

  test('the snapshot it reads is the section as the edit left it', () => {
    expect(placed).toEqual({ snapshot: now, slotStart: before.indexOf(ORIGINAL) });
    expect(placedBefore(before, ORIGINAL)).toEqual({ snapshot: before, slotStart: before.indexOf(ORIGINAL) });
    expect(placedAfter(before, 'not there', WORDING)).toBeNull();
  });

  test('untouched: in place', () => {
    expect(standsInPlace(now, WORDING, placed)).toBe(true);
  });

  test.each([
    ['a typo fixed right after the passage', now.replace('and the salt', 'and then the salt')],
    ['text typed right before it that begins with the passage’s own first letters', now.replace(WORDING, `Then ${WORDING}`)],
    ['a word changed right before the passage', now.replace('long time.', 'long while.')],
    ['a line added far above', `A new opening line. ${now}`],
    ['a line added far below', `${now} A new closing line.`],
  ])('one stretch of change that does not touch the slot (%s): still in place', (_n, body) => {
    expect(slotIndexNow(placed.snapshot, placed.slotStart, WORDING.length, body)).toBe(body.indexOf(WORDING));
    expect(standsInPlace(body, WORDING, placed)).toBe(true);
  });

  test('changes on BOTH sides, neither beside the passage: placed by its neighbours', () => {
    const body = `A new opening line. ${now} A new closing line.`;
    expect(slotIndexNow(placed.snapshot, placed.slotStart, WORDING.length, body)).toBeNull();
    expect(standsInPlace(body, WORDING, placed)).toBe(true);
  });

  test('⛔ the slot rewritten by hand and the same words once elsewhere: not in place', () => {
    const body = `${page('The harbour stirred,')} Much later she wrote: ${WORDING} and stopped.`;
    expect(standsInPlace(body, WORDING, placed)).toBe(false);
  });

  test('⛔ the original sought after every edit was undone, the slot rewritten, the original once elsewhere: not in place', () => {
    const body = `${page('The harbour stirred,')} As she once wrote: ${ORIGINAL} no more.`;
    expect(standsInPlace(body, ORIGINAL, placedBefore(before, ORIGINAL)!)).toBe(false);
  });

  test.each([['absent', page('The harbour stirred,')], ['twice', `${now} ${WORDING}`]])('⛔ %s: not in place', (_n, body) => {
    expect(standsInPlace(body, WORDING, placed)).toBe(false);
  });

  test('⚠️ KNOWN LIMIT, recorded not hidden: changes surround the slot and its neighbours recur (a refrain)', () => {
    const line = (w: string) => `She said: the river runs ${w}.\n`;
    const snap = `He heard it.\n${line('cold')}${line('warm')}${line('go')}`;
    const refrain = placedBefore(snap, 'cold')!;
    const body = `He heard it.\n${line('deep')}${line('cold')}${line('go')}`;
    /* The writer moved "cold" to the second line by hand. Text alone cannot tell that from the passage moving. */
    expect(standsInPlace(body, 'cold', refrain)).toBe(true);
  });
});

/* Review 2026-12-03: one counter. A second, overlapping count let the place check be skipped on self-overlapping text. */
test('uniqueIndex counts as the applying law does (without overlap): "again and again" inside "again and again and again" is ONE', () => {
  const W = 'again and again';
  const elsewhere = 'It came again and again and again.';
  expect(uniqueIndex(elsewhere, W)).toBe(elsewhere.indexOf(W));
  const snap = `She tried ${W}, he said. The end.`;
  const placed = placedAfter(snap.replace(W, 'once'), 'once', W)!;
  const body = `${snap.replace(`${W},`, 'twice,')} ${elsewhere}`;
  /* The slot was rewritten by hand; the wording stands once, elsewhere. It is located, checked, and refused. */
  expect(standsInPlace(body, W, placed)).toBe(false);
});
