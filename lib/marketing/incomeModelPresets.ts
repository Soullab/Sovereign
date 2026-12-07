/**
 * Income model examples (SOULLAB-MARKETING-01 #2422). Starting points only, marked as
 * examples in the UI.
 *
 * Server-side only (LCC-2): the founder figures in these examples (goal, fixed,
 * invest) are removed by the API for anyone but the founder, so this module is
 * imported by the API route and tests, never by the page.
 */
import type { IncomeInputs } from './incomeModel';

const BASE: Pick<IncomeInputs, 'goal' | 'fixed' | 'invest' | 'gift' | 'cpm' | 'wsp' | 'osp' | 'prp' | 'feep' | 'feef'> = {
  goal: 10_000, fixed: 2_000, invest: 300_000, gift: 33, cpm: 4,
  wsp: 29, osp: 29, prp: 79, feep: 2.9, feef: 0.3,
};

export type FullIncomePreset = { id: string; name: string; inputs: IncomeInputs };

export const INCOME_PRESETS: FullIncomePreset[] = [
  { id: 'cohort', name: 'First 100 cohort', inputs: { ...BASE, fixed: 1_500, free: 100, rate: 10, ws: 25, os: 0, pr: 5 } },
  { id: 'year1', name: 'End of year one', inputs: { ...BASE, free: 1_000, rate: 6, ws: 150, os: 60, pr: 25 } },
  { id: 'community', name: 'Community-led only', inputs: { ...BASE, free: 3_000, rate: 4, ws: 0, os: 0, pr: 0 } },
  { id: 'studios', name: 'Studios-led', inputs: { ...BASE, free: 500, rate: 5, ws: 300, os: 120, pr: 40 } },
];
