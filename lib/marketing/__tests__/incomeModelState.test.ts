/**
 * Saved income scenarios (LCC-2): when someone who cannot see the founder's figures
 * updates a scenario, the stored figures are kept, never overwritten or erased.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

let stored: Record<string, unknown> | undefined;
const txQuery = jest.fn(async (sql: string, params: unknown[] = []) => {
  if (/FOR UPDATE/.test(sql)) {
    return { rows: stored ? [{ id: params[0], metadata: stored, version: 'v1', changed_at: 'now' }] : [] };
  }
  if (/^\s*UPDATE ops_tasks SET title/.test(sql)) {
    return { rows: [{ id: params[0], metadata: JSON.parse(String(params[3])), version: 'v2', changed_at: 'now' }] };
  }
  return { rows: [] };
});

jest.mock('@/lib/db/postgres', () => ({
  __esModule: true,
  query: jest.fn(),
  transaction: async (cb: (tx: { query: typeof txQuery }) => Promise<unknown>) => cb({ query: txQuery }),
}));

import { deleteScenario, updateScenario } from '../incomeModelState';
import { INCOME_PRESETS } from '../incomeModelPresets';
import { withoutFounderFinance } from '../incomeModel';

const ID = '3f2b8c1e-1d2a-4b5c-9e8f-0a1b2c3d4e5f';
const FULL = INCOME_PRESETS[1].inputs;
const TEAM = withoutFounderFinance(FULL);
const ops = { memberId: 'm-heather', role: 'operations' as const };
const founder = { memberId: 'm-kelly', role: 'founder' as const };

function written() {
  const call = txQuery.mock.calls.find(([sql]) => /^\s*UPDATE ops_tasks SET title/.test(sql));
  return JSON.parse(String(call![1]![3])).inputs as Record<string, unknown>;
}

beforeEach(() => {
  txQuery.mockClear();
  stored = { source: 'income-model', name: 'Plan', note: '', inputs: FULL };
});

describe('updateScenario founder figures', () => {
  it('keeps the stored figures when asked, ignoring any in the draft', async () => {
    const draft = { name: 'Plan', note: '', inputs: { ...TEAM, free: 2000, goal: 1, fixed: 1, invest: 1 } };
    const r = await updateScenario(ID, 'v1', draft, ops, { keepFounderFinance: true });
    expect(r.ok).toBe(true);
    const w = written();
    expect(w.goal).toBe(FULL.goal);
    expect(w.fixed).toBe(FULL.fixed);
    expect(w.invest).toBe(FULL.invest);
    expect(w.free).toBe(2000);
  });

  it('leaves figures absent when none were stored', async () => {
    stored = { source: 'income-model', name: 'Plan', note: '', inputs: TEAM };
    await updateScenario(ID, 'v1', { name: 'Plan', note: '', inputs: TEAM }, ops, { keepFounderFinance: true });
    const w = written();
    expect('goal' in w || 'fixed' in w || 'invest' in w).toBe(false);
  });

  it('lets the founder change or clear them', async () => {
    await updateScenario(ID, 'v1', { name: 'Plan', note: '', inputs: { ...TEAM, goal: 7 } }, founder, { keepFounderFinance: false });
    const w = written();
    expect(w.goal).toBe(7);
    expect('fixed' in w).toBe(false);
  });

  it('keeps the figures by default when the caller passes no option', async () => {
    await updateScenario(ID, 'v1', { name: 'Plan', note: '', inputs: TEAM }, ops);
    expect(written().goal).toBe(FULL.goal);
  });

  it('keeps valid figures even when another stored lever is corrupt', async () => {
    stored = { source: 'income-model', name: 'Plan', note: '', inputs: { ...FULL, cpm: 'bad' } };
    await updateScenario(ID, 'v1', { name: 'Plan', note: '', inputs: TEAM }, ops, { keepFounderFinance: true });
    expect(written().invest).toBe(FULL.invest);
  });
});

describe('deleteScenario founder figures', () => {
  const deleted = () => txQuery.mock.calls.some(([sql]) => /deleted_at = NOW\(\)/.test(sql));

  it('refuses a protected delete of a scenario holding founder figures, by default too', async () => {
    expect(await deleteScenario(ID, 'v1', ops)).toEqual({ ok: false, reason: 'founder_only' });
    expect(deleted()).toBe(false);
  });

  it('allows a protected delete when no founder figure is stored', async () => {
    stored = { source: 'income-model', name: 'Plan', note: '', inputs: TEAM };
    const r = await deleteScenario(ID, 'v1', ops, { protectFounderFinance: true });
    expect(r.ok).toBe(true);
    expect(deleted()).toBe(true);
  });

  it('lets the founder delete any scenario', async () => {
    const r = await deleteScenario(ID, 'v1', founder, { protectFounderFinance: false });
    expect(r.ok).toBe(true);
    expect(deleted()).toBe(true);
  });
});
