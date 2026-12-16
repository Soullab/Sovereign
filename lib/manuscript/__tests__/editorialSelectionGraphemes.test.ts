/**
 * R2 (#1800, Phase 0 crossing X5): the server never accepts a passage
 * selection that cuts through a character as a reader sees it.
 *
 * Phase 0 found `projectEditorialSelection` accepting code-point ranges that
 * split an Arabic shadda, Hebrew niqqud, a Devanagari conjunct, a Thai tone
 * mark, an emoji ZWJ sequence, an NFD accent and CRLF, in 16 of the 16
 * synthetic documents where a split was possible. The selection is refused,
 * never snapped: the server does not silently change what the member chose.
 */
import { projectEditorialSelection } from '@/lib/manuscript/editorialRuntime/selection';

const cp = (s: string) => Array.from(s).length;

/** A range [start, end) in code points that ends one code point inside `cluster`. */
function splitting(body: string, cluster: string): { start: number; end: number } {
  const at = cp(body.slice(0, body.indexOf(cluster)));
  return { start: 0, end: at + 1 };
}

describe.each([
  ['Arabic shadda', 'انتظرت حتى تغيّر الضوء', 'يّ'],
  ['Hebrew niqqud', 'בְּרֵאשִׁית הָיָה הַשֶּׁקֶט', 'בְּ'],
  ['Devanagari conjunct', 'क्षत्रिय और ज्ञान', 'क्ष'],
  ['Thai tone mark', 'แม่น้ำเก็บความลับ', 'ม่'],
  ['emoji ZWJ family', 'Family: 👩‍👩‍👧‍👦 here', '👩‍👩‍👧‍👦'],
  ['NFD accent', 'Café and more', 'é'],
  ['CRLF', 'line one\r\nline two', '\r\n'],
])('%s', (_name, body, cluster) => {
  test('a range ending inside the character is refused', () => {
    expect(projectEditorialSelection(body, splitting(body, cluster)))
      .toEqual({ ok: false, reason: 'selection_splits_grapheme' });
  });
  test('a range starting inside the character is refused', () => {
    const at = cp(body.slice(0, body.indexOf(cluster)));
    expect(projectEditorialSelection(body, { start: at + 1, end: cp(body) }))
      .toEqual({ ok: false, reason: 'selection_splits_grapheme' });
  });
  test('the same character selected whole is accepted, unchanged', () => {
    const at = cp(body.slice(0, body.indexOf(cluster)));
    const r = projectEditorialSelection(body, { start: 0, end: at + cp(cluster) });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.text).toBe(body.slice(0, body.indexOf(cluster) + cluster.length));
  });
});

test('existing refusals keep their reasons and precedence', () => {
  expect(projectEditorialSelection('abc', { start: 2, end: 1 })).toEqual({ ok: false, reason: 'invalid_range' });
  expect(projectEditorialSelection('abc', { start: 1, end: 1 })).toEqual({ ok: false, reason: 'empty_selection' });
  expect(projectEditorialSelection('ab ab', { start: 0, end: 2 })).toEqual({ ok: false, reason: 'selection_ambiguous' });
});

test('plain Latin selections are unaffected', () => {
  expect(projectEditorialSelection('The river kept its counsel.', { start: 4, end: 9 }))
    .toEqual({ ok: true, text: 'river', range: { start: 4, end: 9 } });
});
