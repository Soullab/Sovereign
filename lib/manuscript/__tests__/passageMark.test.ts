/**
 * The place of a passage, followed through saves (founder rulings 2026-12-03).
 * ⛔ What must be ABSENT: a mark that points at characters other than the passage's own.
 */
import { digestOfBody, markFor, moveMark, readMark, type PassageMark } from '../passageMark';

const P = 'The harbour woke slowly,';
const body = `She looked out for a long time. ${P} and the salt on the rails caught the light.`;
const mark = markFor(body, P)!;
const moved = (m: PassageMark, a: string, b: string) => {
  const r = moveMark(m, a, b);
  if (r.kind !== 'moved') throw new Error(`retired: ${r.reason}`);
  return r.mark;
};
const passageAt = (m: PassageMark, b: string) => { const r = readMark(m, b); return r.kind === 'placed' ? r.text : null; };

describe('markFor', () => {
  it('marks a passage that is there exactly once, with the digest of that body and no text', () => {
    expect(mark).toEqual({ start: body.indexOf(P), length: P.length, digest: digestOfBody(body) });
    expect(Object.keys(mark).sort()).toEqual(['digest', 'length', 'start']);
  });
  it.each([['absent', 'nothing here'], ['twice', `${P} ${P}`]])('⛔ %s: no mark', (_n, b) => {
    expect(markFor(b, P)).toBeNull();
  });
  it('⛔ an empty passage has no place', () => { expect(markFor(body, '')).toBeNull(); });
});

describe('readMark: trusted only for the body it was last true for', () => {
  it('the same body: the passage, at its place', () => {
    expect(readMark(mark, body)).toEqual({ kind: 'placed', start: mark.start, text: P });
  });
  it('⛔ any other body, even one character different or the same length: not known', () => {
    expect(readMark(mark, body.replace('salt', 'silt'))).toEqual({ kind: 'not_known' });
    expect(readMark(mark, `${body} `)).toEqual({ kind: 'not_known' });
  });
});

describe('moveMark: one save', () => {
  it.each([
    ['text added far above', `A new opening. ${body}`],
    ['text removed above', body.replace('for a long time', 'long')],
    ['a word changed right before the passage', body.replace('time. The', 'while. The')],
    ['text typed immediately before the passage', body.replace(P, `Then ${P}`)],
    ['a typo fixed right after the passage', body.replace('and the salt', 'and then the salt')],
    ['text typed immediately after the passage', body.replace(P, `${P} quietly,`)],
    ['text added far below', `${body} A new closing line.`],
    ['nothing changed', body],
  ])('%s: the mark follows, and still reads the passage', (_n, next) => {
    const m = moved(mark, body, next);
    expect(passageAt(m, next)).toBe(P);
    expect(next.slice(m.start, m.start + m.length)).toBe(P);
  });

  it.each([
    ['a word inside the passage changed', body.replace('woke slowly', 'woke quickly')],
    ['the passage deleted', body.replace(`${P} `, '')],
    ['the passage rewritten and the same words typed elsewhere', `${body.replace(P, 'The harbour stirred,')} Later: ${P}`],
    ['its first character changed', body.replace('The harbour', 'the harbour')],
    ['its last character changed', body.replace('slowly,', 'slowly;')],
    ['changes on both sides in one save', `Above. ${body} Below.`],
  ])('⛔ %s: retired, never moved', (_n, next) => {
    expect(moveMark(mark, body, next)).toEqual({ kind: 'retired', reason: 'passage_changed' });
  });

  it('⛔ the refrain case text alone cannot decide: the passage word moved by hand to another line retires the mark', () => {
    const line = (w: string) => `She said: the river runs ${w}.\n`;
    const a = `He heard it.\n${line('cold')}${line('warm')}${line('go')}`;
    const m = { start: a.indexOf('cold'), length: 4, digest: digestOfBody(a) };
    const b = `He heard it.\n${line('deep')}${line('cold')}${line('go')}`;
    expect(moveMark(m, a, b).kind).toBe('retired');
  });

  it('follows the passage across several saves, one step at a time', () => {
    const b1 = `Opening. ${body}`;
    const b2 = b1.replace('and the salt', 'and then the salt');
    const b3 = b2.replace('Opening. ', '');
    const m3 = moved(moved(moved(mark, body, b1), b1, b2), b2, b3);
    expect(passageAt(m3, b3)).toBe(P);
  });

  it('⛔ a mark that is not true for the old body is retired, not guessed forward', () => {
    expect(moveMark(mark, `${body}!`, `${body}!!`)).toEqual({ kind: 'retired', reason: 'mark_not_true_for_old_body' });
  });

  it('repeated characters at the edge of the change do not fool it: the slot still holds the passage or it retires', () => {
    const a = 'aaa PASSAGE aaa';
    const m = markFor(a, 'PASSAGE')!;
    for (const next of ['aaaa PASSAGE aaa', 'aa PASSAGE aaa', 'aaa PASSAGE aaaa', 'aaa PASSAGE aa']) {
      const r = moveMark(m, a, next);
      expect(r.kind).toBe('moved');
      if (r.kind === 'moved') expect(next.slice(r.mark.start, r.mark.start + r.mark.length)).toBe('PASSAGE');
    }
  });

  it('works in UTF-16 units on both sides: text with surrogate pairs before the passage', () => {
    const a = `🌊🌊 ${P} end`;
    const m = markFor(a, P)!;
    const next = `🌊🌊🌊 ${P} end`;
    expect(passageAt(moved(m, a, next), next)).toBe(P);
  });
});
