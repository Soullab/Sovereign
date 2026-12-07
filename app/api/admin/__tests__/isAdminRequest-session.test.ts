/**
 * isAdminRequest: shared password OR a verified founder-equivalent admin session.
 *
 * Production finding (fc1dadb76, 2026-11-30): a founder signed in with their own admin
 * session got 401 from /api/admin/{security,opus-pulse,agent-monitor} because isAdminRequest
 * accepted only the x-admin-password header. These tests pin the repaired contract and the
 * ways it must still refuse.
 *
 * Hermetic: the DB is mocked. The session lookup SQL itself (expiry, revocation) lives in
 * checkAdminAuth and is represented here by whether the lookup returns a row.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { NextRequest } from 'next/server';
import { readFileSync } from 'fs';
import { execSync } from 'child_process';
import path from 'path';

const ADMIN_PW = 'test-admin-secret-pw';

const mockQuery = jest.fn<(sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>>();
jest.mock('@/lib/db/postgres', () => ({
  __esModule: true,
  default: { query: (s: string, p?: unknown[]) => mockQuery(s, p) },
  query: (s: string, p?: unknown[]) => mockQuery(s, p),
}));

import { isAdminRequest } from '@/lib/admin/requireAdmin';

/** Which admin_role the session lookup returns; null = no valid admin session row. */
let sessionRole: string | null = null;

function req(opts: { admin?: string; cookie?: string; sessionHeader?: string; memberId?: string } = {}) {
  const headers: Record<string, string> = {};
  if (opts.admin) headers['x-admin-password'] = opts.admin;
  if (opts.cookie) headers['cookie'] = `maia_session=${opts.cookie}`;
  if (opts.sessionHeader) headers['x-session-token'] = opts.sessionHeader;
  if (opts.memberId) headers['x-member-id'] = opts.memberId;
  return new NextRequest('http://localhost/api/admin/security', { headers });
}

const sessionLookups = () =>
  mockQuery.mock.calls.filter(([sql]) => /FROM members m/i.test(sql)).length;

beforeEach(() => {
  mockQuery.mockReset();
  sessionRole = null;
  mockQuery.mockImplementation(async (sql: string) => {
    if (/FROM members m/i.test(sql)) {
      return { rows: sessionRole ? [{ id: 'member-1', admin_role: sessionRole }] : [] };
    }
    return { rows: [] }; // audit-log insert
  });
  process.env.LABTOOLS_ADMIN_PASSWORD = ADMIN_PW;
});

describe('isAdminRequest — password path (unchanged)', () => {
  it('correct password → allowed, with no DB lookup', async () => {
    expect(await isAdminRequest(req({ admin: ADMIN_PW }))).toBe(true);
    expect(mockQuery).not.toHaveBeenCalled();
  });
  it('wrong password, no session → denied, with no DB lookup', async () => {
    expect(await isAdminRequest(req({ admin: 'nope' }))).toBe(false);
    expect(mockQuery).not.toHaveBeenCalled();
  });
  it('no credentials at all → denied, with no DB lookup', async () => {
    expect(await isAdminRequest(req())).toBe(false);
    expect(mockQuery).not.toHaveBeenCalled();
  });
});

describe('isAdminRequest — verified session path', () => {
  it('founder session cookie → allowed', async () => {
    sessionRole = 'founder';
    expect(await isAdminRequest(req({ cookie: 'tok' }))).toBe(true);
    expect(sessionLookups()).toBe(1);
  });
  it('cto session via x-session-token header → allowed', async () => {
    sessionRole = 'cto';
    expect(await isAdminRequest(req({ sessionHeader: 'tok' }))).toBe(true);
  });
  it('session works even when LABTOOLS_ADMIN_PASSWORD is unset', async () => {
    delete process.env.LABTOOLS_ADMIN_PASSWORD;
    sessionRole = 'founder';
    expect(await isAdminRequest(req({ cookie: 'tok' }))).toBe(true);
  });
  for (const role of ['tester', 'operations', 'practitioner_admin', 'admin_support']) {
    it(`${role} session → denied (route scope stays founder-equivalent)`, async () => {
      sessionRole = role;
      expect(await isAdminRequest(req({ cookie: 'tok' }))).toBe(false);
    });
  }
  it('session token with no valid admin row (expired / revoked / non-admin) → denied', async () => {
    sessionRole = null;
    expect(await isAdminRequest(req({ cookie: 'tok' }))).toBe(false);
  });
  it('bare x-member-id is never trusted', async () => {
    sessionRole = 'founder';
    expect(await isAdminRequest(req({ memberId: 'member-1' }))).toBe(false);
    expect(mockQuery).not.toHaveBeenCalled();
  });
  it('DB failure on session lookup → denied (fails closed)', async () => {
    mockQuery.mockImplementation(async () => {
      throw new Error('db down');
    });
    expect(await isAdminRequest(req({ cookie: 'tok' }))).toBe(false);
  });
});

describe('route level — the production symptom', () => {
  it('GET /api/admin/security with founder session cookie is not 401', async () => {
    sessionRole = 'founder';
    const { GET } = await import('../security/route');
    const res = await GET(req({ cookie: 'tok' }));
    expect(res.status).not.toBe(401);
  });
  it('GET /api/admin/security with tester session cookie is 401', async () => {
    sessionRole = 'tester';
    const { GET } = await import('../security/route');
    const res = await GET(req({ cookie: 'tok' }));
    expect(res.status).toBe(401);
  });
});

describe('static guard — every isAdminRequest call is awaited', () => {
  // `!isAdminRequest(req)` without await is `!Promise` → false → the request PASSES.
  it('no un-awaited call site in app/ or lib/', () => {
    const root = path.resolve(__dirname, '../../../..');
    const files = execSync('git grep -l "isAdminRequest(" -- app lib', { cwd: root, encoding: 'utf8' })
      .split('\n')
      .filter((f) => f && !f.includes('__tests__') && f !== 'lib/admin/requireAdmin.ts');
    const offenders: string[] = [];
    for (const f of files) {
      readFileSync(path.join(root, f), 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
          if (/isAdminRequest\(/.test(line) && !/await\s+isAdminRequest\(/.test(line)) {
            offenders.push(`${f}:${i + 1}: ${line.trim()}`);
          }
        });
    }
    expect(offenders).toEqual([]);
  });
});
