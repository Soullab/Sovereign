/**
 * Soullab income model (planning aid, SOULLAB-MARKETING-01 #2422).
 *
 * Pure arithmetic shared by /admin/income-model and its API. It turns a set of
 * assumptions into one month: money in from each economy, the cost of serving
 * members, payment fees, and what is left for the founder. Nothing here is a
 * forecast, a price decision or release authority.
 *
 * Grounding:
 * - Stewardship is voluntary and buys no capacity or depth (Sanctuary Economy canon;
 *   founder ruling MKT-D5, 2026-11-30). The $19–$99 range comes from that canon.
 * - Writer's Studio is the first paid offering (MKT-D4). Studio and practitioner
 *   prices are placeholders: no price has been decided.
 * - The cost to serve a member is not yet measured in production.
 *
 * Safe to import from client components (no server dependencies).
 */

export type IncomeInputs = {
  /** Founder's monthly income goal, before tax. */
  goal: number;
  /** Fixed running costs per month (hosting, tools, email, support). */
  fixed: number;
  /** Amount already invested, to measure payback. */
  invest: number;
  /** Active free members in a month. */
  free: number;
  /** Percent of free members who become stewards. */
  rate: number;
  /** Average stewardship per steward per month. */
  gift: number;
  /** Cost to serve one active member per month (model usage). */
  cpm: number;
  /** Writer's Studio subscribers and monthly price. */
  ws: number;
  wsp: number;
  /** All other Studios: subscribers and average monthly price. */
  os: number;
  osp: number;
  /** Practitioners and monthly price. */
  pr: number;
  prp: number;
  /** Card processing: percent of each payment plus a fixed amount per payment. */
  feep: number;
  feef: number;
};

export const INCOME_INPUT_KEYS = [
  'goal', 'fixed', 'invest', 'free', 'rate', 'gift', 'cpm',
  'ws', 'wsp', 'os', 'osp', 'pr', 'prp', 'feep', 'feef',
] as const satisfies readonly (keyof IncomeInputs)[];

/** Upper bounds keep a typo from producing a nonsense plan; all inputs are ≥ 0. */
export const INCOME_INPUT_MAX: Record<keyof IncomeInputs, number> = {
  goal: 10_000_000, fixed: 10_000_000, invest: 1_000_000_000,
  free: 10_000_000, rate: 100, gift: 100_000, cpm: 10_000,
  ws: 10_000_000, wsp: 100_000, os: 10_000_000, osp: 100_000,
  pr: 10_000_000, prp: 100_000, feep: 100, feef: 1_000,
};

const BASE: Pick<IncomeInputs, 'goal' | 'fixed' | 'invest' | 'gift' | 'cpm' | 'wsp' | 'osp' | 'prp' | 'feep' | 'feef'> = {
  goal: 10_000, fixed: 2_000, invest: 300_000, gift: 33, cpm: 4,
  wsp: 29, osp: 29, prp: 79, feep: 2.9, feef: 0.3,
};

export type IncomePreset = { id: string; name: string; inputs: IncomeInputs };

/** Starting points only, marked as examples in the UI. */
export const INCOME_PRESETS: IncomePreset[] = [
  { id: 'cohort', name: 'First 100 cohort', inputs: { ...BASE, fixed: 1_500, free: 100, rate: 10, ws: 25, os: 0, pr: 5 } },
  { id: 'year1', name: 'End of year one', inputs: { ...BASE, free: 1_000, rate: 6, ws: 150, os: 60, pr: 25 } },
  { id: 'community', name: 'Community-led only', inputs: { ...BASE, free: 3_000, rate: 4, ws: 0, os: 0, pr: 0 } },
  { id: 'studios', name: 'Studios-led', inputs: { ...BASE, free: 500, rate: 5, ws: 300, os: 120, pr: 40 } },
];

export type IncomeResult = {
  stewards: number;
  revenue: { stewardship: number; writersStudio: number; otherStudios: number; practitioners: number };
  gross: number;
  fees: number;
  serve: number;
  costs: number;
  net: number;
  /** Cost of serving free members only. */
  freeCost: number;
  /** net / goal, or null when there is no goal. */
  goalShare: number | null;
  /** Stewardship revenue / free members' cost, or null when free members cost nothing. */
  stewardCoverage: number | null;
  /** Months to earn back `invest` from money above the goal; null when there is no surplus or nothing invested. */
  paybackMonths: number | null;
};

export function computeIncome(i: IncomeInputs): IncomeResult {
  const stewards = (i.free * i.rate) / 100;
  const revenue = {
    stewardship: stewards * i.gift,
    writersStudio: i.ws * i.wsp,
    otherStudios: i.os * i.osp,
    practitioners: i.pr * i.prp,
  };
  const gross = revenue.stewardship + revenue.writersStudio + revenue.otherStudios + revenue.practitioners;
  const payments = stewards + i.ws + i.os + i.pr;
  const fees = (gross * i.feep) / 100 + payments * i.feef;
  // Studio and practitioner members use MAIA too, so they cost the same to serve.
  const serve = (i.free + i.ws + i.os + i.pr) * i.cpm;
  const costs = i.fixed + serve + fees;
  const net = gross - costs;
  const freeCost = i.free * i.cpm;
  const surplus = net - i.goal;
  return {
    stewards,
    revenue,
    gross,
    fees,
    serve,
    costs,
    net,
    freeCost,
    goalShare: i.goal > 0 ? net / i.goal : null,
    stewardCoverage: freeCost > 0 ? revenue.stewardship / freeCost : null,
    paybackMonths: i.invest > 0 && surplus > 0 ? i.invest / surplus : null,
  };
}

/** 0 = already there; Infinity = each extra unit loses money, so the goal can't be reached this way. */
export type Needed = number;

/** Writer's Studio subscribers needed to reach the goal, everything else held as set. */
export function writersStudioNeeded(i: IncomeInputs): Needed {
  const gap = i.goal - computeIncome({ ...i, ws: 0 }).net;
  if (gap <= 0) return 0;
  const perUnit = i.wsp * (1 - i.feep / 100) - i.feef - i.cpm;
  return perUnit > 0 ? Math.ceil(gap / perUnit) : Infinity;
}

/** Stewards needed to reach the goal. Stewards are free members already being served. */
export function stewardsNeeded(i: IncomeInputs): Needed {
  const gap = i.goal - computeIncome({ ...i, rate: 0 }).net;
  if (gap <= 0) return 0;
  const perUnit = i.gift * (1 - i.feep / 100) - i.feef;
  return perUnit > 0 ? Math.ceil(gap / perUnit) : Infinity;
}

/**
 * Validate untrusted inputs (API bodies, stored rows). Returns null if any key is
 * missing, not a finite number, negative or above its bound.
 */
export function parseIncomeInputs(raw: unknown): IncomeInputs | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  const out = {} as IncomeInputs;
  for (const k of INCOME_INPUT_KEYS) {
    const v = src[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > INCOME_INPUT_MAX[k]) return null;
    out[k] = v;
  }
  return out;
}
