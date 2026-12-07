/**
 * Marketing workspace pages admitted at the proxy by verified admin_role
 * (founder ruling 2026-12-05, Soullab/Sovereign#2422).
 *
 * Exactly three pages carry `adminRolesAnyOf`. On them the verified members.admin_role decides;
 * tier and members.roles are not consulted. Everywhere else under /admin, /founder and
 * /api/founder, the existing `admin` role rule is unchanged, so "admin support" stays out.
 */
import { describe, it, expect, jest } from '@jest/globals';
import fs from 'node:fs';
import path from 'node:path';

const mockQuery = jest.fn<(...a: unknown[]) => Promise<{ rows: unknown[] }>>();
jest.mock('@/lib/db/postgres', () => ({ __esModule: true, query: (...a: unknown[]) => mockQuery(...a) }));

import { ACCESS_RULES, checkAccess, type Role, type Tier } from '@/config/accessMatrix';
import { MARKETING_WORKSPACE_ROLES } from '@/lib/admin/marketingWorkspaceRoles';
import { TEAM_LIBRARY_READERS } from '@/lib/teamLibrary/readers';
import { resolveSessionCredentialAuthority } from '@/lib/auth/sessionCredentialAuthority';

const PAGES = ['/admin/creative-field', '/admin/income-model', '/admin/marketing-roadmap'];
const LIBRARY = '/admin/team-library';
const MEMBER: Role[] = ['member'];
const FREE: Tier = 'free';

const at = (p: string, adminRole: string | null, roles: Role[] = MEMBER, authed = true) =>
  checkAccess(p, FREE, roles, authed, adminRole);

describe('which rules use admin standing', () => {
  it('exactly the three marketing pages and the Team Library page, each with its own audience', () => {
    const rules = ACCESS_RULES.filter((r) => r.adminRolesAnyOf);
    expect(rules.map((r) => r.exact).sort()).toEqual([...PAGES, LIBRARY].sort());
    for (const r of rules) {
      expect(r.prefix).toBeUndefined();
      expect(r.regex).toBeUndefined();
      expect(r.public).toBeFalsy();
      expect(r.adminRolesAnyOf).toBe(r.exact === LIBRARY ? TEAM_LIBRARY_READERS : MARKETING_WORKSPACE_ROLES);
    }
  });
});

describe('/admin/team-library (founder ruling 2026-12-05, "Yes, read-only")', () => {
  it.each(['admin_support', 'founder'])('admits verified admin_role %s', (role) => {
    expect(at(LIBRARY, role).allowed).toBe(true);
  });

  it.each(['cto', 'operations', 'tester', 'practitioner_admin'])('refuses admin_role %s', (role) => {
    expect(at(LIBRARY, role)).toMatchObject({ allowed: false, reason: 'missing-role' });
  });

  it('refuses no admin role, and an unauthenticated request', () => {
    expect(checkAccess(LIBRARY, 'pro', ['admin'], true, null).allowed).toBe(false);
    expect(at(LIBRARY, 'founder', MEMBER, false)).toMatchObject({ allowed: false, reason: 'unauthenticated' });
  });

  it('does not open anything beneath it', () => {
    expect(at('/admin/team-library/import', 'admin_support').allowed).toBe(false);
  });
});

describe.each(PAGES)('%s', (page) => {
  it.each(['admin_support', 'operations', 'founder', 'cto'])('admits verified admin_role %s, even as a free member without the admin role', (role) => {
    expect(at(page, role).allowed).toBe(true);
  });

  it.each(['tester', 'practitioner_admin', 'emperor'])('refuses admin_role %s', (role) => {
    expect(at(page, role)).toMatchObject({ allowed: false, reason: 'missing-role' });
  });

  it('refuses a member with no admin_role, even holding members.roles admin at pro tier', () => {
    expect(checkAccess(page, 'pro', ['admin'], true, null)).toMatchObject({ allowed: false, reason: 'missing-role' });
  });

  it('refuses when the caller passes no admin role at all (fail closed)', () => {
    expect(checkAccess(page, 'pro', ['admin'], true).allowed).toBe(false);
  });

  it('refuses an unauthenticated request, whatever admin role is claimed', () => {
    expect(at(page, 'founder', MEMBER, false)).toMatchObject({ allowed: false, reason: 'unauthenticated' });
  });
});

describe('admin support stays out of everything else', () => {
  it.each([
    '/admin',
    '/admin/monitoring',
    '/admin/security',
    '/admin/beta-testers',
    '/admin/marketing-roadmap/anything',
    '/admin/income-model-export',
    '/founder',
    '/founder/pipeline',
    '/api/founder/contacts',
  ])('%s', (p) => {
    expect(at(p, 'admin_support').allowed).toBe(false);
  });

  it('the general /admin rule is unchanged', () => {
    const general = ACCESS_RULES.find((r) => r.prefix === '/admin');
    expect(general).toMatchObject({ minTier: 'pro', rolesAnyOf: ['admin'] });
    expect(general?.adminRolesAnyOf).toBeUndefined();
  });
});

describe('the proxy passes the verified admin role', () => {
  it('proxy.ts hands verified.adminRole to checkAccess', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../../proxy.ts'), 'utf8');
    expect(src).toMatch(/checkAccess\(pathname, tier, roles, authed, verified\.adminRole \?\? null\)/);
  });

  it('the session authority reads admin_role from the same verified row', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ member_id: 'm1', tier: 'free', roles: ['member'], admin_role: 'admin_support' }] });
    const a = await resolveSessionCredentialAuthority([{ source: 'cookie', presented: true, value: 'tok' }]);
    expect(a).toEqual({ ok: true, memberId: 'm1', tier: 'free', roles: ['member'], adminRole: 'admin_support' });
    expect(String(mockQuery.mock.calls[0][0])).toMatch(/m\.admin_role[\s\S]*FROM auth_sessions s[\s\S]*revoked = FALSE[\s\S]*expires_at > NOW\(\)/);
  });

  it('a missing admin_role is null, never a guess', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ member_id: 'm2', tier: 'free', roles: ['member'], admin_role: null }] });
    const a = await resolveSessionCredentialAuthority([{ source: 'cookie', presented: true, value: 'tok2' }]);
    expect(a).toMatchObject({ ok: true, adminRole: null });
  });
});
