import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const mockDbQuery = jest.fn<(sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>>();
const mockRouterSend = jest.fn<() => Promise<Record<string, unknown>>>();
jest.mock('@/lib/db/postgres', () => ({ __esModule: true, default: { query: (s: string, p?: unknown[]) => mockDbQuery(s, p) } }));
jest.mock('@/lib/comms/emailRouter', () => ({ EmailRouter: class { send() { return mockRouterSend(); } } }));

import { GET } from '../route';
import { PRACTITIONER_MAIL_GLOBAL_CAPACITY } from '@/lib/email/practitionerMailCapacity';

const row = { id: 'r1', practitioner_id: 'p1', recipient_email: 'c@example.invalid', recipient_name: null, subject: 's', body: 'b', attempts: 0, practitioner_name: 'Ada', practitioner_email: 'ada@example.invalid' };
const req = () => new Request('http://x', { headers: { authorization: 'Bearer secret' } }) as never;

beforeEach(() => {
  process.env.CRON_SECRET = 'secret';
  mockDbQuery.mockReset(); mockRouterSend.mockReset();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('cron scheduled-sends and approval', () => {
  it('claims atomically (SKIP LOCKED + lease), only for approved practitioners, within the global per-minute cap', async () => {
    mockDbQuery.mockResolvedValue({ rows: [] });
    await GET(req());
    const [sql, params] = mockDbQuery.mock.calls[0];
    expect(sql).toMatch(/practitioner_mail_grants[\s\S]*status = 'approved'/);
    expect(sql).toMatch(/FOR UPDATE OF s SKIP LOCKED/);
    expect((params as number[])[0]).toBeLessThanOrEqual(PRACTITIONER_MAIL_GLOBAL_CAPACITY.perMinute);
  });
  it.each(['practitioner_capacity', 'practitioner_capacity_unavailable'])('global %s stops the run; attempts unchanged', async (code) => {
    const row2 = { ...row, id: 'r2' };
    mockDbQuery.mockResolvedValueOnce({ rows: [row, row2] });
    mockRouterSend.mockResolvedValue({ success: false, status: 'deferred', code, provider: 'soullab' });
    const res = await GET(req());
    expect(await res.json()).toMatchObject({ failed: 0, sent: 0, deferred: 1 });
    expect(mockRouterSend).toHaveBeenCalledTimes(1);
    expect(mockDbQuery).toHaveBeenCalledTimes(1); // claim only; no attempts UPDATE
  });
  it('practitioner_daily_limit skips that practitioner\'s remaining rows but continues with others', async () => {
    const other = { ...row, id: 'r3', practitioner_id: 'p2' };
    mockDbQuery.mockResolvedValue({ rows: [row, { ...row, id: 'r2' }, other] });
    mockRouterSend
      .mockResolvedValueOnce({ success: false, status: 'deferred', code: 'practitioner_daily_limit', provider: 'soullab' })
      .mockResolvedValueOnce({ success: true, id: 'm', status: 'sent', provider: 'soullab' });
    const res = await GET(req());
    expect(await res.json()).toMatchObject({ sent: 1, failed: 0, deferred: 2 });
    expect(mockRouterSend).toHaveBeenCalledTimes(2);
    const updates = mockDbQuery.mock.calls.slice(1).map((c) => c[0] as string);
    expect(updates.every((u) => /status = 'sent'/.test(u))).toBe(true);
  });
  it('leaves a row pending without attempts or failure when approval is withdrawn mid-run', async () => {
    mockDbQuery.mockResolvedValueOnce({ rows: [row] });
    mockRouterSend.mockResolvedValue({ success: false, status: 'awaiting_approval', provider: 'soullab' });
    const res = await GET(req());
    expect(await res.json()).toMatchObject({ processed: 1, sent: 0, failed: 0, awaiting: 1 });
    expect(mockDbQuery).toHaveBeenCalledTimes(1); // no UPDATE issued
  });
  it('still records success and failure as before', async () => {
    mockDbQuery.mockResolvedValue({ rows: [row] });
    mockRouterSend.mockResolvedValueOnce({ success: true, id: 'm', status: 'sent', provider: 'soullab' });
    await GET(req());
    expect(mockDbQuery.mock.calls[1][0]).toMatch(/status = 'sent'/);
    mockDbQuery.mockClear();
    mockDbQuery.mockResolvedValue({ rows: [row] });
    mockRouterSend.mockResolvedValueOnce({ success: false, status: 'failed', error: 'x', provider: 'soullab' });
    await GET(req());
    expect(mockDbQuery.mock.calls[1][1]).toEqual(['r1', 'pending', 1, 'x']);
  });
});
