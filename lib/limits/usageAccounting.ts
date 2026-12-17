/**
 * USAGE-ACCOUNTING-01 — durable, recoverable turn accounting (Soullab/Sovereign#2422).
 *
 * `conversation_turns` (member utterances) is the source of truth for turn counts.
 * `usage_daily.text_turns` is a fast cache used only by the dignity pause. It is
 * incremented at save (TurnsStore → LimitsEnforcer.recordUsage), and that write
 * can fail without blocking the save; a retry is then not counted again because
 * the insert is idempotent. The reconciler here closes that gap: it raises the
 * cache to the truth and never lowers it.
 *
 * The day-close aggregate holds no identity, content or tokens and is written
 * once per closed UTC day (founder ruling 2026-11-30). Readers suppress any
 * category with fewer than SMALL_CATEGORY members.
 *
 * Server-only. Aggregate output only: nothing here returns an id or content.
 */

import { query } from '@/lib/db/postgres';

const UUID_PATTERN = '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
const ANON_PATTERN = 'anon:%';
export const SMALL_CATEGORY = 10;
const DAY_MS = 86_400_000;

/**
 * A turn is only reconciled once it is older than this. The at-save count runs
 * right after the insert; if the reconciler raised the cache for a turn whose
 * count was still in flight, that count would then land on top and double it
 * (found by the concurrency proof). Waiting out the settle window means every
 * at-save count has either landed or failed, so the cache can never exceed the
 * truth, and a missed count is recovered on the next run.
 */
export const SETTLE_MS = 10 * 60_000;

/** UTC midnight `daysBack` days before `now`'s UTC day. */
export function utcDayStart(now: Date, daysBack = 0): Date {
  const d = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return new Date(d - daysBack * DAY_MS);
}

export type ReconcileResult = {
  windowStart: string;
  memberDaysRaised: number;
  anonDaysRaised: number;
  /** Turns the cache had missed. Non-zero means the at-save count failed somewhere. */
  turnsRecovered: number;
};

/**
 * Raise `usage_daily.text_turns` to the saved-turn truth for the current UTC day
 * and the `windowDays` before it, counting only turns older than `settleMs`.
 * Idempotent; never decreases a count; never raises past the settled truth.
 */
export async function reconcileUsageCache(
  windowDays = 2,
  now = new Date(),
  settleMs = SETTLE_MS,
): Promise<ReconcileResult> {
  const since = utcDayStart(now, windowDays);
  const settledBefore = new Date(now.getTime() - settleMs);

  // Members: only ids that exist in `members` (usage_daily.member_id is a FK).
  const members = await query<{ days: number; recovered: number }>(
    `WITH truth AS MATERIALIZED (
       SELECT t.user_id::uuid AS member_id,
              (t.created_at AT TIME ZONE 'UTC')::date AS usage_date,
              COUNT(*)::int AS n
         FROM conversation_turns t
        WHERE t.role = 'user' AND t.created_at >= $1 AND t.created_at < $3 AND t.user_id ~* $2
        GROUP BY 1, 2
     ), behind AS (
       SELECT tr.member_id, tr.usage_date, tr.n, COALESCE(u.text_turns, 0) AS cached
         FROM truth tr
         JOIN members m ON m.id = tr.member_id
         LEFT JOIN usage_daily u ON u.member_id = tr.member_id AND u.usage_date = tr.usage_date
        WHERE tr.n > COALESCE(u.text_turns, 0)
     ), raised AS (
       INSERT INTO usage_daily (member_id, usage_date, text_turns)
       SELECT member_id, usage_date, n FROM behind
       ON CONFLICT (member_id, usage_date) DO UPDATE
         SET text_turns = GREATEST(usage_daily.text_turns, EXCLUDED.text_turns), updated_at = NOW()
       RETURNING 1
     )
     SELECT (SELECT COUNT(*) FROM raised)::int AS days,
            COALESCE((SELECT SUM(n - cached) FROM behind), 0)::int AS recovered`,
    [since.toISOString(), UUID_PATTERN, settledBefore.toISOString()],
  );

  const anon = await query<{ days: number; recovered: number }>(
    `WITH truth AS MATERIALIZED (
       SELECT t.user_id AS anon_id,
              (t.created_at AT TIME ZONE 'UTC')::date AS usage_date,
              COUNT(*)::int AS n
         FROM conversation_turns t
        WHERE t.role = 'user' AND t.created_at >= $1 AND t.created_at < $3 AND t.user_id LIKE $2
        GROUP BY 1, 2
     ), behind AS (
       SELECT tr.anon_id, tr.usage_date, tr.n, COALESCE(u.text_turns, 0) AS cached
         FROM truth tr
         LEFT JOIN usage_daily u ON u.anon_id = tr.anon_id AND u.usage_date = tr.usage_date
        WHERE tr.n > COALESCE(u.text_turns, 0)
     ), raised AS (
       INSERT INTO usage_daily (anon_id, usage_date, text_turns)
       SELECT anon_id, usage_date, n FROM behind
       ON CONFLICT (anon_id, usage_date) DO UPDATE
         SET text_turns = GREATEST(usage_daily.text_turns, EXCLUDED.text_turns), updated_at = NOW()
       RETURNING 1
     )
     SELECT (SELECT COUNT(*) FROM raised)::int AS days,
            COALESCE((SELECT SUM(n - cached) FROM behind), 0)::int AS recovered`,
    [since.toISOString(), ANON_PATTERN, settledBefore.toISOString()],
  );

  const m = members.rows[0] ?? { days: 0, recovered: 0 };
  const a = anon.rows[0] ?? { days: 0, recovered: 0 };
  return {
    windowStart: since.toISOString().slice(0, 10),
    memberDaysRaised: Number(m.days),
    anonDaysRaised: Number(a.days),
    turnsRecovered: Number(m.recovered) + Number(a.recovered),
  };
}

