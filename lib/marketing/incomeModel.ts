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

/**
 * Examples served to the page. Their founder figures are removed for anyone but the
 * founder, so the example values live server-side in ./incomeModelPresets (LCC-2) and
 * never ship in the page bundle.
 */
export type IncomePreset = { id: string; name: string; inputs: ScenarioInputs };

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
  // Legacy simplification: every subscriber is costed as a separate person at the same
  // cost to serve. Under STUDIO-A-LA-CARTE R1 (MAIA off by default in a Studio) that no
  // longer holds by default; computeRefinedIncome below separates people, offerings and
  // MAIA use (WU-E1, #2422). This function is kept unchanged until the page moves over.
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

/**
 * WU-E1 (#2422, authorized by the founder 2026-12-11): refined arithmetic.
 *
 * Separates unique people from products bought, gives each offering its own cost to
 * serve, costs MAIA only for those who use it, and names each measure. Every field is
 * optional: with none set, the results equal computeIncome's (gross, fees and the cost
 * of serving are identical).
 *
 * Reading `free` with overlap: when any overlap is set, `free` means every active
 * Sanctuary/MAIA participant, paying or not.
 *
 * Known limitation (one level of overlap): subscribers OUTSIDE that pool are assumed
 * to be distinct from one another, because overlap between Studios outside the pool is
 * unknown. The person count is therefore an upper bound, not an exact count, whenever
 * more than one offering has subscribers outside the pool (see `peopleIsExact`).
 *
 * Validation: every number must be finite and ≥ 0, each opt-in share ≤ 1, and
 * reservesPct + reinvestPct ≤ 100; otherwise computeRefinedIncome throws a RangeError
 * (use refinementProblem to check first). An overlap larger than is possible (more
 * than the offering's subscribers or the Sanctuary population) is bounded to what is
 * possible and named in `adjusted`.
 *
 * No real cost figure lives here. Cost facts are founder-supplied (ruling Q1, #1974).
 */
export type IncomeRefinement = {
  /** Cost to serve per person per month, by service. Each defaults to `cpm`. */
  cost?: { sanctuary?: number; writersStudio?: number; otherStudios?: number; practitioners?: number };
  /** How many of each offering's subscribers are also counted in `free`. Default 0. */
  overlap?: { writersStudio?: number; otherStudios?: number; practitioners?: number };
  /**
   * Share (0–1) of subscribers NOT in `free` who have connected MAIA (opt-in, R1) and
   * so also incur the Sanctuary cost. Default 0.
   */
  maiaOptIn?: { writersStudio?: number; otherStudios?: number; practitioners?: number };
  /** Fixed cost allocated to the Sanctuary, for full stewardship coverage. Part of `fixed`, not added to it. */
  sanctuaryFixed?: number;
  /** Team compensation per month, outside the founder goal. Default 0. */
  compensation?: number;
  /** Percent of positive operating income set aside as reserves / for reinvestment. Default 0. */
  reservesPct?: number;
  reinvestPct?: number;
};

export type RefinedIncomeResult = {
  /**
   * People served: the free/Sanctuary pool plus subscribers outside it. An upper bound
   * on unique people, because cross-Studio overlap outside the pool is unknown.
   */
  peopleUpperBound: number;
  /** True only when at most one offering has subscribers outside the pool, so the count is exact. */
  peopleIsExact: boolean;
  /** Refinement values that were bounded to what is possible (e.g. 'overlap.writersStudio'). */
  adjusted: string[];
  stewards: number;
  revenue: IncomeResult['revenue'];
  /** All money in, before fees. */
  gross: number;
  fees: number;
  /** Variable cost to serve, by service, and in total. */
  variable: { sanctuary: number; writersStudio: number; otherStudios: number; practitioners: number; total: number };
  /** gross − fees − variable. */
  contributionMargin: number;
  /** contributionMargin / gross, or null when there is no money in. */
  contributionMarginRate: number | null;
  /** Stewardship after its own payment fees. */
  netStewardship: number;
  /** netStewardship / Sanctuary variable cost, or null when that cost is 0. */
  stewardCoverageVariable: number | null;
  /**
   * FOUNDER-ONLY: netStewardship / (Sanctuary variable + sanctuaryFixed), or null when
   * sanctuaryFixed is not given or the total is 0. Founder-only because sanctuaryFixed
   * (a share of `fixed`) can be worked back from it and the team-visible figures.
   */
  stewardCoverageFull: number | null;
  /** FOUNDER-ONLY (uses `fixed`): contributionMargin − fixed − compensation. */
  operatingIncome: number;
  /** FOUNDER-ONLY: set aside from positive operating income. */
  reserves: number;
  reinvest: number;
  /** FOUNDER-ONLY: operating income after reserves and reinvestment. */
  available: number;
};

