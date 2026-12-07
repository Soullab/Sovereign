/**
 * Only a signed-in founder makes or unmakes a founder (#2422, LCC-2 finding F1).
 * Covers the shared rule and both routes that write members.admin_role.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { NextRequest, NextResponse } from 'next/server';

type Auth = { authed: boolean; via?: 'member' | 'password' | null; role?: string; memberId?: string };
const mockCheck = jest.fn<(...a: unknown[]) => Promise<Auth>>();
jest.mock('@/lib/admin/adminAuth', () => ({
  __esModule: true,
  ALL_ADMIN_ROLES: ['founder', 'cto', 'practitioner_admin', 'operations', 'tester'],
  GRANTABLE_ADMIN_ROLES: ['founder', 'cto', 'practitioner_admin', 'operations', 'tester', 'admin_support'],
  checkAdminAuth: (...a: unknown[]) => mockCheck(...a),
  adminUnauthorized: () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
}));

let targetRole: string | null = null;
let founderCount = 2;
const txQuery = jest.fn(async (sql: string, params: unknown[] = []) => {
  if (/SELECT admin_role FROM members/.test(sql)) return { rows: [{ admin_role: targetRole }] };
  if (/SELECT id, name, username, email, tier, roles, admin_role/.test(sql)) {
    return { rows: [{ id: params[0], name: null, username: null, email: null, tier: null, roles: [], admin_role: targetRole }] };
  }
  if (/COUNT\(\*\)/.test(sql)) return { rows: [{ n: String(founderCount) }] };
  if (/UPDATE members SET admin_role/.test(sql)) return { rows: [{ id: params[1], admin_role: params[0] }] };
  return { rows: [] };
});
jest.mock('@/lib/db/postgres', () => ({
  __esModule: true,
  query: jest.fn(),
  transaction: async (cb: (tx: { query: typeof txQuery }) => Promise<unknown>) => cb({ query: txQuery }),
}));

import { founderGrantRefusal, FOUNDER_ONLY_GRANT_MESSAGE } from '../founderGrant';
import { applyChange } from '../memberPermissions';
import { POST } from '@/app/api/admin/members/admin-role/route';

const TARGET = '3f2b8c1e-1d2a-4b5c-9e8f-0a1b2c3d4e5f';
const post = (body: unknown) =>
  POST(new NextRequest('http://localhost/api/admin/members/admin-role', {
    method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' },
  }));
const FOUNDER: Auth = { authed: true, via: 'member', role: 'founder', memberId: 'm-founder' };
const CTO: Auth = { authed: true, via: 'member', role: 'cto', memberId: 'm-cto' };
const PASSWORD: Auth = { authed: true, via: 'password', role: 'founder' };
const wroteRole = () => txQuery.mock.calls.some(([sql]) => /UPDATE members SET admin_role/.test(sql));

beforeEach(() => {
  txQuery.mockClear();
  mockCheck.mockReset();
  targetRole = null;
  founderCount = 2;
});

describe('founderGrantRefusal', () => {
  it.each([
    ['cto grants founder', 'cto', null, 'founder', true],
    ['cto revokes founder', 'cto', 'founder', null, true],
    ['cto downgrades founder', 'cto', 'founder', 'operations', true],
    ['unknown actor grants founder', undefined, null, 'founder', true],
    ['founder grants founder', 'founder', null, 'founder', false],
    ['founder revokes founder', 'founder', 'founder', null, false],
    ['cto grants operations', 'cto', null, 'operations', false],
    ['cto revokes operations', 'cto', 'operations', null, false],
    ['no change', 'cto', 'founder', 'founder', false],
  ] as const)('%s → refused: %s', (_l, actor, oldRole, newRole, refused) => {
    expect(founderGrantRefusal(actor, oldRole, newRole) !== null).toBe(refused);
  });
});

describe('POST /api/admin/members/admin-role', () => {
  it('refuses the shared password, even though it reports as founder', async () => {
    mockCheck.mockResolvedValue(PASSWORD);
    const res = await post({ memberId: TARGET, role: 'founder' });
    expect(res.status).toBe(403);
    expect(wroteRole()).toBe(false);
  });

  it('refuses a CTO granting founder, to anyone including themselves', async () => {
    mockCheck.mockResolvedValue(CTO);
    const res = await post({ memberId: 'm-cto', role: 'founder' });
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe(FOUNDER_ONLY_GRANT_MESSAGE);
    expect(wroteRole()).toBe(false);
  });

  it('refuses a CTO revoking a founder', async () => {
    mockCheck.mockResolvedValue(CTO);
    targetRole = 'founder';
    expect((await post({ memberId: TARGET, role: null })).status).toBe(403);
    expect(wroteRole()).toBe(false);
  });

  it('lets a CTO grant a non-founder role', async () => {
    mockCheck.mockResolvedValue(CTO);
    expect((await post({ memberId: TARGET, role: 'operations' })).status).toBe(200);
    expect(wroteRole()).toBe(true);
  });

  it('lets a signed-in founder grant founder', async () => {
    mockCheck.mockResolvedValue(FOUNDER);
    expect((await post({ memberId: TARGET, role: 'founder' })).status).toBe(200);
    expect(wroteRole()).toBe(true);
  });

  it('still refuses removing the last founder, even by a founder', async () => {
    mockCheck.mockResolvedValue(FOUNDER);
    targetRole = 'founder';
    founderCount = 1;
    expect((await post({ memberId: TARGET, role: null })).status).toBe(409);
    expect(wroteRole()).toBe(false);
  });
});

describe('applyChange admin_level (permissions view)', () => {
  const tx = { query: txQuery } as unknown as Parameters<typeof applyChange>[0];

  it('refuses a CTO setting founder', async () => {
    const r = await applyChange(tx, 'm-cto', TARGET, { permission: 'admin_level', value: 'founder' }, 'cto');
    expect(r.status).toBe(403);
    expect(wroteRole()).toBe(false);
  });

  it('refuses when no actor role is given (fail closed)', async () => {
    const r = await applyChange(tx, 'm-x', TARGET, { permission: 'admin_level', value: 'founder' });
    expect(r.status).toBe(403);
  });

  it('refuses a CTO removing a founder', async () => {
    targetRole = 'founder';
    const r = await applyChange(tx, 'm-cto', TARGET, { permission: 'admin_level', value: 'cto' }, 'cto');
    expect(r.status).toBe(403);
  });

  it('lets a CTO set a non-founder level and a founder set founder', async () => {
    expect((await applyChange(tx, 'm-cto', TARGET, { permission: 'admin_level', value: 'tester' }, 'cto')).status).toBe(200);
    expect((await applyChange(tx, 'm-founder', TARGET, { permission: 'admin_level', value: 'founder' }, 'founder')).status).toBe(200);
  });
});