/**
 * Write the anonymous aggregate for each closed UTC day in the lookback that has
 * no row yet. A day counts as closed only once its end is `settleMs` in the past,
 * so a turn still being saved at midnight is not missed. Existing days are left
 * alone. Returns the number of days written.
 */
export async function snapshotClosedDays(
  lookbackDays = 2,
  now = new Date(),
  settleMs = SETTLE_MS,
): Promise<number> {
  const from = utcDayStart(now, lookbackDays);
  const today = utcDayStart(new Date(now.getTime() - settleMs), 0);
  if (from >= today) return 0;
  const result = await query(
    `INSERT INTO usage_daily_aggregate
       (usage_date, member_turns, anon_turns, unattributed_turns, active_members, active_anon)
     SELECT d.day::date,
            COUNT(t.user_id) FILTER (WHERE t.user_id ~* $3)::int,
            COUNT(t.user_id) FILTER (WHERE t.user_id LIKE $4)::int,
            COUNT(t.user_id) FILTER (WHERE t.user_id !~* $3 AND t.user_id NOT LIKE $4)::int,
            COUNT(DISTINCT t.user_id) FILTER (WHERE t.user_id ~* $3)::int,
            COUNT(DISTINCT t.user_id) FILTER (WHERE t.user_id LIKE $4)::int
       FROM generate_series($1::date, $2::date - 1, interval '1 day') AS d(day)
       LEFT JOIN conversation_turns t
         ON t.role = 'user'
        AND (t.created_at AT TIME ZONE 'UTC')::date = d.day::date
      GROUP BY d.day
     ON CONFLICT (usage_date) DO NOTHING`,
    [from.toISOString().slice(0, 10), today.toISOString().slice(0, 10), UUID_PATTERN, ANON_PATTERN],
  );
  return result.rowCount ?? 0;
}

export type Suppressed = number | '<10';

/** A count of people, or a total belonging to fewer than SMALL_CATEGORY people, is never shown exact. */
export function suppress(value: number, people: number): Suppressed {
  return people < SMALL_CATEGORY ? '<10' : value;
}

export type AggregateDay = {
  date: string;
  memberTurns: Suppressed;
  activeMembers: Suppressed;
  anonTurns: Suppressed;
  activeAnon: Suppressed;
  /** Identity of unknown shape; people cannot be counted, so the turn total itself must reach the threshold. */
  unattributedTurns: Suppressed;
};

/** Read closed-day aggregates (most recent first) with small categories suppressed. */
export async function readAggregate(days = 30): Promise<AggregateDay[]> {
  const result = await query<{
    usage_date: string | Date;
    member_turns: number;
    anon_turns: number;
    unattributed_turns: number;
    active_members: number;
    active_anon: number;
  }>(
    `SELECT usage_date, member_turns, anon_turns, unattributed_turns, active_members, active_anon
       FROM usage_daily_aggregate
      ORDER BY usage_date DESC
      LIMIT $1`,
    [days],
  );
  return result.rows.map((r) => ({
    date: r.usage_date instanceof Date ? r.usage_date.toISOString().slice(0, 10) : String(r.usage_date),
    memberTurns: suppress(Number(r.member_turns), Number(r.active_members)),
    activeMembers: suppress(Number(r.active_members), Number(r.active_members)),
    anonTurns: suppress(Number(r.anon_turns), Number(r.active_anon)),
    activeAnon: suppress(Number(r.active_anon), Number(r.active_anon)),
    unattributedTurns: suppress(Number(r.unattributed_turns), Number(r.unattributed_turns)),
  }));
}
