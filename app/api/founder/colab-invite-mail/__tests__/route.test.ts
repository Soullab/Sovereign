import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const mockRequireFounder = jest.fn<() => Promise<unknown>>();
const mockQuery = jest.fn<(sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>>();
jest.mock('@/lib/founder/founderAuth', () => ({ requireFounder: () => mockRequireFounder() }));
jest.mock('@/lib/db/postgres', () => ({ query: (s: string, p?: unknown[]) => mockQuery(s, p) }));

import { GET, POST } from '../route';

const TEAM = '11111111-1111-4111-8111-111111111111';
const post = (body: unknown) => POST(new Request('http://x', { method: 'POST', body: JSON.stringify(body) }) as never);

beforeEach(() => { mockRequireFounder.mockReset(); mockQuery.mockReset(); });

describe('founder colab-invite-mail route', () => {
  it('refuses a non-founder on GET and POST without touching the database', async () => {
    mockRequireFounder.mockResolvedValue({ ok: false, status: 403, error: 'Founder access required' });
    expect((await GET()).status).toBe(403);
    expect((await post({ teamId: TEAM, action: 'approve' })).status).toBe(403);
    expect((await post({ teamId: TEAM, action: 'revoke' })).status).toBe(403);
    expect(mockQuery).not.toHaveBeenCalled();
  });
  it('a signed-out caller (401) is refused the same way', async () => {
    mockRequireFounder.mockResolvedValue({ ok: false, status: 401, error: 'Not signed in' });
    expect((await GET()).status).toBe(401);
    expect(mockQuery).not.toHaveBeenCalled();
  });
  it('GET returns counts only: name, member count, invites emailed in 30 days, approval', async () => {
    mockRequireFounder.mockResolvedValue({ ok: true, memberId: 'f' });
    mockQuery.mockResolvedValue({ rows: [{ team_id: TEAM, name: 'Beta Co-Lab', member_count: 7, invites_emailed_30d: 4, approval: 'approved' }] });
    const res = await GET();
    const d = await res.json();
    expect(d.colabs).toEqual([{ teamId: TEAM, name: 'Beta Co-Lab', memberCount: 7, invitesEmailedLast30Days: 4, approval: 'approved' }]);
    expect(JSON.stringify(d)).not.toMatch(/recipient|subject|body|email"|token|inviteUrl/i);
    const sql = mockQuery.mock.calls[0][0];
    expect(sql).not.toMatch(/team_invites\b(?!_mail)/); // never reads the invites themselves
    expect(sql).toMatch(/interval '30 days'/);
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  });
  it('approve upserts with the founder identity; revoke stamps revoked_at', async () => {
    mockRequireFounder.mockResolvedValue({ ok: true, memberId: 'founder-1' });
    mockQuery.mockResolvedValue({ rows: [{ x: 1 }] });
    expect((await post({ teamId: TEAM, action: 'approve' })).status).toBe(200);
    expect(mockQuery.mock.calls.at(-1)![0]).toMatch(/INSERT INTO colab_invite_mail_grants/);
    expect(mockQuery.mock.calls.at(-1)![1]).toEqual([TEAM, 'founder-1']);
    expect((await post({ teamId: TEAM, action: 'revoke' })).status).toBe(200);
    expect(mockQuery.mock.calls.at(-1)![0]).toMatch(/SET revoked_at = now\(\)/);
    expect(mockQuery.mock.calls.at(-1)![1]).toEqual([TEAM, 'founder-1']);
  });
  it('validates input and writes nothing for a bad team id, a bad action, or an unknown Co-Lab', async () => {
    mockRequireFounder.mockResolvedValue({ ok: true, memberId: 'founder-1' });
    expect((await post({ teamId: 'nope', action: 'approve' })).status).toBe(400);
    expect((await post({ teamId: TEAM, action: 'delete' })).status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
    mockQuery.mockResolvedValue({ rows: [] });
    expect((await post({ teamId: TEAM, action: 'approve' })).status).toBe(404);
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });
});
