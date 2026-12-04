/**
 * M1 context integrity (founder go-ahead 2026-12-02, #1893): MAIA's facts and
 * her SHOW check read the same aspects, every named pattern can be cited from
 * its parts, the deep reading carries the epistemic law, and a selection in a
 * transit or progression reading is named as an item of the natal chart.
 * Fixture chart only.
 */
import type { BirthChart, PlanetPosition } from '../proEphemerisCalculator';
import { closeAspects, givenAspects, patternPartAspects } from '../proGivenAspects';
import { extractShow } from '../proAskFocus';
import { DEEP_READING_NOTE, NATAL_SHOW_ONLY, SKY_MOMENT_NOTE, chartFacts, proAskSystemPrompt, proDeepSystemPrompt } from '../proAskMaiaSections';
import { PRO_EPISTEMIC_LAW, spiralogicReference } from '../proAstrologyKnowledge';

const at = (sign: string, degree: number, house: number): PlanetPosition => ({ sign, degree, house, retrograde: false });

// A Yod: Sun Aries 0° sextile Moon Gemini 0°, both quincunx Jupiter Scorpio 0°.
// Plus a close square and a wide square that is not given to MAIA.
const chart: BirthChart = {
  sun: at('Aries', 0.5, 1), moon: at('Gemini', 0.5, 3), mercury: at('Pisces', 20, 12), venus: at('Taurus', 10, 2),
  mars: at('Cancer', 12, 4), jupiter: at('Scorpio', 1, 8), saturn: at('Capricorn', 26, 10),
  uranus: at('Aquarius', 20, 11), neptune: at('Libra', 25, 7), pluto: at('Leo', 3, 5),
  chiron: at('Virgo', 8, 6), northNode: at('Sagittarius', 15, 9), southNode: at('Gemini', 15, 3),
  ascendant: { sign: 'Aries', degree: 0 }, midheaven: { sign: 'Capricorn', degree: 0 },
  houses: [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330],
  aspects: [
    { planet1: 'Sun', planet2: 'Moon', type: 'sextile', orb: 0.0, exact: true },
    { planet1: 'Sun', planet2: 'Jupiter', type: 'quincunx', orb: 0.5, exact: false },
    { planet1: 'Moon', planet2: 'Jupiter', type: 'quincunx', orb: 0.5, exact: false },
    { planet1: 'Venus', planet2: 'Pluto', type: 'square', orb: 3.0, exact: false },
    { planet1: 'Mars', planet2: 'Uranus', type: 'opposition', orb: 7.5, exact: false },
  ],
};

describe('the aspects MAIA is given', () => {
  it('lists close major aspects, and the quincunxes behind a Yod as pattern parts', () => {
    const close = closeAspects(chart).map((a) => `${a.planet1} ${a.type} ${a.planet2}`);
    expect(close).toEqual(['Sun sextile Moon', 'Venus square Pluto']);
    const parts = patternPartAspects(chart).map((a) => `${a.planet1} ${a.type} ${a.planet2}`);
    expect(parts).toEqual(expect.arrayContaining(['Sun quincunx Jupiter', 'Moon quincunx Jupiter']));
    expect(parts).not.toContain('Mars opposition Uranus');
  });

  it('writes the pattern and its parts into the facts', () => {
    const facts = chartFacts(chart, 'Chart');
    expect(facts).toMatch(/Patterns: Yod/);
    expect(facts).toContain('Aspects in the patterns, beyond those above: ');
    expect(facts).toContain('Sun quincunx Jupiter (0.5°)');
    expect(facts).not.toContain('Mars opposition Uranus');
  });

  it('never repeats an aspect: parts exclude the close list, and the whole list has no duplicates', () => {
    const parts = patternPartAspects(chart).map((a) => `${a.planet1} ${a.type} ${a.planet2}`);
    expect(parts).not.toContain('Sun sextile Moon');
    const all = givenAspects(chart).map((a) => [a.type, ...[a.planet1, a.planet2].sort()].join(' '));
    expect(new Set(all).size).toBe(all.length);
  });

  it('gives the parts of a T-square and a grand trine, including wide ones', () => {
    // T-square: Mars opposition Saturn (6.5°, too wide for the close list), both square Uranus.
    // Grand trine: Venus, Jupiter, Neptune, one leg at 6°.
    const t: BirthChart = {
      ...chart,
      aspects: [
        { planet1: 'Mars', planet2: 'Saturn', type: 'opposition', orb: 6.5, exact: false },
        { planet1: 'Mars', planet2: 'Uranus', type: 'square', orb: 2.0, exact: false },
        { planet1: 'Saturn', planet2: 'Uranus', type: 'square', orb: 4.5, exact: false },
        { planet1: 'Venus', planet2: 'Jupiter', type: 'trine', orb: 1.0, exact: false },
        { planet1: 'Jupiter', planet2: 'Neptune', type: 'trine', orb: 2.0, exact: false },
        { planet1: 'Venus', planet2: 'Neptune', type: 'trine', orb: 6.0, exact: false },
      ],
    };
    const facts = chartFacts(t, 'Chart');
    expect(facts).toContain('Grand trine: Jupiter, Neptune, Venus');
    expect(facts).toContain('T-square: Mars, Saturn, Uranus, focal Uranus');
    // Only the legs wider than 5° are added; the close ones are already listed.
    expect(patternPartAspects(t).map((a) => `${a.planet1} ${a.type} ${a.planet2}`))
      .toEqual(['Venus trine Neptune', 'Mars opposition Saturn']);
  });

  it('accepts a highlight only for an aspect MAIA was given', () => {
    const { show } = extractShow('x\nSHOW: Sun quincunx Jupiter; Venus square Pluto; Mars opposition Uranus', chart);
    expect(show).toEqual([
      { kind: 'aspect', a: 'Sun', b: 'Jupiter', type: 'quincunx' },
      { kind: 'aspect', a: 'Venus', b: 'Pluto', type: 'square' },
    ]);
    expect(givenAspects(chart).some((a) => a.planet1 === 'Mars' && a.planet2 === 'Uranus')).toBe(false);
  });

  it('also accepts the aspect the astrologer has in hand, which MAIA was told about', () => {
    const hand = { a: 'Mars', b: 'Uranus', type: 'opposition' };
    expect(extractShow('x\nSHOW: Uranus opposition Mars', chart, hand).show)
      .toEqual([{ kind: 'aspect', a: 'Mars', b: 'Uranus', type: 'opposition' }]);
    expect(extractShow('x\nSHOW: Mars square Uranus', chart, hand).show).toEqual([]);
  });
});

