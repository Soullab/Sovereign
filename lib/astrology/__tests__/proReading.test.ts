import {
  READING_MAX_BLOCKS, READING_MAX_TEXT, appendBlocks, evidenceOffers, isOversize, recheckEvidence, splitMaiaText,
  validateReadingDoc, type ChartFacts, type ReadingDoc,
} from '../proReading';

const AT = '2026-12-06T10:00:00.000Z';
const doc = (blocks: unknown[]) => ({ v: 1, blocks });
const text = (id: string, t = 'hello') => ({ id, kind: 'text', text: t });

const facts: ChartFacts = {
  points: [
    { name: 'Moon', sign: 'Sagittarius', degree: 20.65, house: 8 },
    { name: 'Neptune', sign: 'Capricorn', degree: 21.1, house: 9 },
    { name: 'Ascendant', sign: 'Leo', degree: 3.2, house: null },
  ],
  aspects: [{ a: 'Moon', b: 'Neptune', type: 'trine', orb: 0.45 }],
  houses: [{ n: 8, sign: 'Scorpio', degree: 12.3, holds: ['Moon'] }],
};

describe('validateReadingDoc', () => {
  it('accepts well-formed blocks of every kind and returns a rebuilt copy', () => {
    const input = doc([
      text('a'),
      { id: 'b', kind: 'evidence', ref: { type: 'body', name: 'Moon' }, label: 'Moon in Sagittarius 20.65°, house 8' },
      { id: 'c', kind: 'evidence', ref: { type: 'aspect', a: 'Moon', b: 'Neptune', aspect: 'trine' }, label: 'x' },
      { id: 'd', kind: 'evidence', ref: { type: 'house', n: 8 }, label: 'House 8' },
      { id: 'e', kind: 'maia', text: 'A passage.', at: AT },
    ]);
    const result = validateReadingDoc(input);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.doc).toEqual(input);
  });

  it('rejects unknown keys at every level', () => {
    expect(validateReadingDoc({ ...doc([]), extra: 1 })).toEqual({ ok: false, error: 'unexpected_field' });
    expect(validateReadingDoc(doc([{ ...text('a'), owner: 'x' }]))).toEqual({ ok: false, error: 'unexpected_field' });
    expect(validateReadingDoc(doc([{ id: 'b', kind: 'evidence', ref: { type: 'body', name: 'Moon', x: 1 }, label: 'l' }])))
      .toEqual({ ok: false, error: 'invalid_ref' });
  });

  it('rejects a maia block carrying extra fields, and one with no time or text', () => {
    expect(validateReadingDoc(doc([{ id: 'e', kind: 'maia', text: 'x', at: AT, edited: true }])).ok).toBe(false);
    expect(validateReadingDoc(doc([{ id: 'e', kind: 'maia', text: 'x', at: AT, label: 'mine' }])).ok).toBe(false);
    expect(validateReadingDoc(doc([{ id: 'e', kind: 'maia', text: 'x' }])).ok).toBe(false);
    expect(validateReadingDoc(doc([{ id: 'e', kind: 'maia', text: '  ', at: AT }])).ok).toBe(false);
    expect(validateReadingDoc(doc([{ id: 'e', kind: 'maia', text: 'x', at: 'yesterday' }])).ok).toBe(false);
  });

  it('rejects malformed refs', () => {
    const bad = [
      { type: 'body', name: 'Vulcan' },
      { type: 'aspect', a: 'Moon', b: 'Moon', aspect: 'trine' },
      { type: 'aspect', a: 'Moon', b: 'Sun', aspect: 'grand-trine' },
      { type: 'house', n: 13 }, { type: 'house', n: 1.5 }, { type: 'planet', name: 'Moon' }, 'Moon', null,
    ];
    for (const ref of bad) {
      expect(validateReadingDoc(doc([{ id: 'b', kind: 'evidence', ref, label: 'l' }]))).toEqual({ ok: false, error: 'invalid_ref' });
    }
  });

  it('refuses oversize documents and marks them as oversize', () => {
    const many = Array.from({ length: READING_MAX_BLOCKS + 1 }, (_, i) => text('i' + i));
    const tooMany = validateReadingDoc(doc(many));
    expect(tooMany).toEqual({ ok: false, error: 'too_many_blocks' });
    const longOne = validateReadingDoc(doc([text('a', 'x'.repeat(READING_MAX_TEXT + 1))]));
    expect(longOne).toEqual({ ok: false, error: 'block_too_long' });
    const total = validateReadingDoc(doc(Array.from({ length: 16 }, (_, i) => text('t' + i, 'x'.repeat(READING_MAX_TEXT)))));
    expect(total).toEqual({ ok: false, error: 'reading_too_long' });
    for (const r of [tooMany, longOne, total]) expect(r.ok === false && isOversize(r.error)).toBe(true);
    expect(isOversize('invalid_ref')).toBe(false);
  });

  it('refuses bad or duplicate ids and unknown kinds', () => {
    expect(validateReadingDoc(doc([text('has space')]))).toEqual({ ok: false, error: 'invalid_id' });
    expect(validateReadingDoc(doc([text('x'.repeat(25))]))).toEqual({ ok: false, error: 'invalid_id' });
    expect(validateReadingDoc(doc([text('a'), text('a')]))).toEqual({ ok: false, error: 'duplicate_id' });
    expect(validateReadingDoc(doc([{ id: 'a', kind: 'html', text: '<b>' }]))).toEqual({ ok: false, error: 'invalid_block' });
    expect(validateReadingDoc({ v: 2, blocks: [] }).ok).toBe(false);
  });
});

