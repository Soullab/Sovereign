/**
 * COMMUNITY STATS API — no per-member data on a public endpoint
 *
 * /api/community/stats is public (it backs the public /maia/community hub and
 * /commons). On 2026-12-11 a signed-out GET in production returned the latest
 * breakthrough_moments with the member's name and the title they wrote. This
 * proves the endpoint now returns aggregate counts only: it never reads
 * breakthrough rows or member names, and its response carries no member
 * identity or breakthrough text even when the database holds both.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { NextRequest } from 'next/server';

const MEMBER_NAME = 'Distinctive Member Name';
const BREAKTHROUGH_TITLE = 'A private breakthrough title';

const mockQuery = jest.fn<(sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>>();
jest.mock('@/lib/db/postgres', () => ({
  __esModule: true,
  default: { query: (sql: string, params?: unknown[]) => mockQuery(sql, params) },
  query: (sql: string, params?: unknown[]) => mockQuery(sql, params),
}));

import { GET } from '../route';
import { checkAccess } from '@/config/accessMatrix';

beforeEach(() => {
  mockQuery.mockReset();
  // Any query answers with a count AND a member-identifying breakthrough row,
  // so a regression that reads per-member rows would leak them into the body.
  mockQuery.mockImplementation(async () => ({
    rows: [{ count: '3', id: 'b1', title: BREAKTHROUGH_TITLE, created_at: new Date().toISOString(), user_name: MEMBER_NAME, username: 'distinctive_user' }],
  }));
});

describe('GET /api/community/stats', () => {
  it('returns aggregates without any member name or breakthrough title', async () => {
    const res = await GET(new NextRequest('http://localhost/api/community/stats'));
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain(MEMBER_NAME);
    expect(text).not.toContain('distinctive_user');
    expect(text).not.toContain(BREAKTHROUGH_TITLE);

    const body = JSON.parse(text);
    expect(body.stats.recentActivity).toEqual([]);
    expect(body.stats.community.totalMembers).toBe(3);
  });

  it('never selects breakthrough rows or joins members', async () => {
    await GET(new NextRequest('http://localhost/api/community/stats'));
    for (const [sql] of mockQuery.mock.calls) {
      expect(sql).not.toMatch(/JOIN\s+members/i);
      expect(sql).not.toMatch(/\btitle\b/i);
    }
  });

  it('is mapped explicitly rather than riding the unmapped default', () => {
    const result = checkAccess('/api/community/stats', 'free', [], false, null);
    expect(result.allowed).toBe(true);
    expect(result.unmapped).toBeFalsy();
    expect(result.rule?.public).toBe(true);
  });
});
