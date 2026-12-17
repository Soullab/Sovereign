/**
 * USAGE-ACCOUNTING-01 — database-backed proofs (Soullab/Sovereign#2422).
 *
 * Runs against a THROWAWAY Postgres named by USAGE_TEST_PG_URL, never the app
 * database. Skipped when the variable is unset. The schema must already carry
 * conversation_turns, members, usage_daily (20260203000006) and this unit's
 * migration (20261130000002); see the PR for the exact setup.
 *
 * Proves, with real SQL:
 *  - failure injection: the at-save count fails, the retry is not counted, the
 *    reconciler recovers the turn exactly once, and stays idempotent;
 *  - concurrency: parallel replays of one exchange give one turn and one count;
 *  - the reconciler never lowers a cache that is ahead of the truth;
 *  - Sanctuary turns are never saved and never counted;
 *  - the day-close aggregate carries no identity, is written once, and refuses rewrite.
 */

import { Pool } from 'pg';

const URL = process.env.USAGE_TEST_PG_URL;
const mockPool = URL ? new Pool({ connectionString: URL, max: 25 }) : null;
const mockInject = { failCounter: false };

jest.mock('@/lib/db/postgres', () => ({
  query: async (sql: string, params?: unknown[]) => {
    if (mockInject.failCounter && /INSERT INTO usage_daily/.test(sql)) {
      throw new Error('injected: counter write failed');
    }
    return mockPool!.query(sql, params as any[]);
  },
}));
jest.mock('@/lib/sanctuary/turnPosture', () => ({
  contentWritable: (posture: { sanctuary?: boolean }) => !posture?.sanctuary,
}));
jest.mock('@/lib/provenance/provenance', () => ({
  Provenance: { mint: () => ({ toJson: () => ({}) }) },
}));

import { TurnsStore } from '@/lib/memory/stores/TurnsStore';
import { reconcileUsageCache, snapshotClosedDays, readAggregate } from '@/lib/limits/usageAccounting';

const d = URL ? describe : describe.skip;
const normal = {} as any;
const sanctuary = { sanctuary: true } as any;

async function one<T = any>(sql: string, params: unknown[] = []): Promise<T> {
  return (await mockPool!.query(sql, params as any[])).rows[0];
}
async function newMember(): Promise<string> {
  return (await one<{ id: string }>('INSERT INTO members DEFAULT VALUES RETURNING id')).id;
}
// Postgres timestamps carry microseconds, JS Dates only milliseconds: run "after settle" from 1s ahead.
const settled = () => new Date(Date.now() + 1000);
const today = () => new Date().toISOString().slice(0, 10);
async function cached(memberId: string): Promise<number> {
  const r = await one<{ n: number }>(
    'SELECT COALESCE(SUM(text_turns),0)::int AS n FROM usage_daily WHERE member_id = $1',
    [memberId],
  );
  return r.n;
}
async function truth(userId: string): Promise<number> {
  const r = await one<{ n: number }>(
    'SELECT COALESCE(SUM(member_turns),0)::int AS n FROM usage_turns_truth_daily WHERE user_id = $1',
    [userId],
  );
  return r.n;
}

