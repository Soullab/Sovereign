/**
 * /api/founder/today (#2422, workspace review Q3): founder-only; marketing planning rows never
 * appear as founder tasks; the four-part morning view rides along and its failure never breaks
 * the rest of the page.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

type FounderAuth = { ok: true; memberId: string } | { ok: false; status: 401 | 403; error: string };
const mockFounder = jest.fn<() => Promise<FounderAuth>>();
jest.mock('@/lib/founder/founderAuth', () => ({ __esModule: true, requireFounder: () => mockFounder() }));

const mockQuery = jest.fn<(sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>>();
jest.mock('@/lib/db/postgres', () => ({ __esModule: true, query: (sql: string, params?: unknown[]) => mockQuery(sql, params) }));

jest.mock('@/lib/founder/queries', () => ({ __esModule: true, listRecentActivity: async () => [] }));

const mockMorning = jest.fn<(id: string, overdue: number) => Promise<unknown>>();
jest.mock('@/lib/founder/morningView', () => ({ __esModule: true, readMorningView: (id: string, n: number) => mockMorning(id, n) }));

import { GET } from '@/app/api/founder/today/route';
import { MARKETING_PLANNING_SOURCES } from '@/lib/marketing/planningSources';

const MORNING = { unfolding: {}, needsYou: {}, team: {}, next: null, href: '/admin/marketing-roadmap', unavailable: [] };

beforeEach(() => {
  mockFounder.mockReset();
  mockQuery.mockReset();
  mockMorning.mockReset();
  mockQuery.mockImplementation(async (sql: string) => {
    if (sql.includes('FROM ops_tasks') && sql.includes('due_date < NOW()')) return { rows: [{ id: 'o1' }, { id: 'o2' }] };
    if (sql.includes('COUNT')) return { rows: [{ count: 0 }] };
    return { rows: [] };
  });
});

describe('GET /api/founder/today', () => {
  it('refuses a non-founder before reading anything', async () => {
    mockFounder.mockResolvedValue({ ok: false, status: 403, error: 'Founder access required' });
    const res = await GET();
    expect(res.status).toBe(403);
    expect(mockQuery).not.toHaveBeenCalled();
    expect(mockMorning).not.toHaveBeenCalled();
  });

  it('keeps every marketing planning source out of the overdue and today task reads', async () => {
    mockFounder.mockResolvedValue({ ok: true, memberId: 'founder-id' });
    mockMorning.mockResolvedValue(MORNING);
    await GET();
    const taskReads = mockQuery.mock.calls.map((c) => c[0]).filter((sql) => sql.includes('FROM ops_tasks'));
    expect(taskReads).toHaveLength(2);
    for (const sql of taskReads) {
      for (const s of MARKETING_PLANNING_SOURCES) expect(sql).toContain(`'${s}'`);
      expect(sql).toContain("NOT IN (");
    }
  });

  it('returns the morning view, read as the signed-in founder with the overdue count', async () => {
    mockFounder.mockResolvedValue({ ok: true, memberId: 'founder-id' });
    mockMorning.mockResolvedValue(MORNING);
    const res = await GET();
    expect(res.status).toBe(200);
    const body = (await res.json()) as { morning: unknown; overdue_tasks: unknown[] };
    expect(mockMorning).toHaveBeenCalledWith('founder-id', 2);
    expect(body.morning).toEqual(MORNING);
    expect(body.overdue_tasks).toHaveLength(2);
  });

  it('still serves the rest of Today when the morning view cannot be read', async () => {
    mockFounder.mockResolvedValue({ ok: true, memberId: 'founder-id' });
    mockMorning.mockRejectedValue(new Error('down'));
    const res = await GET();
    expect(res.status).toBe(200);
    const body = (await res.json()) as { morning: unknown; overdue_tasks: unknown[] };
    expect(body.morning).toBeNull();
    expect(body.overdue_tasks).toHaveLength(2);
  });
});
