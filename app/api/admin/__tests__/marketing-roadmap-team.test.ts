/**
 * Team roles on the marketing roadmap (#2422): the team crafts its own roles.
 * - Same audience as the marketing workspace; personal sessions only (reachable from outside).
 * - A person writes only their own row: the key is the authenticated member id, never the body.
 * - Answers are validated strictly; nothing else rides along into storage.
 * - The activity log records which answers changed, not their text.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { NextRequest, NextResponse } from 'next/server';

const mockCheck = jest.fn<(...a: unknown[]) => Promise<unknown>>();
jest.mock('@/lib/admin/adminAuth', () => ({
  __esModule: true,
  checkAdminAuth: (...a: unknown[]) => mockCheck(...a),
  adminUnauthorized: () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
}));

const txQuery = jest.fn<(...a: unknown[]) => Promise<{ rows: unknown[] }>>();
const mockQuery = jest.fn<(...a: unknown[]) => Promise<{ rows: unknown[] }>>();
jest.mock('@/lib/db/postgres', () => ({
  __esModule: true,
  query: (...a: unknown[]) => mockQuery(...a),
  transaction: async (fn: (tx: { query: typeof txQuery }) => Promise<unknown>) => fn({ query: txQuery }),
}));

import { GET, PUT } from '../marketing-roadmap/team/route';
import * as routeModule from '../marketing-roadmap/team/route';
import { MARKETING_WORKSPACE_ROLES } from '@/lib/admin/marketingWorkspaceRoles';
import { parseAnswers, TEAM_ROLE_MAX_CHARS } from '@/lib/marketing/teamRoles';

const ANSWERS = { calling: 'Stories', role: 'Storyteller', firstWork: 'The invitation', needs: 'Time with Kelly' };
const ME = { authed: true, via: 'member', memberId: 'member-me', role: 'admin_support' };

const getReq = () => new NextRequest('http://localhost/api/admin/marketing-roadmap/team');
const putReq = (body: unknown) =>
  new NextRequest('http://localhost/api/admin/marketing-roadmap/team', { method: 'PUT', body: JSON.stringify(body) });

function row(memberId: string, answers: Record<string, string>, name: string | null, version = 'v1') {
  return { metadata: { memberId, answers, lastChangedBy: { role: 'admin_support' } }, version, changed_at: '2026-12-05T12:00:00Z', name };
}

beforeEach(() => {
  mockCheck.mockReset();
  mockQuery.mockReset();
  txQuery.mockReset();
});

describe('who may use it', () => {
  it('asks for exactly the marketing workspace audience', async () => {
    mockCheck.mockResolvedValue({ authed: false });
    await GET(getReq());
    expect(mockCheck.mock.calls[0][1]).toBe(MARKETING_WORKSPACE_ROLES);
  });

  it('401 when admin auth fails, for reading and writing', async () => {
    mockCheck.mockResolvedValue({ authed: false });
    expect((await GET(getReq())).status).toBe(401);
    expect((await PUT(putReq({ answers: ANSWERS, expectedVersion: null }))).status).toBe(401);
    expect(mockQuery).not.toHaveBeenCalled();
    expect(txQuery).not.toHaveBeenCalled();
  });

  it('refuses the shared admin password, for reading and writing', async () => {
    mockCheck.mockResolvedValue({ authed: true, via: 'password', role: 'founder' });
    expect((await GET(getReq())).status).toBe(403);
    expect((await PUT(putReq({ answers: ANSWERS, expectedVersion: null }))).status).toBe(403);
    expect(mockQuery).not.toHaveBeenCalled();
    expect(txQuery).not.toHaveBeenCalled();
  });

  it('has no DELETE, PATCH or POST', () => {
    for (const verb of ['DELETE', 'PATCH', 'POST']) {
      expect((routeModule as Record<string, unknown>)[verb]).toBeUndefined();
    }
  });
});

describe('reading', () => {
  it('shows everyone, marks only my own, and gives a version only for mine', async () => {
    mockCheck.mockResolvedValue(ME);
    mockQuery.mockResolvedValue({
      rows: [row('member-other', { ...ANSWERS, role: 'Planner' }, 'Debra', 'v-other'), row('member-me', ANSWERS, null, 'v-me')],
    });
    const res = await GET(getReq());
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = (await res.json()) as { entries: Array<Record<string, unknown>> };
    expect(body.entries).toHaveLength(2);
    const [other, mine] = body.entries;
    expect(other).toMatchObject({ mine: false, name: 'Debra' });
    expect(other.version).toBeUndefined();
    expect(mine).toMatchObject({ mine: true, name: null, version: 'v-me' });
    // No member ids reach the browser.
    expect(JSON.stringify(body)).not.toMatch(/member-other|member-me/);
  });

  it('fails loudly when storage cannot be read', async () => {
    mockCheck.mockResolvedValue(ME);
    mockQuery.mockRejectedValue(new Error('db down'));
    const body = (await (await GET(getReq())).json()) as { entries: unknown; stateError: string | null };
    expect(body.entries).toBeNull();
    expect(body.stateError).toMatch(/could not be loaded/);
  });
});

describe('writing', () => {
  it('writes only my own row, keyed by my session, ignoring any member id in the body', async () => {
    mockCheck.mockResolvedValue(ME);
    txQuery
      .mockResolvedValueOnce({ rows: [] }) // advisory lock
      .mockResolvedValueOnce({ rows: [] }) // existing row: none
      .mockResolvedValueOnce({ rows: [{ id: 't1' }] }) // insert
      .mockResolvedValueOnce({ rows: [] }) // activity log
      .mockResolvedValueOnce({ rows: [row('member-me', ANSWERS, 'Heather', 'v2')] }); // re-read
    const res = await PUT(putReq({ answers: ANSWERS, expectedVersion: null, memberId: 'member-victim' }));
    expect(res.status).toBe(200);

    const calls = txQuery.mock.calls.map((c) => ({ sql: String(c[0]), params: c[1] as unknown[] }));
    expect(calls[0].params).toEqual(['team-roles:member-me']);
    expect(calls[1].params).toEqual(['team-roles', 'member-me']);
    const insertMeta = JSON.parse(String(calls[2].params[1])) as Record<string, unknown>;
    expect(insertMeta).toMatchObject({ source: 'team-roles', memberId: 'member-me', answers: ANSWERS });
    expect(JSON.stringify(calls)).not.toMatch(/member-victim/);
  });

  it('the activity log names the changed answers, not their text', async () => {
    mockCheck.mockResolvedValue(ME);
    txQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 't1', ...row('member-me', { ...ANSWERS, role: 'Old role' }, null, 'v1') }] })
      .mockResolvedValueOnce({ rows: [{ id: 't1' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [row('member-me', ANSWERS, null, 'v2')] });
    const res = await PUT(putReq({ answers: ANSWERS, expectedVersion: 'v1' }));
    expect(res.status).toBe(200);
    const log = txQuery.mock.calls.find((c) => /ops_activity_log/.test(String(c[0])));
    const details = JSON.parse(String((log?.[1] as unknown[])[2])) as Record<string, unknown>;
    expect(details).toMatchObject({ source: 'team-roles', memberId: 'member-me', changed: ['role'] });
    expect(JSON.stringify(details)).not.toMatch(/Storyteller|Old role/);
  });

  it('refuses a stale write with 409 and the current version', async () => {
    mockCheck.mockResolvedValue(ME);
    txQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 't1', ...row('member-me', ANSWERS, null, 'v-new') }] });
    const res = await PUT(putReq({ answers: ANSWERS, expectedVersion: 'v-old' }));
    expect(res.status).toBe(409);
    const body = (await res.json()) as { current: { version: string } };
    expect(body.current.version).toBe('v-new');
    expect(txQuery).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['missing answers', { expectedVersion: null }],
    ['an extra field', { answers: { ...ANSWERS, admin_role: 'founder' }, expectedVersion: null }],
    ['a missing field', { answers: { calling: 'x', role: 'x', firstWork: 'x' }, expectedVersion: null }],
    ['a non-text answer', { answers: { ...ANSWERS, role: 5 }, expectedVersion: null }],
    ['an over-long answer', { answers: { ...ANSWERS, needs: 'x'.repeat(TEAM_ROLE_MAX_CHARS + 1) }, expectedVersion: null }],
    ['a bad version', { answers: ANSWERS, expectedVersion: 7 }],
  ])('400 for %s, with nothing written', async (_label, body) => {
    mockCheck.mockResolvedValue(ME);
    expect((await PUT(putReq(body))).status).toBe(400);
    expect(txQuery).not.toHaveBeenCalled();
  });
});

describe('parseAnswers', () => {
  it('accepts exactly the four answers, empty allowed', () => {
    expect(parseAnswers({ calling: '', role: '', firstWork: '', needs: '' })).toEqual({ calling: '', role: '', firstWork: '', needs: '' });
  });
  it('refuses arrays and null', () => {
    expect(parseAnswers([])).toBeNull();
    expect(parseAnswers(null)).toBeNull();
  });
});
