/**
 * #2422 team corrections: attribution, version conflict, restore original, and history
 * that carries roles only.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

type Call = { sql: string; params: unknown[] };
let calls: Call[] = [];
let existingRow: Record<string, unknown> | undefined;

const txQuery = jest.fn(async (sql: string, params: unknown[] = []) => {
  calls.push({ sql, params });
  if (/FOR UPDATE/.test(sql)) return { rows: existingRow ? [existingRow] : [] };
  if (/^\s*(INSERT INTO ops_tasks|UPDATE ops_tasks)/.test(sql)) {
    const meta = JSON.parse(String(params[/^\s*INSERT/.test(sql) ? 2 : 3]));
    return { rows: [{ id: 'row-1', metadata: meta, version: 'v-new', changed_at: '2026-12-11T10:00:00Z' }] };
  }
  return { rows: [] };
});
const plainQuery = jest.fn(async (_sql: string, _params: unknown[] = []) => ({
  rows: [{ at: '2026-12-11T10:00:00Z', details: { role: 'operations', memberId: 'm-secret', before: null, after: { text: 'B' } } }],
}));

jest.mock('@/lib/db/postgres', () => ({
  __esModule: true,
  query: (sql: string, params: unknown[]) => plainQuery(sql, params),
  transaction: async (cb: (tx: { query: typeof txQuery }) => Promise<unknown>) => cb({ query: txQuery }),
}));

import { applyRoadmapEdit, readEditHistory } from '../roadmapEdits';

const actor = { memberId: 'm-heather', role: 'operations' as const };
const change = { key: 'task:dec-w1-x', label: 'Plan task: X', value: { text: 'Y' }, expectedVersion: null };

describe('applyRoadmapEdit', () => {
  beforeEach(() => {
    calls = [];
    existingRow = undefined;
    txQuery.mockClear();
  });

  it('locks the one item before reading it', async () => {
    await applyRoadmapEdit(change, actor);
    expect(calls[0].sql).toMatch(/pg_advisory_xact_lock/);
    expect(calls[0].params[0]).toBe('marketing-roadmap:edit:task:dec-w1-x');
  });

  it('refuses a stale version, returns the current correction and writes nothing', async () => {
    existingRow = { id: 'row-1', metadata: { edit: { text: 'Z' }, lastChangedBy: { role: 'founder' } }, version: 'v-current', changed_at: 't' };
    const r = await applyRoadmapEdit({ ...change, expectedVersion: 'v-old' }, actor);
    expect(r).toEqual({ ok: false, conflict: true, current: { version: 'v-current', changedAt: 't', changedByRole: 'founder', value: { text: 'Z' } } });
    expect(calls.some((c) => /INSERT|UPDATE ops_tasks/.test(c.sql))).toBe(false);
  });

  it('refuses a "first correction" when someone already made one', async () => {
    existingRow = { id: 'row-1', metadata: { edit: { text: 'Z' } }, version: 'v1', changed_at: 't' };
    expect((await applyRoadmapEdit(change, actor)).ok).toBe(false);
  });

  it('records who made the correction, with before and after, in the same transaction', async () => {
    const r = await applyRoadmapEdit(change, actor);
    expect(r).toEqual({ ok: true, entry: { version: 'v-new', changedAt: '2026-12-11T10:00:00Z', changedByRole: 'operations', value: { text: 'Y' } } });
    const insert = calls.find((c) => /INSERT INTO ops_tasks/.test(c.sql))!;
    expect(insert.sql).toMatch(/'marketing'/);
    const meta = JSON.parse(String(insert.params[2]));
    expect(meta).toMatchObject({ source: 'marketing-roadmap', kind: 'edit', roadmapId: 'task:dec-w1-x', lastChangedBy: { memberId: 'm-heather', role: 'operations' } });
    const log = calls.find((c) => /ops_activity_log/.test(c.sql))!;
    expect(log.params[1]).toBe('created');
    expect(JSON.parse(String(log.params[2]))).toMatchObject({ memberId: 'm-heather', role: 'operations', before: null, after: { text: 'Y' } });
  });

  it('restoring the original keeps the row and its history, with the override cleared', async () => {
    existingRow = { id: 'row-1', metadata: { edit: { text: 'Y' } }, version: 'v1', changed_at: 't' };
    const r = await applyRoadmapEdit({ ...change, value: null, expectedVersion: 'v1' }, actor);
    expect(r.ok && r.entry.value).toBeNull();
    expect(calls.some((c) => /DELETE/.test(c.sql))).toBe(false);
    const log = calls.find((c) => /ops_activity_log/.test(c.sql))!;
    expect(log.params[1]).toBe('updated');
    expect(JSON.parse(String(log.params[2]))).toMatchObject({ before: { text: 'Y' }, after: null });
  });
});

describe('readEditHistory', () => {
  it('returns roles and times only, never member ids', async () => {
    const h = await readEditHistory('task:dec-w1-x');
    expect(h).toEqual([{ at: '2026-12-11T10:00:00Z', role: 'operations', before: null, after: { text: 'B' } }]);
    expect(JSON.stringify(h)).not.toContain('m-secret');
  });
});
