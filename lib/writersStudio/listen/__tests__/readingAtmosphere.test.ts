import {
  READING_ATMOSPHERES, isReadingAtmosphere,
  readingAtmosphereById,
} from '../readingAtmosphere';
import fs from 'node:fs';
import path from 'node:path';

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const l1 = luminance(a);
  const l2 = luminance(b);
  return (Math.max(l1, l2) + .05) / (Math.min(l1, l2) + .05);
}

describe('Writer’s Studio Listen · optional reading atmospheres', () => {
  it('offers six writer-selectable choices without asserting therapeutic benefits', () => {
    expect(READING_ATMOSPHERES.map((a) => a.label))
      .toEqual(['Parchment', 'Earth', 'Water', 'Fire', 'Air', 'Aether']);
    expect(new Set(READING_ATMOSPHERES.map((a) => a.id)).size).toBe(6);
    expect(READING_ATMOSPHERES.every((a) => !/cure|treat|heal|therapy/i.test(a.meaning)))
      .toBe(true);
  });

  it('keeps primary and supporting text readable on every background', () => {
    // Jest's expect takes no message argument, so the failing pairs are named in the compared value.
    const tooFaint: string[] = [];
    const check = (ratio: number, floor: number, name: string) => { if (!(ratio >= floor)) tooFaint.push(`${name}: ${ratio.toFixed(2)} < ${floor}`); };
    for (const a of READING_ATMOSPHERES) {
      check(contrast(a.paper, a.text), 7, a.label + ' main');
      check(contrast(a.paper, a.heading), 7, a.label + ' heading');
      check(contrast(a.paper, a.muted), 4.5, a.label + ' supporting');
      check(contrast(a.paper, a.accent), 4.5, a.label + ' accent');
    }
    expect(tooFaint).toEqual([]);
  });

  it('refuses unknown palette values and safely defaults', () => {
    expect(isReadingAtmosphere('water')).toBe(true);
    expect(isReadingAtmosphere('aether')).toBe(true);
    expect(isReadingAtmosphere('unknown')).toBe(false);
    expect(isReadingAtmosphere(null)).toBe(false);
    expect(readingAtmosphereById('water').label).toBe('Water');
    expect(readingAtmosphereById('unknown' as 'water').id).toBe('parchment');
  });

  it('does not persist writer manuscript identifiers or paper choices to browser storage', () => {
    const code = fs.readFileSync(path.join(process.cwd(), 'app/dev/writers-studio-pc3-live/ListenPilot.tsx'), 'utf8');
    expect(code).not.toContain('readingAtmosphereStorageKey');
    expect(code).not.toContain('window.localStorage');
    expect(code).toContain("setReadingAtmosphere('parchment')");
    expect(code).toContain('setReadingAtmosphere(next)');
    expect(code).toContain('For this listening session only; your writing is unchanged.');
    expect(code).not.toContain('Saved for this manuscript on this device');
  });
});
