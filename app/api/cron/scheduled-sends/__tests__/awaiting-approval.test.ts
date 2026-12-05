import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const mockDbQuery = jest.fn<(sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>>();
const mockRouterSend = jest.fn<() => Promise<Record<string, unknown>>>();
jest.mock('@/lib/db/postgres', () => ({ __esModule: true, default: { query: (s: string, p?: unknown[]) => mockDbQuery(s, p) } }));
jest.mock('@/lib/comms/emailRouter', () => ({ EmailRouter: class { send() { return mockRouterSend(); } } }));

import { GET } from '../route';

const row = { id: 'r1', practitioner_id: 'p1', recipient_email: 'c@example.invalid', recipient_name: null, subject: 's', body: 'b', attempts: 0, practitioner_name: 'Ada', practitioner_email: 'ada@example.invalid' };
const req = () => new Request('http://x', { headers: { authorization: 'Bearer secret' } }) as never;

beforeEach(() => {
  process.env.CRON_SECRET = 'secret';
  mockDbQuery.mockReset(); mockRouterSend.mockReset();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('cron scheduled-sends and approval', () => {
  it('only selects rows of approved practitioners', async () => {
    mockDbQuery.mockResolvedValue({ rows: [] });
    await GET(req());
    expect(mockDbQuery.mock.calls[0][0]).toMatch(/practitioner_mail_grants[\s\S]*status = 'approved'/);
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
