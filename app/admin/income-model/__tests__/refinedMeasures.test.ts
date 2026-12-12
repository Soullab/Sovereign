import { describe, it, expect } from '@jest/globals';
import { toRefinement } from '../RefinedMeasures';
import { computeRefinedIncome, refinementProblem, REFINED_FOUNDER_ONLY_RESULTS } from '@/lib/marketing/incomeModel';

describe('toRefinement (WU-E2 page fields)', () => {
  it('treats blank fields as not set, so the refined results match the plain model', () => {
    const r = toRefinement({ costSanctuary: '', overlapWritersStudio: '  ' }, true);
    expect(r.cost?.sanctuary).toBeUndefined();
    expect(r.overlap?.writersStudio).toBeUndefined();
    expect(refinementProblem(r)).toBeNull();
  });

  it('reads MAIA opt-in as a percent', () => {
    const r = toRefinement({ optInWritersStudio: '25' }, false);
    expect(r.maiaOptIn?.writersStudio).toBe(0.25);
  });

  it('ignores founder-only settings outside the founder view', () => {
    const raw = { sanctuaryFixed: '1000', compensation: '500', reservesPct: '10', reinvestPct: '20' };
    const team = toRefinement(raw, false);
    expect(team.sanctuaryFixed).toBeUndefined();
    expect(team.compensation).toBeUndefined();
    expect(team.reservesPct).toBeUndefined();
    expect(team.reinvestPct).toBeUndefined();
    const founder = toRefinement(raw, true);
    expect(founder.sanctuaryFixed).toBe(1000);
    expect(founder.reinvestPct).toBe(20);
  });

  it('outside the founder view, full coverage stays unknown even if a fixed share was typed', () => {
    const inputs = {
      goal: 0, fixed: 0, invest: 0, free: 1000, rate: 8, gift: 33, cpm: 2,
      ws: 0, wsp: 0, os: 0, osp: 0, pr: 0, prp: 0, feep: 2.9, feef: 0.3,
    };
    const r = computeRefinedIncome(inputs, toRefinement({ sanctuaryFixed: '1000' }, false));
    expect(r.stewardCoverageFull).toBeNull();
    expect(REFINED_FOUNDER_ONLY_RESULTS).toContain('stewardCoverageFull');
  });

  it('passes invalid entries through to validation rather than hiding them', () => {
    expect(refinementProblem(toRefinement({ costSanctuary: '-3' }, false))).not.toBeNull();
    expect(refinementProblem(toRefinement({ optInOtherStudios: '150' }, false))).not.toBeNull();
    expect(refinementProblem(toRefinement({ reservesPct: '60', reinvestPct: '60' }, true))).not.toBeNull();
    expect(refinementProblem(toRefinement({ costSanctuary: 'abc' }, false))).not.toBeNull();
  });
});
