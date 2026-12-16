/**
 * Marketing roadmap admin surface.
 * - The route refuses unauthenticated callers and restricts to founder/cto/operations.
 * - The roadmap keeps its proposal standing and its planning-only defaults.
 * - MKT-CC-01: shared progress is attributable (member sessions only), validated against
 *   stable ids, and conflict-safe.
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
jest.mock('@/lib/marketing/roadmapState', () => ({
  __esModule: true,
  readRoadmapState: () => mockRead(),
  applyRoadmapChange: (...a: unknown[]) => mockApply(...a),
}));

const mockColab = jest.fn<(...a: unknown[]) => Promise<unknown>>();
const mockLinks = jest.fn<() => Promise<unknown>>();
const mockLink = jest.fn<(...a: unknown[]) => Promise<unknown>>();
jest.mock('@/lib/marketing/dreamTeamColab', () => ({
  __esModule: true,
  readDreamTeamColab: (...a: unknown[]) => mockColab(...a),
  readDecisionLinks: () => mockLinks(),
  applyDecisionLink: (...a: unknown[]) => mockLink(...a),
  visibleLinks: (links: unknown) => links,
}));

import { GET, PATCH } from '../marketing-roadmap/route';
import {
  ROADMAP,
  ROADMAP_STANDING,
  roadmapTaskIds,
  legacyTaskKeyToId,
  legacyStudioNameToId,
} from '@/lib/marketing/strategicRoadmap2027';

const URL = 'http://localhost/api/admin/marketing-roadmap';
const req = () => new NextRequest(URL);
const patch = (body: unknown) =>
  new NextRequest(URL, { method: 'PATCH', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });

const MEMBER: Auth = { authed: true, via: 'member', role: 'operations', memberId: 'm-heather' };
const PASSWORD: Auth = { authed: true, via: 'password', role: 'founder' };
const FIRST_TASK = roadmapTaskIds()[0];

describe('GET /api/admin/marketing-roadmap', () => {
  beforeEach(() => {
    mockCheck.mockReset();
    mockRead.mockReset();
    mockRead.mockResolvedValue({ tasks: {}, studios: {} });
  });

  it('returns 401 when admin auth fails', async () => {
    mockCheck.mockResolvedValue({ authed: false });
    const res = await GET(req());
    expect(res.status).toBe(401);
  });

  it('asks for founder, cto or operations only', async () => {
    mockCheck.mockResolvedValue({ authed: false });
    await GET(req());
    const roles = mockCheck.mock.calls[0][1] as string[];
    expect([...roles].sort()).toEqual(['admin_support', 'cto', 'founder', 'operations']);
    expect(roles).not.toContain('tester');
    expect(roles).not.toContain('practitioner_admin');
  });

  it('serves the roadmap, its standing and shared state when authorized', async () => {
    mockCheck.mockResolvedValue(MEMBER);
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = (await res.json()) as { standing: typeof ROADMAP_STANDING; roadmap: typeof ROADMAP; state: unknown; canEdit: boolean };
    expect(body.standing.ratified).toBe(false);
    expect(body.roadmap.studios).toHaveLength(9);
    expect(body.state).toEqual({ tasks: {}, studios: {} });
    expect(body.canEdit).toBe(true);
  });

  it('refuses the shared password even for reading (the route is reachable from outside, MKT-CC-02)', async () => {
    mockCheck.mockResolvedValue(PASSWORD);
    const res = await GET(req());
    expect(res.status).toBe(403);
    expect(mockRead).not.toHaveBeenCalled();
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.roadmap).toBeUndefined();
    expect(body.state).toBeUndefined();
  });

  it('says so when shared state cannot be read, instead of showing an empty board', async () => {
    mockCheck.mockResolvedValue(MEMBER);
    mockRead.mockRejectedValue(new Error('db down'));
    const res = await GET(req());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { state: unknown; stateError: string | null };
    expect(body.state).toBeNull();
    expect(body.stateError).toBeTruthy();
  });
});

describe('PATCH /api/admin/marketing-roadmap', () => {
  beforeEach(() => {
    mockCheck.mockReset();
    mockApply.mockReset();
  });

  it('returns 401 when admin auth fails', async () => {
    mockCheck.mockResolvedValue({ authed: false });
    const res = await PATCH(patch({ kind: 'task', id: FIRST_TASK, done: true, expectedVersion: null }));
    expect(res.status).toBe(401);
    expect(mockApply).not.toHaveBeenCalled();
  });

  it('refuses the shared password, which identifies no one', async () => {
    mockCheck.mockResolvedValue(PASSWORD);
    const res = await PATCH(patch({ kind: 'task', id: FIRST_TASK, done: true, expectedVersion: null }));
    expect(res.status).toBe(403);
    expect(mockApply).not.toHaveBeenCalled();
  });

  it.each([
    [{ kind: 'task', id: 'not-a-task', done: true, expectedVersion: null }],
    [{ kind: 'task', id: FIRST_TASK, done: 'yes', expectedVersion: null }],
    [{ kind: 'studio', id: 'writers', status: 'released', expectedVersion: null }],
    [{ kind: 'studio', id: 'not-a-studio', status: 'preparing', expectedVersion: null }],
    [{ kind: 'release', id: 'writers', expectedVersion: null }],
    [{ kind: 'task', id: FIRST_TASK, done: true }],
    [{ kind: 'task', id: FIRST_TASK, done: true, expectedVersion: null, via: 'script' }],
  ])('rejects malformed change %#', async (body) => {
    mockCheck.mockResolvedValue(MEMBER);
    const res = await PATCH(patch(body));
    expect(res.status).toBe(400);
    expect(mockApply).not.toHaveBeenCalled();
  });

  it('saves a task change attributed to the signed-in member', async () => {
    mockCheck.mockResolvedValue(MEMBER);
    const entry = { version: 'v2', changedAt: '2026-11-29T20:00:00Z', changedByRole: 'operations', done: true };
    mockApply.mockResolvedValue({ ok: true, entry });
    const res = await PATCH(patch({ kind: 'task', id: FIRST_TASK, done: true, expectedVersion: 'v1' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ entry });
    const [change, actor] = mockApply.mock.calls[0] as [Record<string, unknown>, Record<string, unknown>];
    expect(change).toMatchObject({ kind: 'task', id: FIRST_TASK, done: true, expectedVersion: 'v1' });
    expect(change.title).toBe(ROADMAP.plan[0].weeks[0].tasks[0].text);
    expect(actor).toEqual({ memberId: 'm-heather', role: 'operations' });
  });

  it('saves a Studio planning status and records a browser import as such', async () => {
    mockCheck.mockResolvedValue(MEMBER);
    mockApply.mockResolvedValue({ ok: true, entry: { version: 'v1', changedAt: 'x', changedByRole: 'operations', status: 'preparing' } });
    const res = await PATCH(patch({ kind: 'studio', id: 'writers', status: 'preparing', expectedVersion: null, via: 'browser-import' }));
    expect(res.status).toBe(200);
    expect(mockApply.mock.calls[0][0]).toMatchObject({ kind: 'studio', id: 'writers', status: 'preparing', via: 'browser-import' });
  });

  it('returns 409 with the current value when the change is stale', async () => {
    mockCheck.mockResolvedValue(MEMBER);
    const current = { version: 'v3', changedAt: 'x', changedByRole: 'founder', done: false };
    mockApply.mockResolvedValue({ ok: false, conflict: true, current });
    const res = await PATCH(patch({ kind: 'task', id: FIRST_TASK, done: true, expectedVersion: 'v1' }));
    expect(res.status).toBe(409);
    expect(((await res.json()) as { current: unknown }).current).toEqual(current);
  });
});

describe('roadmap content standing', () => {
  it('is a proposal, not ratified', () => {
    expect(ROADMAP_STANDING.status).toBe('proposal');
    expect(ROADMAP_STANDING.ratified).toBe(false);
  });

  it('has 48 tasks across three months, with January and February marked as drafts', () => {
    const total = ROADMAP.plan.reduce((n, m) => n + m.weeks.reduce((k, w) => k + w.tasks.length, 0), 0);
    expect(total).toBe(48);
    expect(ROADMAP.plan.find((m) => m.id === 'dec')?.draft).toBe(false);
    expect(ROADMAP.plan.filter((m) => m.id !== 'dec').every((m) => m.draft)).toBe(true);
  });
});

describe('stable identifiers (MKT-CC-01)', () => {
  it('gives every task a unique id prefixed by its month', () => {
    const ids = roadmapTaskIds();
    expect(ids).toHaveLength(48);
    expect(new Set(ids).size).toBe(48);
    for (const m of ROADMAP.plan) for (const w of m.weeks) for (const t of w.tasks) expect(t.id.startsWith(`${m.id}-`)).toBe(true);
  });

  it('gives every Studio a unique id, linking to an owner issue or to none', () => {
    const ids = ROADMAP.studios.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ROADMAP.studios.find((s) => s.id === 'writers')?.ownerIssue).toBe(1938);
    // #2422: no owner lane exists for these yet.
    for (const id of ['relationships', 'practices', 'community']) {
      expect(ROADMAP.studios.find((s) => s.id === id)?.ownerIssue).toBeNull();
    }
  });

  it('maps the old browser-only keys onto stable ids', () => {
    expect(legacyTaskKeyToId('dec-0-2')).toBe(ROADMAP.plan[0].weeks[0].tasks[2].id);
    expect(legacyTaskKeyToId('feb-3-3')).toBe(ROADMAP.plan[2].weeks[3].tasks[3].id);
    expect(legacyTaskKeyToId('dec-9-0')).toBeUndefined();
    expect(legacyTaskKeyToId('nonsense')).toBeUndefined();
    expect(legacyStudioNameToId("Writer's Studio")).toBe('writers');
    expect(legacyStudioNameToId('Unknown')).toBeUndefined();
  });
});

describe('story candidates carry their claim layer', () => {
  it('marks every story with a layer and a gate, and none as Live without a witness', () => {
    expect(ROADMAP.stories.length).toBeGreaterThan(0);
    for (const st of ROADMAP.stories) {
      expect(['Live', 'Designed', 'Vision']).toContain(st.layer);
      expect(st.gate.length).toBeGreaterThan(0);
      // Claim discipline: a story may be Live only with a recorded witness.
      if (st.layer === 'Live') expect(st.witness).toBeTruthy();
    }
    const web = ROADMAP.stories.find((st) => st.name === 'Reflections · the Web');
    expect(web?.layer).toBe('Designed');
  });
});

describe('Dream Team ⇄ Co-Lab through the workspace route', () => {
  const DEC = '11111111-1111-4111-8111-111111111111';
  beforeEach(() => {
    mockCheck.mockReset();
    mockColab.mockReset();
    mockLinks.mockReset();
    mockLink.mockReset();
    mockLinks.mockResolvedValue({});
  });

  it('serves the channel state for the signed-in member, on the existing path', async () => {
    mockCheck.mockResolvedValue(MEMBER);
    mockColab.mockResolvedValue({ state: 'not_member' });
    const res = await GET(new NextRequest(`${URL}?colab=1`));
    expect(res.status).toBe(200);
    expect(mockColab).toHaveBeenCalledWith('m-heather');
    expect(await res.json()).toEqual({ colab: { state: 'not_member' }, links: {} });
  });

  it('refuses the shared password for the Co-Lab view too', async () => {
    mockCheck.mockResolvedValue(PASSWORD);
    const res = await GET(new NextRequest(`${URL}?colab=1`));
    expect(res.status).toBe(403);
    expect(mockColab).not.toHaveBeenCalled();
  });

  it('refuses a decision id that is not an id', async () => {
    mockCheck.mockResolvedValue(MEMBER);
    const res = await PATCH(patch({ kind: 'decision-link', id: FIRST_TASK, decisionId: 'x; drop', expectedVersion: null }));
    expect(res.status).toBe(400);
    expect(mockLink).not.toHaveBeenCalled();
  });

  it('refuses a task that is not in the plan', async () => {
    mockCheck.mockResolvedValue(MEMBER);
    const res = await PATCH(patch({ kind: 'decision-link', id: 'no-such-task', decisionId: DEC, expectedVersion: null }));
    expect(res.status).toBe(400);
    expect(mockLink).not.toHaveBeenCalled();
  });

  it('links a plan task to a decision, attributed to the signed-in member', async () => {
    mockCheck.mockResolvedValue(MEMBER);
    mockLink.mockResolvedValue({ ok: true, entry: { version: 'v1', changedAt: 't', changedByRole: 'operations', decisionId: DEC } });
    const res = await PATCH(patch({ kind: 'decision-link', id: FIRST_TASK, decisionId: DEC, expectedVersion: null }));
    expect(res.status).toBe(200);
    expect(mockLink.mock.calls[0][0]).toMatchObject({ taskId: FIRST_TASK, decisionId: DEC, expectedVersion: null });
    expect(mockLink.mock.calls[0][1]).toEqual({ memberId: 'm-heather', role: 'operations' });
  });

  it('passes on a refusal from Co-Lab access as 403', async () => {
    mockCheck.mockResolvedValue(MEMBER);
    mockLink.mockResolvedValue({ ok: false, refused: 'Linking needs a place in the Dream Team channel in Co-Lab.' });
    const res = await PATCH(patch({ kind: 'decision-link', id: FIRST_TASK, decisionId: null, expectedVersion: 'v1' }));
    expect(res.status).toBe(403);
  });
});
