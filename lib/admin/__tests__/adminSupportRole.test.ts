/**
 * "Admin support" role boundary (founder rulings 2026-12-05, Soullab/Sovereign#2422).
 *
 * The role opens the marketing workspace only: roadmap, growth panel, Creative Field and
 * income model. It must never reach the fifteen admin routes that call checkAdminAuth with
 * no role list, nor any owner or founder surface. These tests pin that:
 *   1. it is grantable, but not part of the default audience;
 *   2. checkAdminAuth refuses it by default and admits it only where named;
 *   3. only the allow-listed route files can name it (static scan of app/api);
 *   4. the grant validators accept it;
 *   5. the migration admits it and its rollback refuses while anyone holds it.
 *
 * Adding a new marketing-lane surface: give it MARKETING_WORKSPACE_ROLES and add its route
 * file to MARKETING_ROUTES below. The 2026-12-05 ruling covers it; no new ruling is needed.
 * Anything else that names the role needs its own ruling.
 *
 * Second ruling (founder, 2026-12-05, "Yes, read-only"): the Team Library opens read-only
 * to admin support, the founder the only importer. Its two routes reach the role only
 * through lib/teamLibrary/readers.ts and are listed in TEAM_LIBRARY_ROUTES.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';

const mockQuery = jest.fn<(...a: unknown[]) => Promise<{ rows: unknown[] }>>();
jest.mock('@/lib/db/postgres', () => ({
  __esModule: true,
  query: (...a: unknown[]) => mockQuery(...a),
}));

import { checkAdminAuth, ALL_ADMIN_ROLES, GRANTABLE_ADMIN_ROLES } from '@/lib/admin/adminAuth';
import { MARKETING_WORKSPACE_ROLES } from '@/lib/admin/marketingWorkspaceRoles';
import { CREATIVE_FIELD_ROLES } from '@/lib/creative/toolRegistry';
import { parseChange } from '@/lib/admin/memberPermissions';

const ROOT = path.resolve(__dirname, '../../..');

const MARKETING_ROUTES = [
  'app/api/admin/marketing-roadmap/route.ts',
  'app/api/admin/marketing-roadmap/growth/route.ts',
  'app/api/admin/marketing-roadmap/team/route.ts',
  'app/api/admin/marketing-roadmap/drafts/route.ts',
  'app/api/admin/marketing-roadmap/orientation/route.ts',
  'app/api/admin/income-model/route.ts',
  'app/api/admin/creative-field/route.ts',
].sort();

const TEAM_LIBRARY_ROUTES = [
  'app/api/admin/team-library/route.ts',
  'app/api/admin/team-library/[sourceId]/route.ts',
].sort();

function sessionReq(): NextRequest {
  return new NextRequest('http://localhost/api/admin/anything', {
    headers: { 'x-session-token': 'tok', 'x-forwarded-for': '10.0.0.9' },
  });
}

function routeFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
      out.push(...routeFiles(full));
    } else if (entry.name === 'route.ts') {
      out.push(full);
    }
  }
  return out;
}

describe('role lists', () => {
  it('admin_support is grantable', () => {
    expect(GRANTABLE_ADMIN_ROLES).toContain('admin_support');
  });

  it('admin_support is NOT in the default audience of checkAdminAuth', () => {
    expect(ALL_ADMIN_ROLES).not.toContain('admin_support');
  });

  it('the marketing workspace is exactly founder, cto, operations and admin_support', () => {
    expect([...MARKETING_WORKSPACE_ROLES].sort()).toEqual(['admin_support', 'cto', 'founder', 'operations']);
    expect(MARKETING_WORKSPACE_ROLES).not.toContain('tester');
    expect(MARKETING_WORKSPACE_ROLES).not.toContain('practitioner_admin');
  });

  it('the Creative Field uses the marketing workspace audience', () => {
    expect(CREATIVE_FIELD_ROLES).toEqual(MARKETING_WORKSPACE_ROLES);
  });
});

describe('checkAdminAuth with an admin_support session', () => {
  beforeEach(() => {
    mockQuery.mockReset();
    delete process.env.LABTOOLS_ADMIN_PASSWORD;
    mockQuery.mockImplementation(async (sql: unknown) =>
      String(sql).includes('FROM members m')
        ? { rows: [{ id: 'm-support', admin_role: 'admin_support' }] }
        : { rows: [] },
    );
  });

  it('is refused by a route that passes no role list', async () => {
    const auth = await checkAdminAuth(sessionReq());
    expect(auth.authed).toBe(false);
  });

  it('is refused by an owner-only route', async () => {
    const auth = await checkAdminAuth(sessionReq(), ['founder', 'cto']);
    expect(auth.authed).toBe(false);
  });

  it('is admitted where the marketing workspace is named', async () => {
    const auth = await checkAdminAuth(sessionReq(), MARKETING_WORKSPACE_ROLES);
    expect(auth).toEqual({ authed: true, via: 'member', role: 'admin_support', memberId: 'm-support' });
  });

  it('the refusal is written to the access log as denied', async () => {
    await checkAdminAuth(sessionReq());
    const audit = mockQuery.mock.calls.find((c) => String(c[0]).includes('admin_access_log'));
    expect(audit?.[1]).toEqual(['denied', null, null, '/api/admin/anything', '10.0.0.9']);
  });
});

describe('only the marketing and Team Library routes can name the role (static scan of app/api)', () => {
  const files = routeFiles(path.join(ROOT, 'app/api')).map((f) => path.relative(ROOT, f));

  it('finds route files to scan', () => {
    expect(files.length).toBeGreaterThan(40);
  });

  it('every route file that names admin_support or a marketing audience is a marketing route', () => {
    const naming = files
      .filter((f) => /admin_support|MARKETING_WORKSPACE_ROLES|CREATIVE_FIELD_ROLES/.test(fs.readFileSync(path.join(ROOT, f), 'utf8')))
      .sort();
    expect(naming).toEqual(MARKETING_ROUTES);
  });

  it('only the Team Library routes use the Library readers, and they reach it through readers.ts', () => {
    const naming = files
      .filter((f) => /TEAM_LIBRARY_AUDIENCE|TEAM_LIBRARY_READERS|canReadTeamLibrary/.test(fs.readFileSync(path.join(ROOT, f), 'utf8')))
      .sort();
    expect(naming).toEqual(TEAM_LIBRARY_ROUTES);
    for (const f of TEAM_LIBRARY_ROUTES) {
      const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
      expect(src).toMatch(/checkAdminAuth\(req, TEAM_LIBRARY_AUDIENCE\)/);
      expect(src).toMatch(/need === 'founder' && auth\.role !== 'founder'/);
    }
  });

  it('the Library readers are exactly founder and admin support', () => {
    const src = fs.readFileSync(path.join(ROOT, 'lib/teamLibrary/readers.ts'), 'utf8');
    expect(src).toMatch(/TEAM_LIBRARY_READERS: readonly AdminRole\[\] = \['founder', 'admin_support', 'cto', 'operations'\];/);
  });

  it('no file passes GRANTABLE_ADMIN_ROLES (or a list containing admin_support) to checkAdminAuth outside those routes', () => {
    const offenders = files.filter((f) => {
      const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
      const calls = src.match(/checkAdminAuth\([^)]*\)/g) ?? [];
      return calls.some((c) => /GRANTABLE_ADMIN_ROLES|admin_support/.test(c));
    });
    expect(offenders).toEqual([]);
  });
});

describe('grant validation accepts the role', () => {
  it('member permissions: admin_level admin_support', () => {
    expect(parseChange({ permission: 'admin_level', value: 'admin_support' })).toEqual({
      ok: true,
      change: { permission: 'admin_level', value: 'admin_support' },
    });
  });

  it('admin-role route validates against GRANTABLE_ADMIN_ROLES', () => {
    const src = fs.readFileSync(path.join(ROOT, 'app/api/admin/members/admin-role/route.ts'), 'utf8');
    expect(src).toMatch(/!GRANTABLE_ADMIN_ROLES\.includes\(role\)/);
    expect(src).not.toMatch(/ALL_ADMIN_ROLES/);
  });
});

describe('migration', () => {
  const dir = path.join(ROOT, 'database/migrations');
  const up = fs.readFileSync(path.join(dir, '20261205000004_admin_support_role.sql'), 'utf8');
  const down = fs.readFileSync(path.join(dir, '20261205000004_admin_support_role_rollback.rollback'), 'utf8');

  it('admits all five existing roles plus admin_support, and NULL', () => {
    for (const r of ['founder', 'cto', 'practitioner_admin', 'operations', 'tester', 'admin_support']) {
      expect(up).toContain(`'${r}'`);
    }
    expect(up).toMatch(/admin_role IS NULL OR admin_role IN/);
  });

  it('grants the role to nobody', () => {
    expect(up).not.toMatch(/UPDATE\s+members/i);
    expect(up).not.toMatch(/INSERT\s+INTO/i);
  });

  it('rollback refuses while anyone holds admin_support, and restores the five roles', () => {
    expect(down).toMatch(/IF EXISTS \(SELECT 1 FROM members WHERE admin_role = 'admin_support'\)/);
    expect(down).toMatch(/RAISE EXCEPTION/);
    expect(down).not.toMatch(/UPDATE\s+members/i);
    const narrowed = down.slice(down.indexOf('ADD CONSTRAINT'));
    expect(narrowed).not.toContain('admin_support');
  });
});
