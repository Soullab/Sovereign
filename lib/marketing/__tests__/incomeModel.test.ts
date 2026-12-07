import { describe, it, expect } from '@jest/globals';
import {
  computeIncome,
  writersStudioNeeded,
  stewardsNeeded,
  parseIncomeInputs,
  parseScenarioInputs,
  withoutFounderFinance,
  forTeamArithmetic,
  INCOME_INPUT_KEYS,
  type IncomeInputs,
} from '../incomeModel';
import { INCOME_PRESETS } from '../incomeModelPresets';

const preset = (id: string): IncomeInputs => INCOME_PRESETS.find((p) => p.id === id)!.inputs;

describe('computeIncome', () => {
  it('works the First 100 cohort through by hand', () => {
    const r = computeIncome(preset('cohort'));
    // 100 free × 10% = 10 stewards × $33 = $330; WS 25 × $29 = $725; practitioners 5 × $79 = $395
    expect(r.stewards).toBe(10);
    expect(r.gross).toBe(1450);
    // fees: 2.9% of 1450 = 42.05, plus 40 payments × $0.30 = 12
    expect(r.fees).toBeCloseTo(54.05, 2);
    // serving: (100 free + 25 + 0 + 5) × $4
    expect(r.serve).toBe(520);
    expect(r.net).toBeCloseTo(1450 - 1500 - 520 - 54.05, 2);
    expect(r.paybackMonths).toBeNull();
  });

  it('shows the community-only plan losing money, with stewardship covering a third of free cost', () => {
    const r = computeIncome(preset('community'));
    expect(r.net).toBeLessThan(0);
    expect(r.stewardCoverage).toBeCloseTo(3960 / 12000, 5);
  });

  it('shows the Studios-led plan near a $10,000 goal', () => {
    const r = computeIncome(preset('studios'));
    expect(r.net).toBeCloseTo(9710.715, 2);
    expect(r.goalShare).toBeCloseTo(0.971, 3);
  });

  it('computes payback from money above the goal', () => {
    const r = computeIncome({ ...preset('studios'), goal: 5_000 });
    expect(r.paybackMonths).toBeCloseTo(300_000 / (r.net - 5_000), 5);
  });

  it('returns null ratios rather than dividing by zero', () => {
    const r = computeIncome({ ...preset('cohort'), goal: 0, cpm: 0, invest: 0 });
    expect(r.goalShare).toBeNull();
    expect(r.stewardCoverage).toBeNull();
    expect(r.paybackMonths).toBeNull();
  });
});

describe('what it would take', () => {
  it('finds the Writer’s Studio count that reaches the goal, and one fewer does not', () => {
    const i = preset('year1');
    const n = writersStudioNeeded(i);
    expect(n).toBeGreaterThan(0);
    expect(computeIncome({ ...i, ws: n }).net).toBeGreaterThanOrEqual(i.goal - 1e-6);
    expect(computeIncome({ ...i, ws: n - 1 }).net).toBeLessThan(i.goal);
  });

  it('finds the steward count that reaches the goal', () => {
    const i = preset('year1');
    const n = stewardsNeeded(i);
    const rate = (n / i.free) * 100;
    expect(computeIncome({ ...i, rate }).net).toBeGreaterThanOrEqual(i.goal - 1e-6);
  });

  it('says unreachable when each subscriber costs more than it brings', () => {
    expect(writersStudioNeeded({ ...preset('cohort'), wsp: 3 })).toBe(Infinity);
  });

  it('says already there when the goal is met', () => {
    expect(writersStudioNeeded({ ...preset('studios'), goal: 1 })).toBe(0);
    expect(stewardsNeeded({ ...preset('studios'), goal: 1 })).toBe(0);
  });
});

describe('parseIncomeInputs', () => {
  it('accepts every preset', () => {
    for (const p of INCOME_PRESETS) expect(parseIncomeInputs(p.inputs)).toEqual(p.inputs);
  });

  it('refuses missing, negative, non-finite, out-of-range and non-number values', () => {
    const ok = preset('cohort');
    const { goal: _omit, ...missing } = ok;
    expect(parseIncomeInputs(missing)).toBeNull();
    expect(parseIncomeInputs({ ...ok, free: -1 })).toBeNull();
    expect(parseIncomeInputs({ ...ok, cpm: Number.NaN })).toBeNull();
    expect(parseIncomeInputs({ ...ok, rate: 101 })).toBeNull();
    expect(parseIncomeInputs({ ...ok, ws: '10' })).toBeNull();
    expect(parseIncomeInputs(null)).toBeNull();
  });

  it('drops unknown keys', () => {
    const parsed = parseIncomeInputs({ ...preset('cohort'), extra: 1 });
    expect(Object.keys(parsed!).sort()).toEqual([...INCOME_INPUT_KEYS].sort());
  });
});

describe('founder figures (LCC-2)', () => {
  const full = preset('year1');
  const team = withoutFounderFinance(full);

  it('withoutFounderFinance removes goal, fixed and invest, and nothing else', () => {
    expect(Object.keys(team).sort()).toEqual(INCOME_INPUT_KEYS.filter((k) => !['goal', 'fixed', 'invest'].includes(k)).sort());
    expect(team.cpm).toBe(full.cpm);
  });

  it('parseScenarioInputs accepts absent founder figures and keeps them absent', () => {
    const parsed = parseScenarioInputs(team);
    expect(parsed).toEqual(team);
    expect('goal' in parsed!).toBe(false);
  });

  it('parseScenarioInputs still requires every team lever and validates founder figures when present', () => {
    const { cpm: _cpm, ...noCpm } = team;
    expect(parseScenarioInputs(noCpm)).toBeNull();
    expect(parseScenarioInputs({ ...team, goal: -1 })).toBeNull();
    expect(parseScenarioInputs(full)).toEqual(full);
  });

  it('team results do not depend on the founder figures', () => {
    const a = computeIncome(forTeamArithmetic(team));
    const b = computeIncome(full);
    for (const k of ['stewards', 'gross', 'fees', 'serve', 'freeCost', 'stewardCoverage'] as const) {
      expect(a[k]).toEqual(b[k]);
    }
    expect(a.revenue).toEqual(b.revenue);
  });
});
