/**
 * Transits as an astrologer reads them (M3, founder go-ahead 2026-12-03, #1893):
 * where each transiting planet is (sign, degree, the natal house it is passing
 * through, retrograde or stationary), and for each transit to the natal chart
 * whether it is applying or separating and roughly when it is exact.
 *
 * Pure geometry from three skies the caller calculated: the chosen moment and
 * one day either side. Timing is a linear estimate from the day's motion, so it
 * is given as "about", only when the motion is steady across the two days and
 * the estimate falls within the window below. Near a station no date is given.
 */
import type { BirthChart } from './proEphemerisCalculator';
import { geometricHouseFromCusps, normalizeLongitude } from './proChartGeometry';
import type { TransitAspect, TransitBody } from './proTransits';

const ANGLE: Record<string, number> = { conjunction: 0, sextile: 60, square: 90, trine: 120, opposition: 180 };

/** Exact dates are estimated only this far from the chosen moment. */
export const EXACT_WINDOW_DAYS = 30;
/** Slower than this (degrees a day, relative to the natal point) and the motion is too near a station to time. */
const MIN_RATE = 0.01;

export type TransitPhase = 'applying' | 'separating';
export interface TransitTiming { phase: TransitPhase | null; exactAt: Date | null }

/** Signed distance (−180..180] from exactness for this aspect, on the side the transit is on now. */
function signedError(transitLon: number, natalLon: number, angle: number, side: 1 | -1): number {
  const delta = normalizeLongitude(transitLon - natalLon); // 0..360
  const target = angle === 0 || angle === 180 ? angle : side === 1 ? angle : 360 - angle;
  let e = normalizeLongitude(delta - target);
  if (e > 180) e -= 360;
  return e;
}

/**
 * Applying or separating, and when about exact, for one transit aspect from
 * the transiting body's longitude the day before, at, and the day after.
 */
export function transitTiming(
  type: string, natalLon: number,
  lon: { before: number; now: number; after: number }, at: Date,
): TransitTiming {
  const angle = ANGLE[type];
  if (angle === undefined) return { phase: null, exactAt: null };
  const delta = normalizeLongitude(lon.now - natalLon);
  const side: 1 | -1 = delta <= 180 ? 1 : -1;
  const eB = signedError(lon.before, natalLon, angle, side);
  const e0 = signedError(lon.now, natalLon, angle, side);
  const eA = signedError(lon.after, natalLon, angle, side);
  const phase: TransitPhase = Math.abs(eA) < Math.abs(e0) ? 'applying' : 'separating';
  const steady = Math.sign(e0 - eB) === Math.sign(eA - e0);
  const rate = (eA - eB) / 2;
  if (!steady || Math.abs(rate) < MIN_RATE) return { phase, exactAt: null };
  const days = -e0 / rate;
  if (!Number.isFinite(days) || Math.abs(days) > EXACT_WINDOW_DAYS) return { phase, exactAt: null };
  return { phase, exactAt: new Date(at.getTime() + days * 86_400_000) };
}

function deg(value: number): string {
  const d = Math.floor(value);
  return `${d}°${String(Math.min(59, Math.round((value - d) * 60))).padStart(2, '0')}′`;
}

const day = (d: Date) => d.toISOString().slice(0, 10);

/** Each transiting planet's sign, degree, natal house and motion. */
export function transitPositionFacts(sky: readonly TransitBody[], natal: BirthChart): string {
  const each = sky.map((t) => {
    const house = geometricHouseFromCusps(t.longitude, natal.houses);
    const motion = t.position.motionStatus === 'stationary-uncertain' ? ', stationary'
      : t.position.retrograde ? ', retrograde' : '';
    return `${t.name} ${t.position.sign} ${deg(t.position.degree)}${motion}${house ? `, in natal house ${house}` : ''}`;
  });
  return `  Transiting positions: ${each.join('; ')}`;
}

/**
 * The transit facts MAIA is given: positions, then each transit to the natal
 * chart with its orb, phase and, where it can be estimated, its exact date.
 */
export function timedTransitFacts(
  aspects: readonly TransitAspect[],
  skies: { before: readonly TransitBody[]; now: readonly TransitBody[]; after: readonly TransitBody[] },
  natal: BirthChart, natalBodies: ReadonlyArray<{ name: string; longitude: number }>, at: Date,
): string {
  const lonOf = (list: readonly TransitBody[], name: string) => list.find((b) => b.name === name)?.longitude;
  const natalLon = new Map(natalBodies.map((b) => [b.name, b.longitude]));
  const list = aspects.slice(0, 16).map((a) => {
    const before = lonOf(skies.before, a.transit);
    const now = lonOf(skies.now, a.transit);
    const after = lonOf(skies.after, a.transit);
    const n = natalLon.get(a.natal);
    const timing = before === undefined || now === undefined || after === undefined || n === undefined
      ? { phase: null, exactAt: null }
      : transitTiming(a.type, n, { before, now, after }, at);
    const when = timing.exactAt
      ? `, ${timing.exactAt.getTime() >= at.getTime() ? 'exact' : 'was exact'} about ${day(timing.exactAt)}`
      : '';
    return `transiting ${a.transit} ${a.type} natal ${a.natal} (${a.orb.toFixed(1)}°${timing.phase ? `, ${timing.phase}` : ''}${when})`;
  });
  return [
    `Transits on ${day(at)} (tropical, geocentric; exact dates are estimates from the day's motion):`,
    transitPositionFacts(skies.now, natal),
    `  Transits to the natal chart within 2°: ${list.length ? list.join('; ') : 'none'}`,
  ].join('\n');
}
