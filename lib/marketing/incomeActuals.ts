/**
 * Actuals beside the income model (SOULLAB-MARKETING-01 #2422).
 *
 * Production aggregates only: counts and sums, never a member id, name or any
 * conversation content. Each figure is read on its own; a failed read becomes
 * "unavailable" with a reason instead of failing the page. Figures with no source
 * yet say "not yet measured" rather than showing a guess.
 *
 * Server-only. Never import from a client component.
 */
import { query } from '@/lib/db/postgres';
import type { IncomeInputs } from '@/lib/marketing/incomeModel';

export type ActualStatus = 'measured' | 'not_measured' | 'unavailable';

export type Actual = {
  key: string;
  label: string;
  value: number | null;
  status: ActualStatus;
  /** Where the number comes from, in plain words. */
  source: string;
  /** Extra context shown under the figure. */
  note?: string;
  /** The model input this figure can replace, when it maps onto one. */
  input?: keyof IncomeInputs;
};

export type IncomeActuals = { asOf: string; windowDays: number; items: Actual[] };

const WINDOW_DAYS = 30;

async function count(sql: string, params: unknown[] = []): Promise<number> {
  const r = await query<{ n: string | number | null }>(sql, params);
  return Number(r.rows[0]?.n ?? 0);
}

async function measured(
  base: Omit<Actual, 'value' | 'status'>,
  read: () => Promise<number>,
): Promise<Actual> {
  try {
    return { ...base, value: await read(), status: 'measured' };
  } catch (err) {
    console.error(`[incomeActuals] ${base.key} read failed:`, err);
    return { ...base, value: null, status: 'unavailable', note: 'Could not be read just now.' };
  }
}

export async function readIncomeActuals(): Promise<IncomeActuals> {
  const since = `NOW() - INTERVAL '${WINDOW_DAYS} days'`;
  const items = await Promise.all([
    measured(
      { key: 'members_total', label: 'Members', source: 'members table, all tiers' },
      () => count(`SELECT COUNT(*) AS n FROM members`),
    ),
    measured(
      {
        key: 'active_free',
        label: `Active free members, last ${WINDOW_DAYS} days`,
        source: 'members on the free tier who sent at least one saved turn',
        note: 'Sanctuary sessions are never saved, so they are not counted.',
        input: 'free',
      },
      () =>
        count(
          `SELECT COUNT(DISTINCT t.user_id) AS n
             FROM conversation_turns t
             JOIN members m ON m.id::text = t.user_id
            WHERE t.role = 'user' AND t.created_at >= ${since}
              AND COALESCE(m.tier, 'free') = 'free'`,
        ),
    ),
    measured(
      {
        key: 'active_all',
        label: `Active members, all tiers, last ${WINDOW_DAYS} days`,
        source: 'members who sent at least one saved turn',
      },
      () =>
        count(
          `SELECT COUNT(DISTINCT t.user_id) AS n
             FROM conversation_turns t
             JOIN members m ON m.id::text = t.user_id
            WHERE t.role = 'user' AND t.created_at >= ${since}`,
        ),
    ),
    measured(
      {
        key: 'turns_saved',
        label: `Member turns saved, last ${WINDOW_DAYS} days`,
        source: 'conversation_turns, member utterances',
      },
      () => count(`SELECT COUNT(*) AS n FROM conversation_turns WHERE role = 'user' AND created_at >= ${since}`),
    ),
    measured(
      {
        key: 'turns_counted',
        label: `Turns counted for limits, last ${WINDOW_DAYS} days`,
        source: 'usage_daily',
        note: 'Far below saved turns until the count-at-save fix (Soullab/Sovereign#2492) is live.',
      },
      () => count(`SELECT COALESCE(SUM(text_turns), 0) AS n FROM usage_daily WHERE usage_date >= (CURRENT_DATE - ${WINDOW_DAYS})`),
    ),
    measured(
      {
        key: 'subscriptions_active',
        label: 'Active paid memberships',
        source: 'members with an active Stripe membership subscription',
        note: 'Membership checkout only. Patron, Studio and practitioner payments are not recorded here.',
      },
      () => count(`SELECT COUNT(*) AS n FROM members WHERE subscription_active = true`),
    ),
    Promise.resolve<Actual>({
      key: 'stewards',
      label: 'Stewards and stewardship revenue',
      value: null,
      status: 'not_measured',
      source: 'No steward ledger yet: /patrons payments go to Stripe and are not recorded in Soullab.',
    }),
    Promise.resolve<Actual>({
      key: 'writers_studio',
      label: "Writer's Studio subscribers",
      value: null,
      status: 'not_measured',
      source: 'Studio purchases are not on sale yet; the holdings ledger is switched off.',
      input: 'ws',
    }),
    Promise.resolve<Actual>({
      key: 'cost_per_member',
      label: 'Cost to serve one active member',
      value: null,
      status: 'not_measured',
      source: 'Measure it as monthly Anthropic Console spend divided by active members. Per-turn tokens are not recorded.',
      input: 'cpm',
    }),
  ]);
  return { asOf: new Date().toISOString(), windowDays: WINDOW_DAYS, items };
}