describe('recheckEvidence', () => {
  const stored: ReadingDoc = {
    v: 1,
    blocks: [
      text('t') as never,
      { id: 'b', kind: 'evidence', ref: { type: 'body', name: 'Moon' }, label: 'Moon in Sagittarius 20.65°, house 8' },
      { id: 'a', kind: 'evidence', ref: { type: 'aspect', a: 'Neptune', b: 'Moon', aspect: 'trine' }, label: 'Neptune trine Moon, orb 0.5°' },
      { id: 'h', kind: 'evidence', ref: { type: 'house', n: 8 }, label: 'House 8, Scorpio 5.00° cusp, holding Moon' },
      { id: 'x', kind: 'evidence', ref: { type: 'aspect', a: 'Moon', b: 'Neptune', aspect: 'square' }, label: 'Moon square Neptune, orb 2.0°' },
      { id: 'g', kind: 'evidence', ref: { type: 'body', name: 'Chiron' }, label: 'Chiron in Aries 1.00°, house 1' },
    ],
  };
  const byId = Object.fromEntries(recheckEvidence(stored, facts).map((c) => [c.blockId, c]));

  it('reports only evidence blocks', () => {
    expect(Object.keys(byId).sort()).toEqual(['a', 'b', 'g', 'h', 'x']);
  });
  it('is ok with the current label when the fact is still there, in either order of an aspect', () => {
    expect(byId.b).toEqual({ blockId: 'b', status: 'ok', label: 'Moon in Sagittarius 20.65°, house 8', changed: false });
    expect(byId.a).toMatchObject({ status: 'ok', label: 'Neptune trine Moon, orb 0.5°', changed: false });
  });
  it('says changed, without rewriting, when a cusp moved', () => {
    expect(byId.h).toMatchObject({ status: 'ok', changed: true });
    expect(stored.blocks[3]).toMatchObject({ label: 'House 8, Scorpio 5.00° cusp, holding Moon' });
  });
  it('is absent when the aspect is no longer in the calculation or the body is missing', () => {
    expect(byId.x).toEqual({ blockId: 'x', status: 'absent' });
    expect(byId.g).toEqual({ blockId: 'g', status: 'absent' });
  });
});

describe('evidence offers and MAIA passages', () => {
  it('a body offers itself and each of its aspects; a declination parallel offers nothing', () => {
    const offers = evidenceOffers({ kind: 'body', name: 'Moon' }, facts);
    expect(offers.map((o) => o.ref.type)).toEqual(['body', 'aspect']);
    expect(offers[0].label).toBe('Moon in Sagittarius 20.65°, house 8');
    expect(evidenceOffers({ kind: 'parallel', a: 'Moon', b: 'Sun' }, facts)).toEqual([]);
    expect(evidenceOffers(null, facts)).toEqual([]);
  });
  it('splits a long answer on paragraphs without changing its words, and refuses to overfill', () => {
    const para = 'word '.repeat(300).trim();
    const parts = splitMaiaText([para, para, para].join('\n\n'), 1600);
    expect(parts.length).toBe(3);
    expect(parts.join('\n\n')).toBe([para, para, para].join('\n\n'));
    const full: ReadingDoc = { v: 1, blocks: Array.from({ length: READING_MAX_BLOCKS }, (_, i) => ({ id: 'f' + i, kind: 'text' as const, text: '' })) };
    expect(appendBlocks(full, [{ id: 'z', kind: 'maia', text: 'x', at: AT }])).toBeNull();
  });
});
