/**
 * USAGE-ACCOUNTING-01: the reconcile cron is secret-gated with no development
 * bypass, returns aggregates only, and small categories are never shown exact.
 */

const mockReconcile = jest.fn();
const mockSnapshot = jest.fn();
jest.mock('@/lib/limits/usageAccounting', () => ({
  ...jest.requireActual('@/lib/limits/usageAccounting'),
  reconcileUsageCache: (...a: unknown[]) => mockReconcile(...a),
  snapshotClosedDays: (...a: unknown[]) => mockSnapshot(...a),
}));
jest.mock('@/lib/db/postgres', () => ({ query: jest.fn() }));

import { NextRequest } from 'next/server';
import { GET } from '@/app/api/cron/usage-reconcile/route';
import { suppress, SMALL_CATEGORY } from '@/lib/limits/usageAccounting';

const req = (auth?: string) =>
  new NextRequest('http://localhost/api/cron/usage-reconcile', {
    headers: auth ? { authorization: auth } : {},
  });

const env = process.env as Record<string, string | undefined>;
const saved = { secret: env.CRON_SECRET, node: env.NODE_ENV };
afterEach(() => {
  env.CRON_SECRET = saved.secret;
  env.NODE_ENV = saved.node;
  mockReconcile.mockReset();
  mockSnapshot.mockReset();
});

describe('usage-reconcile cron', () => {
  it('refuses without CRON_SECRET configured, even in development', async () => {
    delete env.CRON_SECRET;
    env.NODE_ENV = 'development';
    const res = await GET(req('Bearer anything'));
    expect(res.status).toBe(401);
    expect(mockReconcile).not.toHaveBeenCalled();
  });

  it('refuses a wrong secret', async () => {
    env.CRON_SECRET = 'right';
    const res = await GET(req('Bearer wrong'));
    expect(res.status).toBe(401);
  });

  it('runs and returns aggregate numbers only', async () => {
    env.CRON_SECRET = 'right';
    mockReconcile.mockResolvedValue({ windowStart: '2026-11-28', memberDaysRaised: 1, anonDaysRaised: 0, turnsRecovered: 2 });
    mockSnapshot.mockResolvedValue(1);
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const res = await GET(req('Bearer right'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      ok: true,
      reconcile: { windowStart: '2026-11-28', memberDaysRaised: 1, anonDaysRaised: 0, turnsRecovered: 2 },
      aggregateDaysWritten: 1,
    });
  });
});

describe('small-category suppression', () => {
  it('is shown as <10 below the threshold and exact at or above it', () => {
    expect(SMALL_CATEGORY).toBe(10);
    expect(suppress(0, 0)).toBe('<10');
    expect(suppress(40, 9)).toBe('<10');
    expect(suppress(40, 10)).toBe(40);
  });
});
