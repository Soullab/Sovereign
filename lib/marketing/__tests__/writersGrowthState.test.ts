/**
 * MKT-CC-02 R1 shared growth figures: conflict refusal, attribution, and the audit row written
 * in the same transaction as the change.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

type Call = { sql: string; params: unknown[] };
let calls: Call[] = [];
let existingRow: Record<string, unknown> | undefined;

const txQuery = jest.fn(async (sql: string, params: unknown[] = []) => {
  calls.push({ sql, params });
  if (/FOR UPDATE/.test(sql)) return { rows: existingRow ? [existingRow] : [] };
  if (/^\s*(INSERT INTO ops_tasks|UPDATE ops_tasks)/.test(sql)) {
    const isInsert = /^\s*INSERT/.test(sql);
    const meta = JSON.parse(String(params[isInsert ? 2 : 3]));
    return { rows: [{ id: 'row-1', metadata: meta, version: 'v-new', changed_at: '2026-11-29T20:00:00Z' }] };
  }
  return { rows: [] };
});

const mockQuery = jest.fn<(...a: unknown[]) => Promise<{ rows: unknown[] }>>();
jest.mock('@/lib/db/postgres', () => ({
  __esModule: true,
  query: (...a: unknown[]) => mockQuery(...a),
  transaction: async (cb: (tx: { query: typeof txQuery }) => Promise<unknown>) => cb({ query: txQuery }),
}));

import { applyGrowthChange, readGrowthState } from '../writersGrowthState';

const actor = { memberId: 'm-heather', role: 'operations' as const };
const change = (over: Partial<Parameters<typeof applyGrowthChange>[0]> = {}) => ({
  id: 'paying-members', title: "Writer's growth: Paying writers (active)", target: 40, actual: 3, expectedVersion: null, ...over,
});

describe('applyGrowthChange', () => {
  beforeEach(() => {
    calls = [];
    existingRow = undefined;
    txQuery.mockClear();
  });

  it('takes a per-metric lock before reading', async () => {
    await applyGrowthChange(change(), actor);
    expect(calls[0].sql).toMatch(/pg_advisory_xact_lock/);
    expect(calls[0].params[0]).toBe('writers-growth:paying-members');
  });

  it('refuses a stale write and returns the current value, writing nothing', async () => {
    existingRow = { id: 'row-1', metadata: { metricId: 'paying-members', target: 30, actual: 2, lastChangedBy: { role: 'founder' } }, version: 'v-current', changed_at: 't' };
    const r = await applyGrowthChange(change({ expectedVersion: 'v-old' }), actor);
    expect(r).toEqual({ ok: false, conflict: true, current: { version: 'v-current', changedAt: 't', changedByRole: 'founder', target: 30, actual: 2 } });
    expect(calls.some((c) => /INSERT|UPDATE ops_tasks/.test(c.sql))).toBe(false);
  });

  it('refuses a "first write" when someone already created the row', async () => {
    existingRow = { id: 'row-1', metadata: { metricId: 'paying-members' }, version: 'v1', changed_at: 't' };
    expect((await applyGrowthChange(change(), actor)).ok).toBe(false);
  });

  it('creates the row in category marketing and logs who changed it, before and after', async () => {
    const r = await applyGrowthChange(change(), actor);
    expect(r).toEqual({ ok: true, entry: { version: 'v-new', changedAt: '2026-11-29T20:00:00Z', changedByRole: 'operations', target: 40, actual: 3 } });

    const insert = calls.find((c) => /INSERT INTO ops_tasks/.test(c.sql))!;
    expect(insert.sql).toMatch(/'marketing'/);
    expect(JSON.parse(String(insert.params[2]))).toMatchObject({
      source: 'writers-growth', metricId: 'paying-members', target: 40, actual: 3, lastChangedBy: actor,
    });

    const log = calls.find((c) => /INSERT INTO ops_activity_log/.test(c.sql))!;
    expect(log.params[1]).toBe('created');
    expect(JSON.parse(String(log.params[2]))).toMatchObject({
      source: 'writers-growth', metricId: 'paying-members', memberId: 'm-heather', role: 'operations',
      before: null, after: { target: 40, actual: 3 },
    });
  });

  it('updates an existing row when the version matches', async () => {
    existingRow = { id: 'row-1', metadata: { metricId: 'paying-members', target: 40, actual: 2 }, version: 'v1', changed_at: 't' };
    const r = await applyGrowthChange(change({ expectedVersion: 'v1', actual: 5 }), actor);
    expect(r.ok).toBe(true);
    const log = calls.find((c) => /INSERT INTO ops_activity_log/.test(c.sql))!;
    expect(log.params[1]).toBe('updated');
    expect(JSON.parse(String(log.params[2]))).toMatchObject({ before: { target: 40, actual: 2 }, after: { target: 40, actual: 5 } });
  });
});

describe('readGrowthState', () => {
  it('reads only this panel\'s rows and keys them by metric id', async () => {
    mockQuery.mockResolvedValue({
      rows: [
        { metadata: { metricId: 'paying-members', target: 40, actual: 3, lastChangedBy: { role: 'founder' } }, version: 'v1', changed_at: 't' },
        { metadata: { target: 1 }, version: 'v9', changed_at: 't' },
      ],
    });
    const s = await readGrowthState();
    expect(String(mockQuery.mock.calls[0][0])).toMatch(/category = 'marketing'/);
    expect(mockQuery.mock.calls[0][1]).toEqual(['writers-growth']);
    expect(s).toEqual({ metrics: { 'paying-members': { version: 'v1', changedAt: 't', changedByRole: 'founder', target: 40, actual: 3 } } });
  });
});
