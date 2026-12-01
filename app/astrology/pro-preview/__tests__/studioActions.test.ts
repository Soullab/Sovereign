import {
  deepSubjectKey, keptNote, latestKeptReading, researchBodyTarget, researchHouseTarget, researchAspectTarget,
  singleHighlightedHouse, hasUndrawableHighlights,
} from '../studioActions';
import { requestFieldsFor } from '../inHand';

describe('deepSubjectKey', () => {
  it('matches what the ask route binds for a deep reading', () => {
    expect(deepSubjectKey('own')).toBe('ask.deep.own.');
    expect(deepSubjectKey('abc-123')).toBe('ask.deep.abc-123.');
  });
});

describe('keptNote', () => {
  it('says kept, not kept, or nothing when keeping is off', () => {
    expect(keptNote(true, true)).toBe('Kept with this chart');
    expect(keptNote(true, false)).toMatch(/^Not kept/);
    expect(keptNote(true, undefined)).toBeNull();
    expect(keptNote(false, true)).toBeNull();
  });
});

describe('latestKeptReading', () => {
  it('returns the last answer of the thread', () => {
    expect(latestKeptReading({ threadId: 't1', turns: [{ q: 'a', a: 'first' }, { q: 'b', a: 'second' }] }))
      .toEqual({ threadId: 't1', text: 'second' });
  });
  it('returns null for no thread, no turns or malformed bodies', () => {
    expect(latestKeptReading({ threadId: null })).toBeNull();
    expect(latestKeptReading({ threadId: 't', turns: [] })).toBeNull();
    expect(latestKeptReading({ threadId: 't', turns: [{ q: 'x', a: '  ' }] })).toBeNull();
    expect(latestKeptReading(null)).toBeNull();
    expect(latestKeptReading('x')).toBeNull();
  });
});

describe('research row targets', () => {
  it('maps a body to a point, an aspect to a typed focus, a house to a focus', () => {
    expect(requestFieldsFor(researchBodyTarget('Moon'))).toEqual({ point: 'Moon' });
    expect(requestFieldsFor(researchAspectTarget('Sun', 'Moon', 'trine')))
      .toEqual({ focus: { kind: 'aspect', a: 'Sun', b: 'Moon', type: 'trine' } });
    expect(requestFieldsFor(researchHouseTarget(4))).toEqual({ focus: { kind: 'house', house: 4 } });
  });
  it('gives nothing for rows that name nothing selectable', () => {
    expect(researchBodyTarget('')).toBeNull();
    expect(researchBodyTarget(undefined)).toBeNull();
    expect(researchHouseTarget(0)).toBeNull();
    expect(researchHouseTarget(13)).toBeNull();
    expect(researchHouseTarget('Unverified')).toBeNull();
    expect(researchHouseTarget(null)).toBeNull();
    expect(researchAspectTarget('Sun', 'Moon', undefined)).toBeNull();
  });
});

describe('Elemental wheel highlights', () => {
  it('marks a house only when exactly one is shown', () => {
    expect(singleHighlightedHouse([{ kind: 'house', house: 7 }])).toBe(7);
    expect(singleHighlightedHouse([{ kind: 'house', house: 7 }, { kind: 'house', house: 8 }])).toBeNull();
    expect(singleHighlightedHouse([{ kind: 'body' }])).toBeNull();
  });
  it('knows when something cannot be drawn there', () => {
    expect(hasUndrawableHighlights([])).toBe(false);
    expect(hasUndrawableHighlights([{ kind: 'house', house: 1 }])).toBe(false);
    expect(hasUndrawableHighlights([{ kind: 'house', house: 1 }, { kind: 'body' }])).toBe(true);
    expect(hasUndrawableHighlights([{ kind: 'house', house: 1 }, { kind: 'house', house: 2 }])).toBe(true);
  });
});