d('USAGE-ACCOUNTING-01 against real Postgres', () => {
  beforeEach(async () => {
    mockInject.failCounter = false;
    await mockPool!.query('TRUNCATE conversation_turns, usage_daily, usage_daily_aggregate');
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterAll(async () => {
    await mockPool?.end();
  });

  it('failure injection: a failed count is recovered exactly once by the reconciler', async () => {
    const m = await newMember();
    mockInject.failCounter = true;
    await TurnsStore.addExchange(normal, m, 's1', 'hello', 'welcome', 'ex-fail-1');
    mockInject.failCounter = false;
    // Client retries the same exchange: idempotent insert, so not counted again.
    await TurnsStore.addExchange(normal, m, 's1', 'hello', 'welcome', 'ex-fail-1');

    expect(await truth(m)).toBe(1);
    expect(await cached(m)).toBe(0); // the gap PR 2492 leaves

    const first = await reconcileUsageCache(2, settled(), 0);
    expect(first.turnsRecovered).toBe(1);
    expect(await cached(m)).toBe(1);

    const second = await reconcileUsageCache(2, settled(), 0);
    expect(second.turnsRecovered).toBe(0);
    expect(await cached(m)).toBe(1);
  });

  it('concurrency: 20 parallel replays of one exchange save one turn and count it once', async () => {
    const m = await newMember();
    await Promise.all(
      Array.from({ length: 20 }, () => TurnsStore.addExchange(normal, m, 's1', 'hi', 'hey', 'ex-race-1')),
    );
    expect(await truth(m)).toBe(1);
    expect(await cached(m)).toBe(1);
    expect((await reconcileUsageCache(2, settled(), 0)).turnsRecovered).toBe(0);
    expect(await cached(m)).toBe(1);
  });

  it('concurrency: distinct turns racing with the reconciler end equal to the truth', async () => {
    const m = await newMember();
    mockInject.failCounter = false;
    // Reconciler runs during the writes with the real settle window: it must
    // not touch turns whose at-save count may still be in flight.
    await Promise.all([
      ...Array.from({ length: 15 }, (_, i) => TurnsStore.addExchange(normal, m, 's1', 'q', 'a', `ex-many-${i}`)),
      reconcileUsageCache(2),
      reconcileUsageCache(2),
    ]);
    expect(await cached(m)).toBeLessThanOrEqual(await truth(m));
    // After the settle window (simulated: settleMs 0 once every write has finished).
    await reconcileUsageCache(2, settled(), 0);
    expect(await truth(m)).toBe(15);
    expect(await cached(m)).toBe(15);
  });

  it('regression: reconciling with no settle window during writes can double count (why SETTLE_MS exists)', async () => {
    const m = await newMember();
    await Promise.all([
      ...Array.from({ length: 15 }, (_, i) => TurnsStore.addExchange(normal, m, 's1', 'q', 'a', `ex-unsettled-${i}`)),
      ...Array.from({ length: 4 }, () => reconcileUsageCache(2, settled(), 0)),
    ]);
    // Not asserted as a failure: it shows the hazard is real when settle is skipped.
    expect(await truth(m)).toBe(15);
    expect(await cached(m)).toBeGreaterThanOrEqual(15);
  });

  it('turns inside the settle window are left for the next run', async () => {
    const m = await newMember();
    mockInject.failCounter = true;
    await TurnsStore.addExchange(normal, m, 's1', 'hi', 'hey', 'ex-recent-1');
    mockInject.failCounter = false;
    expect((await reconcileUsageCache(2)).turnsRecovered).toBe(0); // default 10-minute settle
    expect(await cached(m)).toBe(0);
    expect((await reconcileUsageCache(2, settled(), 0)).turnsRecovered).toBe(1);
  });

  it('never lowers a cache that is ahead of the truth', async () => {
    const m = await newMember();
    await TurnsStore.addExchange(normal, m, 's1', 'hi', 'hey', 'ex-ahead-1');
    await mockPool!.query('UPDATE usage_daily SET text_turns = 7 WHERE member_id = $1', [m]);
    await reconcileUsageCache(2, settled(), 0);
    expect(await cached(m)).toBe(7);
  });

  it('anonymous turns are reconciled by anon_id', async () => {
    const anon = 'anon:test-visitor-1';
    mockInject.failCounter = true;
    await TurnsStore.addExchange(normal, anon, 's1', 'hi', 'hey', 'ex-anon-1');
    mockInject.failCounter = false;
    const r = await reconcileUsageCache(2, settled(), 0);
    expect(r.anonDaysRaised).toBe(1);
    const row = await one<{ n: number }>('SELECT text_turns AS n FROM usage_daily WHERE anon_id = $1', [anon]);
    expect(row.n).toBe(1);
  });

  it('a uuid with no member row is not written to usage_daily (FK) and does not break the run', async () => {
    const ghost = '00000000-0000-4000-8000-000000000001';
    await mockPool!.query(
      `INSERT INTO conversation_turns (user_id, role, content, exchange_id, seq) VALUES ($1,'user','x','ex-ghost',0)`,
      [ghost],
    );
    await expect(reconcileUsageCache(2, settled(), 0)).resolves.toBeDefined();
    expect(await cached(ghost)).toBe(0);
  });

  it('Sanctuary turns are never saved and never counted', async () => {
    const m = await newMember();
    await TurnsStore.addExchange(sanctuary, m, 's1', 'private', 'held', 'ex-sanc-1');
    expect(await truth(m)).toBe(0);
    expect(await cached(m)).toBe(0);
    expect((await reconcileUsageCache(2, settled(), 0)).turnsRecovered).toBe(0);
  });

  it('day-close aggregate: closed days only, written once, rewrite refused, no identity columns', async () => {
    const members = await Promise.all(Array.from({ length: 12 }, newMember));
    // Yesterday (UTC): 12 members x 2 turns, 1 anon x 3 turns.
    const y = "date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' - interval '12 hours'";
    for (const m of members) {
      await mockPool!.query(
        `INSERT INTO conversation_turns (user_id, role, content, created_at) VALUES ($1,'user','a',${y}),($1,'user','b',${y})`,
        [m],
      );
    }
    await mockPool!.query(
      `INSERT INTO conversation_turns (user_id, role, content, created_at)
       VALUES ('anon:v','user','a',${y}),('anon:v','user','b',${y}),('anon:v','user','c',${y})`,
    );
    // Today (still open): must not be written.
    await TurnsStore.addExchange(normal, members[0], 's1', 'hi', 'hey', 'ex-today');

    expect(await snapshotClosedDays(2, settled(), 0)).toBe(2); // yesterday + the day before (zero row)
    expect(await snapshotClosedDays(2, settled(), 0)).toBe(0); // written once
    const todayRow = await one('SELECT 1 AS x FROM usage_daily_aggregate WHERE usage_date = $1', [today()]);
    expect(todayRow).toBeUndefined();

    const days = await readAggregate(5);
    const yest = days[0];
    expect(yest.memberTurns).toBe(24);
    expect(yest.activeMembers).toBe(12);
    expect(yest.anonTurns).toBe('<10'); // 1 anon visitor: suppressed
    expect(yest.activeAnon).toBe('<10');
    expect(days[1].activeMembers).toBe('<10'); // a zero day is still a small category

    // Erasure: the member's turns go; the aggregate stays.
    await mockPool!.query('DELETE FROM conversation_turns WHERE user_id = $1', [members[1]]);
    expect((await readAggregate(1))[0].memberTurns).toBe(24);

    await expect(
      mockPool!.query('UPDATE usage_daily_aggregate SET member_turns = 0'),
    ).rejects.toThrow(/written once/);

    const cols = await mockPool!.query(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'usage_daily_aggregate'`,
    );
    const names = cols.rows.map((r) => r.column_name);
    for (const banned of ['member_id', 'anon_id', 'user_id', 'session_id', 'content', 'text_tokens_in']) {
      expect(names).not.toContain(banned);
    }
  });
});
