import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const mockRequireFounder = jest.fn<() => Promise<unknown>>();
const mockQuery = jest.fn<(sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>>();
jest.mock('@/lib/founder/founderAuth', () => ({ requireFounder: () => mockRequireFounder() }));
jest.mock('@/lib/db/postgres', () => ({ query: (s: string, p?: unknown[]) => mockQuery(s, p) }));

import { GET, POST } from '../route';

const PID = '11111111-1111-4111-8111-111111111111';
const post = (body: unknown) => POST(new Request('http://x', { method: 'POST', body: JSON.stringify(body) }) as never);

beforeEach(() => { mockRequireFounder.mockReset(); mockQuery.mockReset(); });

describe('founder practitioner-mail route', () => {
  it('refuses a non-founder on GET and POST without touching the database', async () => {
    mockRequireFounder.mockResolvedValue({ ok: false, status: 403, error: 'Founder access required' });
    expect((await GET()).status).toBe(403);
    expect((await post({ practitionerId: PID, action: 'approve' })).status).toBe(403);
    expect(mockQuery).not.toHaveBeenCalled();
  });
  it('GET returns counts only — no recipient, subject or body fields, and the SQL never selects them', async () => {
    mockRequireFounder.mockResolvedValue({ ok: true, memberId: 'f' });
    mockQuery.mockResolvedValue({ rows: [{ practitioner_id: PID, name: 'Ada', grant_status: 'approved', daily_limit: 50, sent_24h: 3, pending_scheduled: 2 }] });
    const res = await GET();
    const text = JSON.stringify(await res.json());
    expect(text).not.toMatch(/recipient|subject|body|email/i);
    expect(text).toContain('"sentLast24h":3');
    const sql = mockQuery.mock.calls[0][0];
    expect(sql).not.toMatch(/recipient_email|s\.subject|s\.body/);
  });
  it('approve upserts with the founder identity and validates the limit', async () => {
    mockRequireFounder.mockResolvedValue({ ok: true, memberId: 'founder-1' });
    mockQuery.mockResolvedValue({ rows: [{ x: 1 }] });
    expect((await post({ practitionerId: PID, action: 'approve', dailyLimit: 9999 })).status).toBe(400);
    expect((await post({ practitionerId: 'nope', action: 'approve' })).status).toBe(400);
    expect((await post({ practitionerId: PID, action: 'approve', dailyLimit: 20 })).status).toBe(200);
    expect(mockQuery.mock.calls.at(-1)![1]).toEqual([PID, 20, 'founder-1']);
  });
  it('revoke updates the grant', async () => {
    mockRequireFounder.mockResolvedValue({ ok: true, memberId: 'founder-1' });
    mockQuery.mockResolvedValue({ rows: [{ x: 1 }] });
    expect((await post({ practitionerId: PID, action: 'revoke' })).status).toBe(200);
    expect(mockQuery.mock.calls.at(-1)![0]).toMatch(/status = 'revoked'/);
    expect(mockQuery.mock.calls.at(-1)![1]).toEqual([PID, 'founder-1']);
  });
  it('returns 404 for a non-existent practitioner and writes nothing', async () => {
    mockRequireFounder.mockResolvedValue({ ok: true, memberId: 'founder-1' });
    mockQuery.mockResolvedValue({ rows: [] });
    expect((await post({ practitionerId: PID, action: 'approve' })).status).toBe(404);
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });
});
