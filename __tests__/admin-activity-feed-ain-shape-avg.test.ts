/**
 * Admin activity feed — AIN-shape averages over boolean columns.
 *
 * ain_shape_telemetry.mirror / bridge / next_step are BOOLEAN NOT NULL
 * (database/migrations/020_ain_shape_telemetry.sql). Postgres has no
 * avg(boolean): a bare AVG(mirror) fails with 42883, the depth block's catch
 * logs "[ActivityFeed] depth error:" and the AIN-shape panel silently shows
 * zeros. These tests pin the ::int cast and the unchanged response shape.
 * The query layer is mocked; no database or member data is touched.
 */

const mockQuery = jest.fn();
jest.mock('@/lib/db/postgres', () => ({ query: (...a: unknown[]) => mockQuery(...a) }));
jest.mock('@/lib/admin/adminAuth', () => ({ checkAdminAuth: async () => ({ authed: true }) }));

import { POST } from '@/app/api/admin/activity-feed/route';

const isAinQuery = (sql: string) => /FROM\s+ain_shape_telemetry/.test(sql) && /avg_mirror/.test(sql);

beforeEach(() => {
  mockQuery.mockReset();
  mockQuery.mockImplementation(async (sql: string) => {
    if (isAinQuery(sql)) {
      return { rows: [{ samples: 20, avg_mirror: 0.75, avg_bridge: 0.5, avg_next_step: 0.25, pass_rate: 40 }] };
    }
    return { rows: [] };
  });
});

async function callRoute() {
  const req = { json: async () => ({ hours: 48 }) } as never;
  return POST(req);
}

describe('activity feed AIN-shape averages', () => {
  it('casts each boolean column to int before AVG', async () => {
    await callRoute();
    const ainCalls = mockQuery.mock.calls.filter(([sql]) => isAinQuery(sql));
    expect(ainCalls).toHaveLength(1);
    const sql: string = ainCalls[0][0];
    for (const col of ['mirror', 'bridge', 'next_step']) {
      expect(sql).toMatch(new RegExp(`AVG\\(${col}::int\\)`));
      expect(sql).not.toMatch(new RegExp(`AVG\\(${col}\\)`));
    }
  });

  it('keeps the depth.ainShape response shape and percentage scaling', async () => {
    const res = await callRoute();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.depth.ainShape).toEqual({
      mirror: 75,
      bridge: 50,
      nextStep: 25,
      passRate: 40,
      samples: 20,
    });
    expect(body.depth.confidence).toBe('medium');
  });
});
