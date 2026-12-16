/**
 * Workspace Suggestions on the marketing-roadmap route (no new public path):
 * personal sessions only; the author is the session, never the body; status is founder-only.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { NextRequest, NextResponse } from 'next/server';

const mockCheck = jest.fn<(...a: unknown[]) => Promise<unknown>>();
jest.mock('@/lib/admin/adminAuth', () => ({
  __esModule: true,
  checkAdminAuth: (...a: unknown[]) => mockCheck(...a),
  adminUnauthorized: () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
}));

const mockQuery = jest.fn<(...a: unknown[]) => Promise<{ rows: unknown[] }>>();
jest.mock('@/lib/db/postgres', () => ({
  __esModule: true,
  query: (...a: unknown[]) => mockQuery(...a),
  transaction: async (fn: (tx: { query: typeof mockQuery }) => Promise<unknown>) => fn({ query: mockQuery }),
}));

import { GET, POST, PATCH } from '../marketing-roadmap/route';
import { ROADMAP, ROADMAP_STANDING } from '@/lib/marketing/strategicRoadmap2027';

const URL_ = 'http://localhost/api/admin/marketing-roadmap';
const ID = '123e4567-e89b-42d3-a456-426614174000';
const ME = { authed: true, via: 'member', memberId: 'member-me', role: 'admin_support' };
const FOUNDER = { authed: true, via: 'member', memberId: 'member-founder', role: 'founder' };

const post = (body: unknown) => new NextRequest(URL_, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
const row = (over: Record<string, unknown> = {}) => ({
  id: ID, name: 'Debra', username: 'debra', kind: 'function', body: 'An idea', status: 'open', created_at: '2026-12-16T10:00:00Z', ...over,
});

beforeEach(() => {
  mockCheck.mockReset();
  mockQuery.mockReset();
});

describe('suggest', () => {
  it('creates with the author from auth, not the body', async () => {
    mockCheck.mockResolvedValue(ME);
    mockQuery.mockResolvedValueOnce({ rows: [{ n: '0' }] }).mockResolvedValueOnce({ rows: [{ id: ID }] }).mockResolvedValueOnce({ rows: [row()] });
    const res = await POST(post({ action: 'suggest', kind: 'function', body: '  An idea ', memberId: 'member-victim', member_id: 'member-victim' }));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const [sql, params] = mockQuery.mock.calls[1] as [string, unknown[]];
    expect(sql).toMatch(/INSERT INTO team_suggestions/);
    expect(params).toEqual(['member-me', 'function', 'An idea']);
    const out = (await res.json()) as { suggestion: Record<string, unknown> };
    expect(out.suggestion).toMatchObject({ author: 'Debra', kind: 'function', status: 'open' });
  });

  it('400 for an invalid kind, an empty body and a too-long body', async () => {
    mockCheck.mockResolvedValue(ME);
    expect((await POST(post({ action: 'suggest', kind: 'nope', body: 'x' }))).status).toBe(400);
    expect((await POST(post({ action: 'suggest', kind: 'change', body: '   ' }))).status).toBe(400);
    expect((await POST(post({ action: 'suggest', kind: 'change', body: 'x'.repeat(2001) }))).status).toBe(400);
    expect((await POST(post({ action: 'suggest', kind: 'change', body: 42 }))).status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('refuses the shared password, and 401 when not authed', async () => {
    mockCheck.mockResolvedValue({ authed: true, via: 'password', role: 'founder' });
    expect((await POST(post({ action: 'suggest', kind: 'change', body: 'x' }))).status).toBe(403);
    expect((await GET(new NextRequest(`${URL_}?view=suggestions`))).status).toBe(403);
    mockCheck.mockResolvedValue({ authed: false });
    expect((await POST(post({ action: 'suggest', kind: 'change', body: 'x' }))).status).toBe(401);
    expect(mockQuery).not.toHaveBeenCalled();
  });
});

describe('suggest limits', () => {
  it('429 at the hourly cap, counted in SQL, with nothing inserted', async () => {
    mockCheck.mockResolvedValue(ME);
    mockQuery.mockResolvedValueOnce({ rows: [{ n: '20' }] });
    const res = await POST(post({ action: 'suggest', kind: 'change', body: 'x' }));
    expect(res.status).toBe(429);
    expect(((await res.json()) as { error: string }).error).toBe("You've shared 20 suggestions this hour. Please share more a little later.");
    expect(mockQuery).toHaveBeenCalledTimes(1);
    const [sql, params] = mockQuery.mock.calls[0] as [string, unknown[]];
    expect(sql).toMatch(/COUNT\(\*\).*team_suggestions.*1 hour/s);
    expect(params).toEqual(['member-me']);
  });

  it('allows the 20th (19 already shared)', async () => {
    mockCheck.mockResolvedValue(ME);
    mockQuery.mockResolvedValueOnce({ rows: [{ n: '19' }] }).mockResolvedValueOnce({ rows: [{ id: ID }] }).mockResolvedValueOnce({ rows: [row()] });
    expect((await POST(post({ action: 'suggest', kind: 'change', body: 'x' }))).status).toBe(200);
  });

  it('415 without a JSON content type', async () => {
    mockCheck.mockResolvedValue(ME);
    const res = await POST(new NextRequest(URL_, { method: 'POST', body: JSON.stringify({ action: 'suggest', kind: 'change', body: 'x' }), headers: { 'Content-Type': 'text/plain' } }));
    expect(res.status).toBe(415);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('400 for a body containing a NUL character', async () => {
    mockCheck.mockResolvedValue(ME);
    expect((await POST(post({ action: 'suggest', kind: 'change', body: 'a\u0000b' }))).status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('author is the trimmed name, else "A teammate" (never the username)', async () => {
    mockCheck.mockResolvedValue(ME);
    mockQuery.mockResolvedValueOnce({ rows: [row({ name: '  Heather ', username: 'hb' }), row({ id: 'b', name: null, username: 'sam' }), row({ id: 'c', name: '   ' })] });
    const body = (await (await GET(new NextRequest(`${URL_}?view=suggestions`))).json()) as { suggestions: Array<{ author: string }> };
    expect(body.suggestions.map((x) => x.author)).toEqual(['Heather', 'A teammate', 'A teammate']);
  });
});

describe('status', () => {
  it('403 for a non-founder', async () => {
    mockCheck.mockResolvedValue(ME);
    expect((await POST(post({ action: 'status', id: ID, status: 'planned' }))).status).toBe(403);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('lets the founder set it, recording the founder from auth', async () => {
    mockCheck.mockResolvedValue(FOUNDER);
    mockQuery.mockResolvedValueOnce({ rows: [{ id: ID }] }).mockResolvedValueOnce({ rows: [row({ status: 'planned' })] });
    const res = await POST(post({ action: 'status', id: ID, status: 'planned', status_set_by: 'x' }));
    expect(res.status).toBe(200);
    expect((mockQuery.mock.calls[0] as [string, unknown[]])[1]).toEqual([ID, 'planned', 'member-founder']);
    expect(((await res.json()) as { suggestion: { status: string } }).suggestion.status).toBe('planned');
  });

  it('validates the id and the status', async () => {
    mockCheck.mockResolvedValue(FOUNDER);
    expect((await POST(post({ action: 'status', id: 'not-a-uuid', status: 'noted' }))).status).toBe(400);
    expect((await POST(post({ action: 'status', id: ID, status: 'done' }))).status).toBe(400);
    expect((await POST(post({ action: 'other' }))).status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });
});

describe('reading', () => {
  it('GET ?view=suggestions lists them with isFounder and limits', async () => {
    mockCheck.mockResolvedValue(FOUNDER);
    mockQuery.mockResolvedValueOnce({ rows: [row(), row({ id: 'b', name: null, username: 'sam' })] });
    const res = await GET(new NextRequest(`${URL_}?view=suggestions`));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = (await res.json()) as { suggestions: Array<{ author: string }>; isFounder: boolean; limits: { maxChars: number } };
    expect(body.suggestions.map((s) => s.author)).toEqual(['Debra', 'A teammate']);
    expect(body.isFounder).toBe(true);
    expect(body.limits.maxChars).toBe(2000);
    expect(JSON.stringify(body)).not.toMatch(/member-/);
  });

  it('non-founder sees isFounder false', async () => {
    mockCheck.mockResolvedValue(ME);
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const body = (await (await GET(new NextRequest(`${URL_}?view=suggestions`))).json()) as { isFounder: boolean };
    expect(body.isFounder).toBe(false);
  });

  it('the plain GET is unchanged: exact keys and values, no suggestions query', async () => {
    mockCheck.mockResolvedValue(ME);
    mockQuery.mockResolvedValue({ rows: [] });
    const res = await GET(new NextRequest(URL_));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = (await res.json()) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(['canEdit', 'edits', 'editsError', 'roadmap', 'role', 'standing', 'state', 'stateError']);
    expect(body.standing).toEqual(JSON.parse(JSON.stringify(ROADMAP_STANDING)));
    expect(body.roadmap).toEqual(JSON.parse(JSON.stringify(ROADMAP)));
    expect(body.canEdit).toBe(true);
    expect(body.role).toBe('admin_support');
    expect(body.stateError).toBeNull();
    expect(body.editsError).toBeNull();
    expect(mockQuery.mock.calls.every((c) => !/team_suggestions/.test(String(c[0])))).toBe(true);
  });
});

describe('PATCH is unchanged', () => {
  const patch = (body: unknown) =>
    new NextRequest(URL_, { method: 'PATCH', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });

  it('still refuses the shared password and an unknown kind, and never touches suggestions', async () => {
    mockCheck.mockResolvedValue({ authed: true, via: 'password', role: 'founder' });
    expect((await PATCH(patch({ kind: 'task', id: 'x', expectedVersion: null }))).status).toBe(403);
    mockCheck.mockResolvedValue(ME);
    const res = await PATCH(patch({ kind: 'release', id: 'writers', expectedVersion: null }));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('kind must be task, studio or edit.');
    expect(mockQuery).not.toHaveBeenCalled();
  });
});
