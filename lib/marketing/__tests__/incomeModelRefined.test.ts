import { describe, it, expect } from '@jest/globals';
import {
  computeIncome,
  computeRefinedIncome,
  REFINED_FOUNDER_ONLY_RESULTS,
  refinementProblem,
  type IncomeInputs,
} from '../incomeModel';
import { INCOME_PRESETS } from '../incomeModelPresets';

const ZERO: IncomeInputs = {
  goal: 0, fixed: 0, invest: 0, free: 0, rate: 0, gift: 0, cpm: 0,
  ws: 0, wsp: 0, os: 0, osp: 0, pr: 0, prp: 0, feep: 0, feef: 0,
};

describe('computeRefinedIncome (WU-E1)', () => {
  it('with no refinement, matches computeIncome for every preset', () => {
    for (const p of INCOME_PRESETS) {
      const i = p.inputs as IncomeInputs;
      const old = computeIncome(i);
      const r = computeRefinedIncome(i);
      expect(r.gross).toBe(old.gross);
      expect(r.fees).toBe(old.fees);
      expect(r.variable.total).toBe(old.serve);
      expect(r.operatingIncome).toBeCloseTo(old.net, 9);
      expect(r.peopleUpperBound).toBe(i.free + i.ws + i.os + i.pr);
      expect(r.adjusted).toEqual([]);
    }
  });

  it('counts one person in four roles once, and costs each service they use', () => {
    // One active member who is also a writer, an other-Studio member and a practitioner.
    const i = { ...ZERO, free: 1, ws: 1, os: 1, pr: 1, cpm: 1 };
    const r = computeRefinedIncome(i, {
      cost: { sanctuary: 2, writersStudio: 3, otherStudios: 5, practitioners: 7 },
      overlap: { writersStudio: 1, otherStudios: 1, practitioners: 1 },
    });
    expect(r.peopleUpperBound).toBe(1);
    expect(r.peopleIsExact).toBe(true);
    expect(r.variable).toEqual({ sanctuary: 2, writersStudio: 3, otherStudios: 5, practitioners: 7, total: 17 });
  });

  it('costs MAIA for Studio buyers only through the opt-in share (R1)', () => {
    const i = { ...ZERO, ws: 100, cpm: 4 };
    const off = computeRefinedIncome(i, { cost: { sanctuary: 4, writersStudio: 1 } });
    expect(off.variable.sanctuary).toBe(0);
    expect(off.variable.writersStudio).toBe(100);
    const quarter = computeRefinedIncome(i, { cost: { sanctuary: 4, writersStudio: 1 }, maiaOptIn: { writersStudio: 0.25 } });
    expect(quarter.variable.sanctuary).toBe(100);
    expect(quarter.peopleUpperBound).toBe(100);
  });

  it('bounds overlap by both the subscriber count and the Sanctuary population', () => {
    // More overlap asked than there are subscribers.
    const a = computeRefinedIncome({ ...ZERO, free: 10, ws: 5, cpm: 1 }, { overlap: { writersStudio: 50 } });
    expect(a.peopleUpperBound).toBe(10);
    expect(a.adjusted).toEqual(['overlap.writersStudio']);
    // More overlap asked than there are Sanctuary members: only 3 can overlap.
    const b = computeRefinedIncome({ ...ZERO, free: 3, ws: 5, cpm: 1 }, { overlap: { writersStudio: 5 } });
    expect(b.peopleUpperBound).toBe(5);
    expect(b.variable.sanctuary).toBe(3);
    expect(b.adjusted).toEqual(['overlap.writersStudio']);
    // Zero population: nobody can overlap.
    const c = computeRefinedIncome({ ...ZERO, free: 0, ws: 4, os: 2, cpm: 1 }, {
      overlap: { writersStudio: 4, otherStudios: 2 },
    });
    expect(c.peopleUpperBound).toBe(6);
    expect(c.variable.sanctuary).toBe(0);
    expect(c.adjusted).toEqual(['overlap.writersStudio', 'overlap.otherStudios']);
  });

  it('marks the person count as an upper bound when Studios outside the pool may overlap', () => {
    const one = computeRefinedIncome({ ...ZERO, free: 10, ws: 5 });
    expect(one.peopleIsExact).toBe(true);
    const two = computeRefinedIncome({ ...ZERO, free: 10, ws: 5, os: 5 });
    expect(two.peopleUpperBound).toBe(20);
    expect(two.peopleIsExact).toBe(false);
  });

  it('rejects non-finite, negative and impossible refinement values', () => {
    const i = { ...ZERO, free: 10 };
    const bad = [
      { cost: { sanctuary: -1 } },
      { cost: { writersStudio: Number.NaN } },
      { overlap: { practitioners: Number.POSITIVE_INFINITY } },
      { maiaOptIn: { writersStudio: 1.5 } },
      { sanctuaryFixed: -5 },
      { compensation: Number.NaN },
      { reservesPct: -1 },
      { reservesPct: 80, reinvestPct: 80 },
    ];
    for (const r of bad) {
      expect(refinementProblem(r)).not.toBeNull();
      expect(() => computeRefinedIncome(i, r)).toThrow(RangeError);
    }
    expect(refinementProblem({ reservesPct: 40, reinvestPct: 60, maiaOptIn: { writersStudio: 1 } })).toBeNull();
  });

  it('works the stewardship coverage example by hand, both measures', () => {
    // 1,000 × 8% = 80 stewards × $33 = $2,640; fees 2.9% + 80 × $0.30 = $100.56 → $2,539.44 net
    const i = { ...ZERO, free: 1000, rate: 8, gift: 33, cpm: 2, feep: 2.9, feef: 0.3 };
    const r = computeRefinedIncome(i, { sanctuaryFixed: 1000 });
    expect(r.netStewardship).toBeCloseTo(2539.44, 2);
    expect(r.stewardCoverageVariable).toBeCloseTo(2539.44 / 2000, 6);
    expect(r.stewardCoverageFull).toBeCloseTo(2539.44 / 3000, 6); // ≈ 84.6%
    // The legacy measure is gross ÷ variable: a different number, by design.
    expect(computeIncome(i).stewardCoverage).toBeCloseTo(2640 / 2000, 6);
  });

  it('leaves full coverage unknown when no Sanctuary fixed cost is given', () => {
    const r = computeRefinedIncome({ ...ZERO, free: 10, rate: 10, gift: 10, cpm: 1 });
    expect(r.stewardCoverageFull).toBeNull();
    expect(computeRefinedIncome({ ...ZERO }).stewardCoverageVariable).toBeNull();
    expect(computeRefinedIncome({ ...ZERO }).contributionMarginRate).toBeNull();
  });

  it('names contribution margin, operating income, reserves and reinvestment', () => {
    const i = { ...ZERO, ws: 100, wsp: 30, cpm: 5, fixed: 500 };
    const r = computeRefinedIncome(i, { compensation: 1000, reservesPct: 10, reinvestPct: 20 });
    expect(r.contributionMargin).toBe(3000 - 500);
    expect(r.contributionMarginRate).toBeCloseTo(2500 / 3000, 9);
    expect(r.operatingIncome).toBe(2500 - 500 - 1000);
    expect(r.reserves).toBe(100);
    expect(r.reinvest).toBe(200);
    expect(r.available).toBe(700);
  });

  it('sets nothing aside from a loss', () => {
    const r = computeRefinedIncome({ ...ZERO, fixed: 100 }, { reservesPct: 50, reinvestPct: 50 });
    expect(r.operatingIncome).toBe(-100);
    expect(r.reserves).toBe(0);
    expect(r.reinvest).toBe(0);
    expect(r.available).toBe(-100);
  });

  it('team results do not depend on founder figures; founder-only results are named', () => {
    const team = { ...ZERO, free: 200, rate: 5, gift: 19, cpm: 3, ws: 40, wsp: 29, feep: 2.9, feef: 0.3 };
    const a = computeRefinedIncome({ ...team, goal: 0, fixed: 0, invest: 0 }, { sanctuaryFixed: 100 });
    const b = computeRefinedIncome({ ...team, goal: 9999, fixed: 4321, invest: 50000 }, { sanctuaryFixed: 100 });
    for (const k of ['peopleUpperBound', 'gross', 'fees', 'contributionMargin', 'netStewardship', 'stewardCoverageVariable'] as const) {
      expect(b[k]).toEqual(a[k]);
    }
    expect(b.operatingIncome).not.toEqual(a.operatingIncome);
    expect([...REFINED_FOUNDER_ONLY_RESULTS]).toEqual([
      'stewardCoverageFull', 'operatingIncome', 'reserves', 'reinvest', 'available',
    ]);
  });

  it('keeps full coverage founder-only: it reveals the Sanctuary fixed cost', () => {
    const team = { ...ZERO, free: 500, rate: 10, gift: 33, cpm: 2, feep: 2.9, feef: 0.3 };
    const r = computeRefinedIncome(team, { sanctuaryFixed: 1234 });
    // From team-visible figures plus full coverage, the fixed allocation can be worked back.
    const workedBack = r.netStewardship / r.stewardCoverageFull! - r.variable.sanctuary;
    expect(workedBack).toBeCloseTo(1234, 6);
    expect(REFINED_FOUNDER_ONLY_RESULTS).toContain('stewardCoverageFull');
  });
});
