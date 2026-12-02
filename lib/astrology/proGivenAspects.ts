/**
 * The aspects MAIA is given about a chart, in one place (M1 context integrity,
 * founder go-ahead 2026-12-02, #1893).
 *
 * Before this, MAIA's facts listed the close major aspects while the named
 * patterns and the SHOW check used the engine's full list (wider orbs,
 * quincunx). MAIA could then name a Yod whose quincunxes she was never given,
 * or highlight an aspect she could not cite. Now the facts and the SHOW check
 * read the same list: the close major aspects, plus every aspect that forms a
 * named pattern.
 */
import type { BirthChart } from './proEphemerisCalculator';
import { MAJOR_ASPECTS } from './proEphemerisCalculator';
import { chartBodies } from './proChartGeometry';
import { detectAllPatterns, type Aspect as PatternAspect, type AspectPattern } from './aspectPatternDetector';

type ChartAspect = NonNullable<BirthChart['aspects']>[number];

/** Close major aspects: within 5°, tightest first, at most 24. */
export const CLOSE_ORB = 5;
export const CLOSE_MAX = 24;

// The ten planets only: nodes and Chiron are conventionally left out of named patterns.
const TEN_PLANETS = new Set(['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto']);
const PATTERN_ASPECTS = new Set(['conjunction', 'sextile', 'square', 'trine', 'opposition', 'quincunx']);

function samePair(a1: string, b1: string, a2: string, b2: string): boolean {
  return (a1 === a2 && b1 === b2) || (a1 === b2 && b1 === a2);
}

/** The aspects the pattern detector works from: the ten planets, pattern aspect types. */
function patternInput(chart: BirthChart): ChartAspect[] {
  const names = new Set<string>(chartBodies(chart).filter((b) => TEN_PLANETS.has(b.name)).map((b) => b.name));
  return (chart.aspects || []).filter((a) =>
    PATTERN_ASPECTS.has(a.type) && names.has(a.planet1) && names.has(a.planet2));
}

/** The named aspect patterns of a chart, as the detector finds them. */
export function detectChartPatterns(chart: BirthChart): AspectPattern[] {
  const planets = chartBodies(chart).filter((b) => TEN_PLANETS.has(b.name)).map((b) => ({
    name: b.name, sign: b.position.sign, house: b.position.house, degree: b.position.degree, longitude: b.longitude,
  }));
  return detectAllPatterns(patternInput(chart) as PatternAspect[], planets);
}

/** The close major aspects, as listed in MAIA's facts. */
export function closeAspects(chart: BirthChart): ChartAspect[] {
  return (chart.aspects || [])
    .filter((a) => MAJOR_ASPECTS.has(a.type) && a.orb <= CLOSE_ORB)
    .sort((a, b) => a.orb - b.orb)
    .slice(0, CLOSE_MAX);
}

/** Aspects that form a named pattern but are not among the close major aspects. */
export function patternPartAspects(chart: BirthChart): ChartAspect[] {
  const close = closeAspects(chart);
  const input = patternInput(chart);
  const out: ChartAspect[] = [];
  for (const pattern of detectChartPatterns(chart)) {
    const members = new Set(pattern.planets);
    for (const a of input) {
      if (!members.has(a.planet1) || !members.has(a.planet2)) continue;
      const known = (list: ChartAspect[]) => list.some((x) => x.type === a.type && samePair(x.planet1, x.planet2, a.planet1, a.planet2));
      if (!known(close) && !known(out)) out.push(a);
    }
  }
  return out.sort((a, b) => a.orb - b.orb);
}

/** Every aspect MAIA is given about this chart. The SHOW check accepts only these. */
export function givenAspects(chart: BirthChart): ChartAspect[] {
  return [...closeAspects(chart), ...patternPartAspects(chart)];
}
