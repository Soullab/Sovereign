/**
 * MKT-CC-02 R1: Writer's Studio growth panel API.
 * - Same audience as the roadmap (founder, cto, operations); unauthenticated callers refused.
 * - Writes are attributable (member sessions only), validated against stable metric ids and
 *   value ranges, and conflict-safe.
 * - The panel carries no figures in source and no financial fields beyond the planning price.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { NextRequest, NextResponse } from 'next/server';

type Auth = { authed: boolean; via?: 'member' | 'password' | null; role?: string; memberId?: string };
const mockCheck = jest.fn<(...a: unknown[]) => Promise<Auth>>();
jest.mock('@/lib/admin/adminAuth', () => ({
  __esModule: true,
  checkAdminAuth: (...a: unknown[]) => mockCheck(...a),
  adminUnauthorized: () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
}));

const mockRead = jest.fn<() => Promise<unknown>>();
const mockApply = jest.fn<(...a: unknown[]) => Promise<unknown>>();
jest.mock('@/lib/marketing/writersGrowthState', () => ({
  __esModule: true,
  readGrowthState: () => mockRead(),
  applyGrowthChange: (...a: unknown[]) => mockApply(...a),
}));

import { GET, PATCH } from '../marketing-roadmap/growth/route';
import { GROWTH_METRICS, GROWTH_STANDING } from '@/lib/marketing/writersGrowth';

const URL = 'http://localhost/api/admin/marketing-roadmap/growth';
const req = () => new NextRequest(URL);
const patch = (body: unknown) =>
  new NextRequest(URL, { method: 'PATCH', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });

const MEMBER: Auth = { authed: true, via: 'member', role: 'operations', memberId: 'm-heather' };
const PASSWORD: Auth = { authed: true, via: 'password', role: 'founder' };

describe('GET /api/admin/marketing-roadmap/growth', () => {
  beforeEach(() => {
    mockCheck.mockReset();
    mockRead.mockReset();
    mockRead.mockResolvedValue({ metrics: {} });
  });

  it('returns 401 when admin auth fails', async () => {
    mockCheck.mockResolvedValue({ authed: false });
    expect((await GET(req())).status).toBe(401);
  });

  it('asks for founder, cto or operations only', async () => {
    mockCheck.mockResolvedValue({ authed: false });
    await GET(req());
    const roles = mockCheck.mock.calls[0][1] as string[];
    expect([...roles].sort()).toEqual(['admin_support', 'cto', 'founder', 'operations']);
  });

  it('serves definitions, standing and shared state, never cached', async () => {
    mockCheck.mockResolvedValue(MEMBER);
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = (await res.json()) as { standing: typeof GROWTH_STANDING; metrics: unknown[]; state: unknown; canEdit: boolean };
    expect(body.standing.status).toBe('planning');
    expect(body.metrics).toHaveLength(GROWTH_METRICS.length);
    expect(body.state).toEqual({ metrics: {} });
    expect(body.canEdit).toBe(true);
  });

  it('refuses the shared password even for reading, like the roadmap it sits on (LCC-1)', async () => {
    mockCheck.mockResolvedValue(PASSWORD);
    const res = await GET(req());
    expect(res.status).toBe(403);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(mockRead).not.toHaveBeenCalled();
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.state).toBeUndefined();
    expect(body.metrics).toBeUndefined();
  });

  it('says so when state cannot be read, instead of showing an empty board', async () => {
    mockCheck.mockResolvedValue(MEMBER);
    mockRead.mockRejectedValue(new Error('db down'));
    const body = (await (await GET(req())).json()) as { state: unknown; stateError: string | null };
    expect(body.state).toBeNull();
    expect(body.stateError).toBeTruthy();
  });
});

describe('PATCH /api/admin/marketing-roadmap/growth', () => {
  beforeEach(() => {
    mockCheck.mockReset();
    mockApply.mockReset();
  });

  it('refuses the shared password, which identifies no one', async () => {
    mockCheck.mockResolvedValue(PASSWORD);
    const res = await PATCH(patch({ id: 'paying-members', target: 40, actual: 0, expectedVersion: null }));
    expect(res.status).toBe(403);
    expect(mockApply).not.toHaveBeenCalled();
  });

  it.each([
    [{ id: 'not-a-metric', target: 1, actual: 1, expectedVersion: null }],
    [{ id: 'paying-members', target: -1, actual: 0, expectedVersion: null }],
    [{ id: 'paying-members', target: 'many', actual: 0, expectedVersion: null }],
    [{ id: 'paying-members', target: 40, expectedVersion: null }],
    [{ id: 'paying-members', target: 1e9, actual: 0, expectedVersion: null }],
    [{ id: 'monthly-churn', target: 101, actual: 3, expectedVersion: null }],
    [{ id: 'paying-members', target: 40, actual: 0 }],
    [{ id: 'paying-members', target: true, actual: 0, expectedVersion: null }],
  ])('rejects malformed change %#', async (body) => {
    mockCheck.mockResolvedValue(MEMBER);
    const res = await PATCH(patch(body));
    expect(res.status).toBe(400);
    expect(mockApply).not.toHaveBeenCalled();
  });

  it('saves figures attributed to the signed-in member, and accepts null to clear', async () => {
    mockCheck.mockResolvedValue(MEMBER);
    const entry = { version: 'v2', changedAt: '2026-11-29T20:00:00Z', changedByRole: 'operations', target: 40, actual: null };
    mockApply.mockResolvedValue({ ok: true, entry });
    const res = await PATCH(patch({ id: 'paying-members', target: 40, actual: null, expectedVersion: 'v1' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ entry });
    const [change, actor] = mockApply.mock.calls[0] as [Record<string, unknown>, Record<string, unknown>];
    expect(change).toMatchObject({ id: 'paying-members', target: 40, actual: null, expectedVersion: 'v1' });
    expect(String(change.title)).toContain('Paying writers');
    expect(actor).toEqual({ memberId: 'm-heather', role: 'operations' });
  });

  it('returns 409 with the current value when the change is stale', async () => {
    mockCheck.mockResolvedValue(MEMBER);
    const current = { version: 'v3', changedAt: 'x', changedByRole: 'founder', target: 30, actual: 4 };
    mockApply.mockResolvedValue({ ok: false, conflict: true, current });
    const res = await PATCH(patch({ id: 'paying-members', target: 40, actual: 4, expectedVersion: 'v1' }));
    expect(res.status).toBe(409);
    expect(((await res.json()) as { current: unknown }).current).toEqual(current);
  });
});

describe('growth definitions', () => {
  it('gives every metric a unique stable id', () => {
    const ids = GROWTH_METRICS.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('carries no figures and no cost, pay, debt or cash measures (public repository; operations can see it)', () => {
    for (const m of GROWTH_METRICS) {
      expect(Object.keys(m).sort()).toEqual(expect.arrayContaining(['group', 'id', 'label', 'unit']));
      expect(Object.values(m).every((v) => typeof v === 'string')).toBe(true);
      expect(`${m.id} ${m.label}`).not.toMatch(/cost|salary|compensation|pay\b|debt|loan|cash|runway|burn/i);
    }
  });

  it('marks the price as a planning figure, not ratified', () => {
    expect(GROWTH_METRICS.find((m) => m.id === 'planning-price')?.note).toMatch(/not ratified/i);
    expect(GROWTH_STANDING.notice).toMatch(/not ratified/);
  });
});
