/**
 * Writer's Studio growth panel definitions (MKT-CC-02 R1, under SOULLAB-MARKETING-01 #2422).
 *
 * Founder ruling MKT-D4 (2026-11-29) made Writer's Studio the first paid offering. This file
 * names WHAT is tracked on the marketing roadmap's growth panel: metric ids, labels, units
 * and the working rhythm. It deliberately holds NO figures.
 *
 * ⛔ This repository is public. Targets, actuals and the planning price are entered by signed-in
 * admins and stored in the database (lib/marketing/writersGrowthState.ts), never in source.
 * Costs, compensation, debt and cash do not belong on this panel at all: it is visible to the
 * operations role. They stay in the founder's restricted record.
 *
 * Nothing here authorizes a price, a release, an offer or spend. Prices remain held under
 * STUDIO-A-LA-CARTE-01 R1; Writer's Studio release scope stays with #1938; Phase I has no paid
 * spend (MKT-D2).
 *
 * Safe to import from client components (no server-only code).
 */

export type GrowthUnit = 'members' | 'per_month' | 'usd_per_month' | 'percent' | 'count';
export type GrowthGroup = 'outcome' | 'funnel' | 'channel';

export type GrowthMetric = {
  id: string;
  label: string;
  unit: GrowthUnit;
  group: GrowthGroup;
  note?: string;
};

export const GROWTH_STANDING = {
  status: 'planning' as const,
  ruling: 'MKT-D4 · Writer\'s Studio is the first paid offering (founder, 2026-11-29)',
  notice:
    'Planning targets and observed counts only. Every rate is an assumption until measured. ' +
    'The price is a planning figure, not ratified. Nothing here releases a Studio, sets a price, ' +
    'starts an offer or authorizes spend.',
};

export const GROWTH_METRICS: GrowthMetric[] = [
  // Outcomes
  { id: 'paying-members', label: 'Paying writers (active)', unit: 'members', group: 'outcome' },
  { id: 'new-paying-per-month', label: 'New paying writers per month', unit: 'per_month', group: 'outcome' },
  { id: 'monthly-churn', label: 'Monthly cancellations', unit: 'percent', group: 'outcome', note: 'Share of paying writers who leave in a month.' },
  { id: 'planning-price', label: 'Planning price per writer', unit: 'usd_per_month', group: 'outcome', note: 'Not ratified. Prices are held under STUDIO-A-LA-CARTE-01 R1.' },
  // Funnel
  { id: 'qualified-visits-per-month', label: 'Qualified visits per month', unit: 'per_month', group: 'funnel' },
  { id: 'trial-registrations-per-month', label: 'Trial registrations per month', unit: 'per_month', group: 'funnel' },
  { id: 'newsletter-subscribers', label: 'Newsletter subscribers', unit: 'count', group: 'funnel' },
  // Channels (qualified visits per month, deduplicated where possible)
  { id: 'channel-content', label: 'Educational content', unit: 'per_month', group: 'channel', note: 'Writing insight, creative process, manuscript development.' },
  { id: 'channel-partnerships', label: 'Strategic partnerships', unit: 'per_month', group: 'channel', note: 'Writing groups, independent publishers, coaches, literary communities. No paid placements.' },
  { id: 'channel-demonstrations', label: 'Live demonstrations', unit: 'per_month', group: 'channel', note: 'Workshops and real manuscript work, with permission.' },
  { id: 'channel-newsletter', label: 'Newsletter and resources', unit: 'per_month', group: 'channel', note: 'No tracking pixels (#2422 Q5).' },
  { id: 'channel-referrals', label: 'Member referrals', unit: 'per_month', group: 'channel', note: 'Writers inviting writers. No pressure mechanics.' },
];

export const GROWTH_RHYTHM: { day: string; focus: string; deliverable: string }[] = [
  { day: 'Monday', focus: 'Strategy and review', deliverable: 'Review the funnel, retention and audience response' },
  { day: 'Tuesday', focus: 'Content', deliverable: 'One educational article and short-form pieces' },
  { day: 'Wednesday', focus: 'Partnerships', deliverable: 'Five to ten personal outreach contacts' },
  { day: 'Thursday', focus: 'Community', deliverable: 'A live demonstration, workshop or writer conversation' },
  { day: 'Friday', focus: 'Newsletter and follow-up', deliverable: 'Newsletter, trial follow-ups and the weekly founder report' },
];

/** Measures that must never become targets (canon: sovereignty over engagement). */
export const GROWTH_NOT_TARGETS = [
  'Time spent in the Studio',
  'Sessions per week',
  'Words written',
  'Disclosure depth or emotional intensity',
];

export function findGrowthMetric(id: string): GrowthMetric | undefined {
  return GROWTH_METRICS.find((m) => m.id === id);
}

/** Upper bound for any entered figure; protects the board from typos like an extra zero run. */
export const GROWTH_MAX_VALUE = 10_000_000;

/** Null clears a value. Percentages are 0–100; everything else is a non-negative figure. */
export function isValidGrowthValue(metric: GrowthMetric, value: unknown): value is number | null {
  if (value === null) return true;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return false;
  if (metric.unit === 'percent') return value <= 100;
  return value <= GROWTH_MAX_VALUE;
}
