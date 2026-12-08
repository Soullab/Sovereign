/**
 * Income model admin surface.
 * - Founder, cto and operations only; unauthenticated callers are refused.
 * - Saving is attributable: member sessions only, never the shared password.
 * - Inputs, names and ids are validated before anything reaches the store.
 * - Stale versions are refused (409). A failed actuals read doesn't break the page.
 * - Saved scenarios stay out of the founder's own task list.
 * - LCC-2: the founder's own figures (goal, fixed, invest) reach the founder only;
 *   a non-founder can neither read nor change them.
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
import { INCOME_PRESETS } from '@/lib/marketing/incomeModelPresets';

const URL = 'http://localhost/api/admin/income-model';
const send = (method: string, body: unknown) =>
  new NextRequest(URL, { method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });

const MEMBER: Auth = { authed: true, via: 'member', role: 'operations', memberId: 'm-heather' };
const PASSWORD: Auth = { authed: true, via: 'password', role: 'founder' };
const FOUNDER: Auth = { authed: true, via: 'member', role: 'founder', memberId: 'm-kelly' };
const CTO: Auth = { authed: true, via: 'member', role: 'cto', memberId: 'm-cto' };
// Admin support joined the income model's audience with #2564; it must see no founder figures either.
const SUPPORT: Auth = { authed: true, via: 'member', role: 'admin_support', memberId: 'm-support' };
const INPUTS = INCOME_PRESETS[0].inputs;
const { goal: _g, fixed: _f, invest: _i, ...TEAM_INPUTS } = INPUTS;
const ID = '3f2b8c1e-1d2a-4b5c-9e8f-0a1b2c3d4e5f';
const scenario = (inputs: Record<string, number> = INPUTS) => ({
  id: ID, name: 'Plan', note: '', inputs, version: 'v2', changedAt: 'now', changedByRole: 'founder',
});
const FOUNDER_KEYS = ['goal', 'fixed', 'invest'];
const hasNoFounderFigures = (inputs: Record<string, unknown>) => FOUNDER_KEYS.every((k) => !(k in inputs));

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

  it('returns presets, scenarios and actuals to the founder, figures included', async () => {
    mockCheck.mockResolvedValue(FOUNDER);
    mockList.mockResolvedValue([scenario()]);
    const body = await (await GET(new NextRequest(URL))).json();
    expect(body.presets).toEqual(INCOME_PRESETS);
    expect(body.scenarios[0].inputs).toEqual(INPUTS);
    expect(body.founderFinance).toBe(true);
    expect(body.canEdit).toBe(true);
  });

  it.each([['operations', MEMBER], ['cto', CTO], ['admin_support', SUPPORT]])(
    'removes the founder figures from presets and scenarios for %s (LCC-2)',
    async (_role, who) => {
      mockCheck.mockResolvedValue(who);
      mockList.mockResolvedValue([scenario()]);
      const res = await GET(new NextRequest(URL));
      const text = await res.text();
      const body = JSON.parse(text);
      expect(body.founderFinance).toBe(false);
      for (const p of body.presets) expect(hasNoFounderFigures(p.inputs)).toBe(true);
      expect(body.scenarios[0].inputs).toEqual(TEAM_INPUTS);
      // The cost to serve a member stays visible to the team.
      expect(body.scenarios[0].inputs.cpm).toBe(INPUTS.cpm);
      for (const k of FOUNDER_KEYS) expect(text).not.toContain(`"${k}"`);
    },
  );

  it('returns presets, scenarios and actuals; edit only for member sessions', async () => {
    mockCheck.mockResolvedValue(MEMBER);
    const body = await (await GET(new NextRequest(URL))).json();
    expect(body.presets.map((p: { id: string }) => p.id)).toEqual(INCOME_PRESETS.map((p) => p.id));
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
    expect(body.presets).toHaveLength(INCOME_PRESETS.length);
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

  it('create a scenario for a signed-in operator, attributed to them, without founder figures', async () => {
    mockCheck.mockResolvedValue(MEMBER);
    mockCreate.mockResolvedValue(scenario(TEAM_INPUTS));
    const res = await POST(send('POST', { name: '  Studios-led, Heather  ', note: 'v1', inputs: INPUTS }));
    expect(res.status).toBe(201);
    expect(mockCreate).toHaveBeenCalledWith(
      { name: 'Studios-led, Heather', note: 'v1', inputs: TEAM_INPUTS },
      { memberId: 'm-heather', role: 'operations' },
    );
  });

  it('let the founder save their own figures', async () => {
    mockCheck.mockResolvedValue(FOUNDER);
    mockCreate.mockResolvedValue(scenario());
    const res = await POST(send('POST', { name: 'Mine', inputs: INPUTS }));
    expect(res.status).toBe(201);
    expect((mockCreate.mock.calls[0][0] as { inputs: unknown }).inputs).toEqual(INPUTS);
    expect((await res.json()).scenario.inputs).toEqual(INPUTS);
  });

  it('let the founder leave a figure unset: absent, not zero', async () => {
    mockCheck.mockResolvedValue(FOUNDER);
    mockCreate.mockResolvedValue(scenario(TEAM_INPUTS));
    const res = await POST(send('POST', { name: 'Later', inputs: TEAM_INPUTS }));
    expect(res.status).toBe(201);
    expect(hasNoFounderFigures((mockCreate.mock.calls[0][0] as { inputs: Record<string, unknown> }).inputs)).toBe(true);
  });

  it('accept a team save that omits founder figures, and ignore crafted ones', async () => {
    mockCheck.mockResolvedValue(MEMBER);
    mockCreate.mockResolvedValue(scenario(TEAM_INPUTS));
    expect((await POST(send('POST', { name: 'P', inputs: TEAM_INPUTS }))).status).toBe(201);
    expect((await POST(send('POST', { name: 'P', inputs: { ...TEAM_INPUTS, goal: -1, fixed: 'x' } }))).status).toBe(201);
    for (const c of mockCreate.mock.calls) {
      expect(hasNoFounderFigures((c[0] as { inputs: Record<string, unknown> }).inputs)).toBe(true);
    }
  });

  it.each([['operations', MEMBER, true], ['cto', CTO, true], ['admin_support', SUPPORT, true], ['founder', FOUNDER, false]])(
    'on update by %s, keep stored founder figures = %s',
    async (_role, who, keep) => {
      mockCheck.mockResolvedValue(who);
      mockUpdate.mockResolvedValue({ ok: true, scenario: scenario() });
      const res = await PUT(send('PUT', { id: ID, expectedVersion: 'v1', name: 'P', inputs: INPUTS }));
      expect(res.status).toBe(200);
      expect(mockUpdate.mock.calls[0][4]).toEqual({ keepFounderFinance: keep });
      const sent = (mockUpdate.mock.calls[0][2] as { inputs: Record<string, unknown> }).inputs;
      expect(hasNoFounderFigures(sent)).toBe(keep);
      const back = (await res.json()).scenario.inputs;
      expect(hasNoFounderFigures(back)).toBe(keep);
    },
  );

  it('remove founder figures from the 409 current copy for the team', async () => {
    mockCheck.mockResolvedValue(MEMBER);
    mockUpdate.mockResolvedValue({ ok: false, reason: 'conflict', current: scenario() });
    const conflict = await (await PUT(send('PUT', { id: ID, expectedVersion: 'v1', name: 'P', inputs: INPUTS }))).json();
    expect(hasNoFounderFigures(conflict.current.inputs)).toBe(true);
    // Delete is founder-only now; see the delete block below.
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
    mockUpdate.mockResolvedValue({ ok: false, reason: 'conflict', current: scenario() });
    const res = await PUT(send('PUT', { id: ID, expectedVersion: 'v1', name: 'P', inputs: INPUTS }));
    expect(res.status).toBe(409);
    expect(mockUpdate.mock.calls[0][0]).toBe(ID);
    expect(mockUpdate.mock.calls[0][1]).toBe('v1');
  });

  it('report a missing scenario as 404 on delete', async () => {
    mockCheck.mockResolvedValue(FOUNDER);
    mockDelete.mockResolvedValue({ ok: false, reason: 'not_found' });
    expect((await DELETE(send('DELETE', { id: ID, expectedVersion: 'v1' }))).status).toBe(404);
  });
});

describe('delete (founder only, ruling 2026-12-05)', () => {
  it.each([['operations', MEMBER], ['cto', CTO], ['admin_support', SUPPORT]])(
    'refuses %s with one message for every scenario, before any lookup',
    async (_role, who) => {
      mockCheck.mockResolvedValue(who);
      const res = await DELETE(send('DELETE', { id: ID, expectedVersion: 'v1' }));
      expect(res.status).toBe(403);
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect((await res.json()).error).toBe('Only the founder can delete saved scenarios.');
      expect(mockDelete).not.toHaveBeenCalled();
    },
  );

  it('lets the founder delete any scenario', async () => {
    mockCheck.mockResolvedValue(FOUNDER);
    mockDelete.mockResolvedValue({ ok: true, scenario: scenario() });
    const res = await DELETE(send('DELETE', { id: ID, expectedVersion: 'v1' }));
    expect(res.status).toBe(200);
    expect(mockDelete.mock.calls[0][3]).toEqual({ protectFounderFinance: false });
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
