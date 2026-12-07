/**
 * Income model admin surface.
 * - Founder, cto and operations only; unauthenticated callers are refused.
 * - Saving is attributable: member sessions only, never the shared password.
 * - Inputs, names and ids are validated before anything reaches the store.
 * - Stale versions are refused (409). A failed actuals read doesn't break the page.
 * - Saved scenarios stay out of the founder's own task list.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { readFileSync } from 'fs';
import { join } from 'path';
import { NextRequest, NextResponse } from 'next/server';

type Auth = { authed: boolean; via?: 'member' | 'password' | null; role?: string; memberId?: string };
const mockCheck = jest.fn<(...a: unknown[]) => Promise<Auth>>();
jest.mock('@/lib/admin/adminAuth', () => ({
  __esModule: true,
  checkAdminAuth: (...a: unknown[]) => mockCheck(...a),
  adminUnauthorized: () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
}));

const mockList = jest.fn<() => Promise<unknown>>();
const mockCreate = jest.fn<(...a: unknown[]) => Promise<unknown>>();
const mockUpdate = jest.fn<(...a: unknown[]) => Promise<unknown>>();
const mockDelete = jest.fn<(...a: unknown[]) => Promise<unknown>>();
jest.mock('@/lib/marketing/incomeModelState', () => ({
  __esModule: true,
  SCENARIO_NAME_MAX: 80,
  SCENARIO_NOTE_MAX: 1000,
  listScenarios: () => mockList(),
  createScenario: (...a: unknown[]) => mockCreate(...a),
  updateScenario: (...a: unknown[]) => mockUpdate(...a),
  deleteScenario: (...a: unknown[]) => mockDelete(...a),
}));

const mockActuals = jest.fn<() => Promise<unknown>>();
jest.mock('@/lib/marketing/incomeActuals', () => ({
  __esModule: true,
  readIncomeActuals: () => mockActuals(),
}));

import { GET, POST, PUT, DELETE } from '../income-model/route';
import { INCOME_PRESETS } from '@/lib/marketing/incomeModel';

const URL = 'http://localhost/api/admin/income-model';
const send = (method: string, body: unknown) =>
  new NextRequest(URL, { method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });

const MEMBER: Auth = { authed: true, via: 'member', role: 'operations', memberId: 'm-heather' };
const PASSWORD: Auth = { authed: true, via: 'password', role: 'founder' };
const INPUTS = INCOME_PRESETS[0].inputs;
const ID = '3f2b8c1e-1d2a-4b5c-9e8f-0a1b2c3d4e5f';

beforeEach(() => {
  mockCheck.mockReset();
  mockList.mockReset().mockResolvedValue([]);
  mockActuals.mockReset().mockResolvedValue({ asOf: 'now', windowDays: 30, items: [] });
  mockCreate.mockReset();
  mockUpdate.mockReset();
  mockDelete.mockReset();
});

describe('GET /api/admin/income-model', () => {
  it('returns 401 when admin auth fails', async () => {
    mockCheck.mockResolvedValue({ authed: false });
    expect((await GET(new NextRequest(URL))).status).toBe(401);
  });

  it('asks for founder, cto or operations only', async () => {
    mockCheck.mockResolvedValue({ authed: false });
    await GET(new NextRequest(URL));
    expect(mockCheck.mock.calls[0][1]).toEqual(['founder', 'cto', 'operations', 'admin_support']);
  });

  it('returns presets, scenarios and actuals; edit only for member sessions', async () => {
    mockCheck.mockResolvedValue(MEMBER);
    const body = await (await GET(new NextRequest(URL))).json();
    expect(body.presets).toEqual(INCOME_PRESETS);
    expect(body.scenarios).toEqual([]);
    expect(body.actuals.windowDays).toBe(30);
    expect(body.canEdit).toBe(true);
  });

  it('refuses the shared password even for reading, like the roadmap (LCC-1)', async () => {
    mockCheck.mockResolvedValue(PASSWORD);
    const res = await GET(new NextRequest(URL));
    expect(res.status).toBe(403);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(mockList).not.toHaveBeenCalled();
    expect(mockActuals).not.toHaveBeenCalled();
    const body = await res.json();
    expect(body.scenarios).toBeUndefined();
    expect(body.actuals).toBeUndefined();
    expect(body.presets).toBeUndefined();
  });

  it('still serves the model when actuals or scenarios fail', async () => {
    mockCheck.mockResolvedValue(MEMBER);
    mockActuals.mockRejectedValue(new Error('db down'));
    mockList.mockRejectedValue(new Error('db down'));
    const res = await GET(new NextRequest(URL));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.presets).toEqual(INCOME_PRESETS);
    expect(body.actualsError).toMatch(/could not be loaded/);
    expect(body.scenariosError).toMatch(/could not be loaded/);
  });
});

describe('writes', () => {
  it('refuse the shared password', async () => {
    mockCheck.mockResolvedValue(PASSWORD);
    const res = await POST(send('POST', { name: 'Plan', inputs: INPUTS }));
    expect(res.status).toBe(403);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('create a scenario for a signed-in operator, attributed to them', async () => {
    mockCheck.mockResolvedValue(MEMBER);
    mockCreate.mockResolvedValue({ id: ID });
    const res = await POST(send('POST', { name: '  Studios-led, Heather  ', note: 'v1', inputs: INPUTS }));
    expect(res.status).toBe(201);
    expect(mockCreate).toHaveBeenCalledWith(
      { name: 'Studios-led, Heather', note: 'v1', inputs: INPUTS },
      { memberId: 'm-heather', role: 'operations' },
    );
  });

  it.each([
    ['no name', { name: ' ', inputs: INPUTS }],
    ['long name', { name: 'x'.repeat(81), inputs: INPUTS }],
    ['negative input', { name: 'P', inputs: { ...INPUTS, free: -5 } }],
    ['missing input', { name: 'P', inputs: { goal: 1 } }],
    ['non-text note', { name: 'P', note: 5, inputs: INPUTS }],
  ])('refuse %s', async (_label, body) => {
    mockCheck.mockResolvedValue(MEMBER);
    expect((await POST(send('POST', body))).status).toBe(400);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('refuse an id that is not a scenario id', async () => {
    mockCheck.mockResolvedValue(MEMBER);
    const res = await PUT(send('PUT', { id: "1; DROP TABLE x", expectedVersion: 'v', name: 'P', inputs: INPUTS }));
    expect(res.status).toBe(400);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('pass the expected version through and report a conflict as 409', async () => {
    mockCheck.mockResolvedValue(MEMBER);
    mockUpdate.mockResolvedValue({ ok: false, reason: 'conflict', current: { id: ID, version: 'v2' } });
    const res = await PUT(send('PUT', { id: ID, expectedVersion: 'v1', name: 'P', inputs: INPUTS }));
    expect(res.status).toBe(409);
    expect(mockUpdate.mock.calls[0][0]).toBe(ID);
    expect(mockUpdate.mock.calls[0][1]).toBe('v1');
  });

  it('report a missing scenario as 404 on delete', async () => {
    mockCheck.mockResolvedValue(MEMBER);
    mockDelete.mockResolvedValue({ ok: false, reason: 'not_found' });
    expect((await DELETE(send('DELETE', { id: ID, expectedVersion: 'v1' }))).status).toBe(404);
  });
});

describe('founder task list', () => {
  it('excludes saved income scenarios and roadmap rows', () => {
    // The exclusion now comes from one shared list (lib/marketing/planningSources, #2422 Q3).
    const src = readFileSync(join(process.cwd(), 'lib/founder/queries.ts'), 'utf8');
    expect(src).toContain('notMarketingPlanning()');
    const list = readFileSync(join(process.cwd(), 'lib/marketing/planningSources.ts'), 'utf8');
    expect(list).toContain("'marketing-roadmap'");
    expect(list).toContain("'income-model'");
  });
});