describe('the deep reading', () => {
  it('carries the epistemic law and the Spiralogic reference', () => {
    const p = proDeepSystemPrompt('facts', null);
    expect(p).toContain(PRO_EPISTEMIC_LAW);
    expect(p).toContain(spiralogicReference());
    expect(p).toContain(DEEP_READING_NOTE);
    expect(p.indexOf(PRO_EPISTEMIC_LAW)).toBeLessThan(p.indexOf('──────── THE FACTS ────────'));
  });
});

describe('a selection in a transit or progression reading', () => {
  it('is named as an item of the natal chart', () => {
    for (const section of ['transits', 'progressed'] as const) {
      const p = proAskSystemPrompt(section, 'x', { point: 'Venus' });
      expect(p).toContain('They have Venus in the natal chart selected.');
      expect(p).toContain('they mean Venus in the natal chart');
    }
    expect(proAskSystemPrompt('natal', 'x', { point: 'Venus' })).toContain('They have Venus selected.');
  });

  it('may be pointed at only with natal items', () => {
    for (const section of ['transits', 'progressed'] as const) {
      expect(proAskSystemPrompt(section, 'x', { canShow: true })).toContain(NATAL_SHOW_ONLY);
    }
    expect(proAskSystemPrompt('natal', 'x', { canShow: true })).not.toContain(NATAL_SHOW_ONLY);
    expect(proAskSystemPrompt('transits', 'x', {})).not.toContain(NATAL_SHOW_ONLY);
  });
});

describe('a transit conversation across moments (M2)', () => {
  it('is told that each question carries its moment of sky, only when it does', () => {
    expect(proAskSystemPrompt('transits', 'x', { skyMoment: true })).toContain(SKY_MOMENT_NOTE);
    expect(proAskSystemPrompt('transits', 'x', {})).not.toContain(SKY_MOMENT_NOTE);
  });
});

describe('the chart\'s conventions and ruler (M3)', () => {
  it('names the conventions and the ruler of the rising sign, with where it is', () => {
    const facts = chartFacts(chart, 'Chart');
    expect(facts).toContain('  Conventions: tropical zodiac, geocentric positions. Aspects are found with these orbs: conjunction, opposition, trine, square 8°; sextile 6°; quincunx 3°;');
    expect(facts).toContain('The aspects listed below are the major ones within 5°');
    // Aries rising: Mars, in Cancer, house 4.
    expect(facts).toContain('  Chart ruler (ruler of the Aries Ascendant): Mars, in Cancer 12°00′, house 4');
  });

  it('adds the modern ruler where one differs', () => {
    const scorpio = chartFacts({ ...chart, ascendant: { sign: 'Scorpio', degree: 3 } }, 'Chart');
    expect(scorpio).toContain('Chart ruler (ruler of the Scorpio Ascendant): Mars, in Cancer 12°00′, house 4; in modern usage also Pluto, in Leo 3°00′, house 5');
  });
});