/**
 * Results derived from founder figures (MKT-D6/LCC-2), or from which one can be worked
 * back: never shown to anyone but the founder unless explicitly cleared.
 */
export const REFINED_FOUNDER_ONLY_RESULTS = [
  'stewardCoverageFull', 'operatingIncome', 'reserves', 'reinvest', 'available',
] as const satisfies readonly (keyof RefinedIncomeResult)[];

const OFFERINGS = ['writersStudio', 'otherStudios', 'practitioners'] as const;
const okNumber = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/** The first problem with a refinement, or null when it is valid. */
export function refinementProblem(r: IncomeRefinement): string | null {
  const groups = { cost: r.cost, overlap: r.overlap, maiaOptIn: r.maiaOptIn } as const;
  for (const [name, g] of Object.entries(groups)) {
    if (g === undefined) continue;
    for (const [k, v] of Object.entries(g)) {
      if (v === undefined) continue;
      if (!okNumber(v)) return `${name}.${k} must be a finite number ≥ 0`;
      if (name === 'maiaOptIn' && (v as number) > 1) return `maiaOptIn.${k} must be ≤ 1`;
    }
  }
  for (const k of ['sanctuaryFixed', 'compensation', 'reservesPct', 'reinvestPct'] as const) {
    if (r[k] !== undefined && !okNumber(r[k])) return `${k} must be a finite number ≥ 0`;
  }
  if ((r.reservesPct ?? 0) + (r.reinvestPct ?? 0) > 100) {
    return 'reservesPct + reinvestPct must not exceed 100';
  }
  return null;
}

