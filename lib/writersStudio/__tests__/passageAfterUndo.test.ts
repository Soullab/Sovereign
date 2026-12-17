/**
 * Where the conversation's passage sits after Undo (production walk 2026-12-02, #1800 comment 7349141057).
 * ⛔ What must be ABSENT: a place for a passage that is missing, that occurs twice, or that only nearly matches.
 */
import { passagePlaceAfterUndo } from '../passageAfterUndo';

const SECTION = 'Mara kept her mother’s letters in a biscuit tin, unopened, for eleven winters. She knew the handwriting.';

describe('passagePlaceAfterUndo', () => {
  it('finds the passage, in code points', () => {
    const passage = 'Mara kept her mother’s letters in';
    expect(passagePlaceAfterUndo(SECTION, passage)).toEqual({ start: 0, end: Array.from(passage).length });
    const later = 'for eleven winters';
    const start = Array.from(SECTION.slice(0, SECTION.indexOf(later))).length;
    expect(passagePlaceAfterUndo(SECTION, later)).toEqual({ start, end: start + Array.from(later).length });
  });

  it('counts code points, not UTF-16 units, before and inside the passage', () => {
    const body = '🕯️ The lamp 🌊 was lit. The lamp stayed.';
    const passage = '🌊 was lit';
    const place = passagePlaceAfterUndo(body, passage)!;
    expect(Array.from(body).slice(place.start, place.end).join('')).toBe(passage);
  });

  it('⛔ a passage that is not there has no place', () => {
    expect(passagePlaceAfterUndo(SECTION, 'Mara hid her mother’s letters in')).toBeNull();
  });

  it('⛔ a passage that occurs twice has no place: the wrong occurrence would move the conversation', () => {
    expect(passagePlaceAfterUndo('The lamp was lit. The lamp was lit.', 'The lamp was lit.')).toBeNull();
  });

  it.each([
    ['a case difference', 'mara kept her mother’s letters in'],
    ['a straight apostrophe', 'Mara kept her mother\'s letters in'],
    ['a doubled space', 'Mara kept  her mother’s letters in'],
  ])('⛔ %s is not a match: exact bytes, no normalization', (_n, passage) => {
    expect(passagePlaceAfterUndo(SECTION, passage)).toBeNull();
  });

  it('a conversation about the whole section needs no hold', () => {
    expect(passagePlaceAfterUndo(SECTION, SECTION)).toBeNull();
  });

  it('no conversation passage means no place', () => {
    expect(passagePlaceAfterUndo(SECTION, null)).toBeNull();
    expect(passagePlaceAfterUndo(SECTION, undefined)).toBeNull();
    expect(passagePlaceAfterUndo(SECTION, '')).toBeNull();
  });
});
