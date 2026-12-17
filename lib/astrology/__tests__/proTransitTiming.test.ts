/**
 * M3 (founder go-ahead 2026-12-03, #1893): transits with their phase and about-
 * exact date, from three skies a day apart. Synthetic longitudes only.
 */
import { transitPositionFacts, transitTiming, timedTransitFacts } from '../proTransitTiming';
import type { BirthChart, PlanetPosition } from '../proEphemerisCalculator';
import type { TransitBody } from '../proTransits';

const at = new Date('2026-12-03T12:00:00Z');
const dayAfter = (days: number) => new Date(at.getTime() + days * 86_400_000).toISOString().slice(0, 10);

describe('when a transit is exact', () => {
  it('applying: a body closing on the exact angle, exact a few days on', () => {
    // Natal point at 100°; a square is exact at 190°. The body moves 1° a day and is at 187°.
    const t = transitTiming('square', 100, { before: 186, now: 187, after: 188 }, at);
    expect(t.phase).toBe('applying');
    expect(t.exactAt?.toISOString().slice(0, 10)).toBe(dayAfter(3));
  });

  it('separating: past the exact angle, the date it was exact', () => {
    const t = transitTiming('trine', 10, { before: 131, now: 132, after: 133 }, at);
    expect(t.phase).toBe('separating');
    expect(t.exactAt?.toISOString().slice(0, 10)).toBe(dayAfter(-2));
  });

  it('works for a conjunction across 0° Aries, from either side', () => {
    const t = transitTiming('conjunction', 1, { before: 358, now: 359, after: 0 }, at);
    expect(t.phase).toBe('applying');
    expect(t.exactAt?.toISOString().slice(0, 10)).toBe(dayAfter(2));
  });

  it('works for an opposition approached from below 180°', () => {
    const t = transitTiming('opposition', 0, { before: 176, now: 177, after: 178 }, at);
    expect(t.phase).toBe('applying');
    expect(t.exactAt?.toISOString().slice(0, 10)).toBe(dayAfter(3));
  });

  it('gives no date near a station, or beyond the window', () => {
    // Turning: forward then back.
    expect(transitTiming('square', 100, { before: 188, now: 188.5, after: 188.2 }, at).exactAt).toBeNull();
    // Barely moving.
    expect(transitTiming('square', 100, { before: 188, now: 188.001, after: 188.002 }, at).exactAt).toBeNull();
    // 0.05° a day with 2° to go: about 40 days, outside the 30-day window.
    expect(transitTiming('square', 100, { before: 187.95, now: 188, after: 188.05 }, at).exactAt).toBeNull();
  });
});

const pos = (sign: string, degree: number, extra: Partial<PlanetPosition> = {}): PlanetPosition =>
  ({ sign, degree, house: 0, retrograde: false, ...extra });
const body = (name: string, longitude: number, position: PlanetPosition): TransitBody => ({ name, glyph: '', longitude, position });

const natal = {
  houses: [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330],
} as unknown as BirthChart;

describe('the transit facts', () => {
  it('give each transiting planet its natal house and motion', () => {
    const line = transitPositionFacts([
      body('Mars', 45.5, pos('Taurus', 15.5)),
      body('Saturn', 340, pos('Pisces', 10, { retrograde: true, motionStatus: 'retrograde' })),
      body('Mercury', 200, pos('Libra', 20, { motionStatus: 'stationary-uncertain' })),
    ], natal);
    expect(line).toBe('  Transiting positions: Mars Taurus 15°30′, in natal house 2; Saturn Pisces 10°00′, retrograde, in natal house 12; Mercury Libra 20°00′, stationary, in natal house 7');
  });

  it('list each transit with its orb, phase and about-exact date', () => {
    const facts = timedTransitFacts(
      [{ transit: 'Mars', natal: 'Venus', type: 'square', orb: 3 }],
      {
        before: [body('Mars', 186, pos('Libra', 6))],
        now: [body('Mars', 187, pos('Libra', 7))],
        after: [body('Mars', 188, pos('Libra', 8))],
      },
      natal, [{ name: 'Venus', longitude: 100 }], at,
    );
    expect(facts).toContain('Transits on 2026-12-03 (tropical, geocentric; exact dates are estimates from the day\'s motion):');
    expect(facts).toContain(`transiting Mars square natal Venus (3.0°, applying, exact about ${dayAfter(3)})`);
  });
});