export function computeRefinedIncome(i: IncomeInputs, r: IncomeRefinement = {}): RefinedIncomeResult {
  const problem = refinementProblem(r);
  if (problem) throw new RangeError(`income refinement: ${problem}`);
  const base = computeIncome(i);
  const cost = {
    sanctuary: r.cost?.sanctuary ?? i.cpm,
    writersStudio: r.cost?.writersStudio ?? i.cpm,
    otherStudios: r.cost?.otherStudios ?? i.cpm,
    practitioners: r.cost?.practitioners ?? i.cpm,
  };
  const subs = { writersStudio: i.ws, otherStudios: i.os, practitioners: i.pr };

  const adjusted: string[] = [];
  let people = i.free;
  let sanctuaryUsers = i.free;
  let offeringsOutside = 0;
  for (const o of OFFERINGS) {
    const asked = r.overlap?.[o] ?? 0;
    // Overlap cannot exceed the offering's subscribers or the Sanctuary population.
    const inPool = Math.min(asked, subs[o], i.free);
    if (inPool < asked) adjusted.push(`overlap.${o}`);
    const outside = subs[o] - inPool;
    if (outside > 0) offeringsOutside += 1;
    people += outside;
    sanctuaryUsers += outside * (r.maiaOptIn?.[o] ?? 0);
  }

  const variable = {
    sanctuary: sanctuaryUsers * cost.sanctuary,
    writersStudio: subs.writersStudio * cost.writersStudio,
    otherStudios: subs.otherStudios * cost.otherStudios,
    practitioners: subs.practitioners * cost.practitioners,
    total: 0,
  };
  variable.total = variable.sanctuary + variable.writersStudio + variable.otherStudios + variable.practitioners;

  const contributionMargin = base.gross - base.fees - variable.total;
  const netStewardship =
    base.revenue.stewardship - (base.revenue.stewardship * i.feep) / 100 - base.stewards * i.feef;
  const fullBase = r.sanctuaryFixed === undefined ? 0 : variable.sanctuary + r.sanctuaryFixed;

  const operatingIncome = contributionMargin - i.fixed - (r.compensation ?? 0);
  const positive = Math.max(0, operatingIncome);
  const reserves = (positive * (r.reservesPct ?? 0)) / 100;
  const reinvest = (positive * (r.reinvestPct ?? 0)) / 100;

  return {
    peopleUpperBound: people,
    peopleIsExact: offeringsOutside <= 1,
    adjusted,
    stewards: base.stewards,
    revenue: base.revenue,
    gross: base.gross,
    fees: base.fees,
    variable,
    contributionMargin,
    contributionMarginRate: base.gross > 0 ? contributionMargin / base.gross : null,
    netStewardship,
    stewardCoverageVariable: variable.sanctuary > 0 ? netStewardship / variable.sanctuary : null,
    stewardCoverageFull: fullBase > 0 ? netStewardship / fullBase : null,
    operatingIncome,
    reserves,
    reinvest,
    available: operatingIncome - reserves - reinvest,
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

/**
 * LCC-2 (#2422, founder ruling MKT-D6, 2026-12-05): the founder's own finances are
 * founder-only. Operations keeps the rest of the model, including the cost to serve a
 * member. Results that are worked out from these three (what is left for the founder,
 * share of goal, payback, members needed to reach the goal, total costs) are
 * founder-only too.
 */
export const FOUNDER_FINANCE_KEYS = ['goal', 'fixed', 'invest'] as const satisfies readonly (keyof IncomeInputs)[];
export type FounderFinanceKey = (typeof FOUNDER_FINANCE_KEYS)[number];
export type TeamIncomeInputs = Omit<IncomeInputs, FounderFinanceKey>;
/** Saved scenarios: team levers always present; founder figures absent when never set. */
export type ScenarioInputs = TeamIncomeInputs & Partial<Pick<IncomeInputs, FounderFinanceKey>>;

export function isFounderFinanceKey(k: string): k is FounderFinanceKey {
  return (FOUNDER_FINANCE_KEYS as readonly string[]).includes(k);
}

/**
 * Like parseIncomeInputs, but a founder figure may be absent (never set, or set by
 * someone who cannot see it). An absent figure stays absent: it is unknown, not zero.
 */
export function parseScenarioInputs(raw: unknown): ScenarioInputs | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  const out: Record<string, number> = {};
  for (const k of INCOME_INPUT_KEYS) {
    const v = src[k];
    if (v === undefined && isFounderFinanceKey(k)) continue;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > INCOME_INPUT_MAX[k]) return null;
    out[k] = v;
  }
  return out as ScenarioInputs;
}

/** The same inputs with the founder's figures removed (not zeroed). */
export function withoutFounderFinance(i: ScenarioInputs): TeamIncomeInputs {
  const out: Record<string, number> = {};
  for (const k of INCOME_INPUT_KEYS) {
    if (!isFounderFinanceKey(k)) out[k] = i[k];
  }
  return out as TeamIncomeInputs;
}

/**
 * Arithmetic needs a number for every input. Founder figures that are unknown are
 * filled with 0 here ONLY so the team results can be worked out; none of the team
 * results (money in, fees, cost to serve, stewards, stewardship coverage) depends on
 * them. Never display a founder-only result computed from this.
 */
export function forTeamArithmetic(i: ScenarioInputs): IncomeInputs {
  return { ...i, goal: i.goal ?? 0, fixed: i.fixed ?? 0, invest: i.invest ?? 0 };
}
