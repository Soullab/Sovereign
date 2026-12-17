/**
 * MKT-D5 (founder ruling 2026-11-30): free members have no daily ration.
 * A dignity pause at 100 turns/day remains; its message carries no upgrade pitch.
 */

const query = jest.fn();
jest.mock('@/lib/db/postgres', () => ({ query: (...a: unknown[]) => query(...a) }));

import { LimitsEnforcer } from '@/lib/limits/LimitsEnforcer';

const MEMBER = '3f2b8c1e-1d2a-4b5c-9e8f-0a1b2c3d4e5f';

function withDailyTurns(n: number) {
  query.mockImplementation(async (sql: string) => {
    if (/system_settings/.test(sql)) return { rows: [], rowCount: 0 };
    if (/usage_daily/.test(sql)) return { rows: [{ text_turns: n }], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  });
}

const check = () => LimitsEnforcer.checkUsage({ memberId: MEMBER, tier: 'free', resource: 'text' });

beforeEach(() => query.mockReset());

describe('free tier text: dignity pause, not a ration', () => {
  it.each([0, 10, 11, 57, 99])('allows %i turns already today', async (n) => {
    withDailyTurns(n);
    expect(await check()).toEqual({ action: 'allow' });
  });

  it('pauses at 100 turns, with no upgrade pitch', async () => {
    withDailyTurns(100);
    const d = await check();
    expect(d.action).toBe('block');
    const msg = (d as { message: string }).message;
    expect(msg).toBe('Taking a pause to stay grounded. Your conversations continue tomorrow.');
    expect(msg).not.toMatch(/expand|upgrade|unlock|more room|member\+/i);
  });
});
