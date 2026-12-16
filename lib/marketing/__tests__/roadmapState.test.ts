/**
 * MKT-CC-01 shared roadmap state: conflict refusal, attribution, and the audit row
 * written in the same transaction as the change.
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
    const meta = JSON.parse(String(params[isInsert ? 3 : 4]));
    const status = params[isInsert ? 1 : 2];
    return { rows: [{ id: 'row-1', status, metadata: meta, version: 'v-new', changed_at: '2026-11-29T20:00:00Z' }] };
  }
  return { rows: [] };
});

jest.mock('@/lib/db/postgres', () => ({
  __esModule: true,
  query: jest.fn(),
  transaction: async (cb: (tx: { query: typeof txQuery }) => Promise<unknown>) => cb({ query: txQuery }),
}));

import { applyRoadmapChange, readRoadmapState } from '../roadmapState';
import * as pg from '@/lib/db/postgres';

const actor = { memberId: 'm-heather', role: 'operations' as const };

describe('applyRoadmapChange', () => {
  beforeEach(() => {
    calls = [];
    existingRow = undefined;
    txQuery.mockClear();
  });

  it('takes a per-item lock before reading', async () => {
    await applyRoadmapChange({ kind: 'task', id: 'dec-w1-x', title: 'X', done: true, expectedVersion: null }, actor);
    expect(calls[0].sql).toMatch(/pg_advisory_xact_lock/);
    expect(calls[0].params[0]).toBe('marketing-roadmap:task:dec-w1-x');
  });

  it('refuses a stale write and returns the current value, writing nothing', async () => {
    existingRow = { id: 'row-1', status: 'todo', metadata: { kind: 'task', lastChangedBy: { role: 'founder' } }, version: 'v-current', changed_at: 't' };
    const r = await applyRoadmapChange({ kind: 'task', id: 'dec-w1-x', title: 'X', done: true, expectedVersion: 'v-old' }, actor);
    expect(r).toEqual({ ok: false, conflict: true, current: { version: 'v-current', changedAt: 't', changedByRole: 'founder', done: false } });
    expect(calls.some((c) => /INSERT|UPDATE ops_tasks/.test(c.sql))).toBe(false);
  });

  it('refuses a "first write" when someone already created the row', async () => {
    existingRow = { id: 'row-1', status: 'done', metadata: { kind: 'task' }, version: 'v1', changed_at: 't' };
    const r = await applyRoadmapChange({ kind: 'task', id: 'dec-w1-x', title: 'X', done: true, expectedVersion: null }, actor);
    expect(r.ok).toBe(false);
  });

  it('creates the row in category marketing and logs who changed it, before and after', async () => {
    const r = await applyRoadmapChange(
      { kind: 'studio', id: 'writers', title: "Studio planning status: Writer's Studio", status: 'preparing', expectedVersion: null, via: 'browser-import' },
      actor,
    );
    expect(r).toEqual({ ok: true, entry: { version: 'v-new', changedAt: '2026-11-29T20:00:00Z', changedByRole: 'operations', status: 'preparing' } });

    const insert = calls.find((c) => /INSERT INTO ops_tasks/.test(c.sql))!;
    expect(insert.sql).toMatch(/'marketing'/);
    const meta = JSON.parse(String(insert.params[3]));
    expect(meta).toMatchObject({ source: 'marketing-roadmap', kind: 'studio', roadmapId: 'writers', planningStatus: 'preparing', lastChangedBy: actor });

    const log = calls.find((c) => /INSERT INTO ops_activity_log/.test(c.sql))!;
    expect(log.params[1]).toBe('created');
    expect(JSON.parse(String(log.params[2]))).toMatchObject({
      source: 'marketing-roadmap', roadmapId: 'writers', memberId: 'm-heather', role: 'operations',
      before: null, after: { status: 'preparing' }, via: 'browser-import',
    });
  });

  it('updates an existing row when the version matches', async () => {
    existingRow = { id: 'row-1', status: 'todo', metadata: { kind: 'task' }, version: 'v1', changed_at: 't' };
    const r = await applyRoadmapChange({ kind: 'task', id: 'dec-w1-x', title: 'X', done: true, expectedVersion: 'v1' }, actor);
    expect(r.ok).toBe(true);
    expect(calls.some((c) => /^\s*UPDATE ops_tasks/.test(c.sql))).toBe(true);
    const log = calls.find((c) => /INSERT INTO ops_activity_log/.test(c.sql))!;
    expect(JSON.parse(String(log.params[2]))).toMatchObject({ before: { done: false }, after: { done: true } });
  });
});

describe('readRoadmapState', () => {
  it('reads progress rows only: corrections and Co-Lab decision links are not progress', async () => {
    const q = pg.query as unknown as jest.Mock<(sql: string, params: unknown[]) => Promise<{ rows: unknown[] }>>;
    q.mockResolvedValueOnce({ rows: [] });
    await readRoadmapState();
    const sql = String(q.mock.calls[0][0]);
    expect(sql).toMatch(/COALESCE\(metadata->>'kind', 'task'\) IN \('task', 'studio'\)/);
  });
});
