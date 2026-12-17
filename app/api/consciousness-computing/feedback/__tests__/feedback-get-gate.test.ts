/**
 * GET /api/consciousness-computing/feedback returns members' feedback: admin only, and a
 * missing table is reported as not provisioned (503), not a bare 500.
 * Production finding (2026-11-30): 500 on every load; the table has never existed in
 * production, and the GET had no auth gate at all.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { NextRequest } from 'next/server';

const ADMIN_PW = 'test-admin-secret-pw';
const mockFindMany = jest.fn<() => Promise<unknown[]>>();

jest.mock('@prisma/client', () => ({
  __esModule: true,
  PrismaClient: jest.fn().mockImplementation(() => ({
    consciousnessComputingFeedback: { findMany: () => mockFindMany(), create: jest.fn() },
  })),
}));
jest.mock('@/lib/db/postgres', () => ({
  __esModule: true,
  default: { query: async () => ({ rows: [] }) },
  query: async () => ({ rows: [] }),
}));

import { GET } from '../route';

const req = (admin?: string) =>
  new NextRequest('http://localhost/api/consciousness-computing/feedback?limit=10', {
    headers: admin ? { 'x-admin-password': admin } : {},
  });

beforeEach(() => {
  mockFindMany.mockReset();
  process.env.LABTOOLS_ADMIN_PASSWORD = ADMIN_PW;
  delete process.env.CAPACITOR_BUILD;
});

describe('feedback GET', () => {
  it('anonymous → 401 and the store is never read', async () => {
    const res = await GET(req());
    expect(res.status).toBe(401);
    expect(mockFindMany).not.toHaveBeenCalled();
  });
  it('admin + missing table (P2021) → 503 not_provisioned', async () => {
    mockFindMany.mockRejectedValue(Object.assign(new Error('table does not exist'), { code: 'P2021' }));
    const res = await GET(req(ADMIN_PW));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe('not_provisioned');
  });
  it('admin + other failure → 500', async () => {
    mockFindMany.mockRejectedValue(new Error('boom'));
    expect((await GET(req(ADMIN_PW))).status).toBe(500);
  });
  it('admin + data → 200', async () => {
    mockFindMany.mockResolvedValue([]);
    const res = await GET(req(ADMIN_PW));
    expect(res.status).toBe(200);
    expect((await res.json()).success).toBe(true);
  });
});
