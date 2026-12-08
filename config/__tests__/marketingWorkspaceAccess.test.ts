/**
 * Marketing workspace pages admitted at the proxy by verified admin_role
 * (founder ruling 2026-12-05, Soullab/Sovereign#2422).
 *
 * Exactly three pages carry `adminRolesAnyOf`. On them the verified members.admin_role decides;
 * tier and members.roles are not consulted. Everywhere else under /admin, /founder and
 * /api/founder, the existing `admin` role rule is unchanged, so "admin support" stays out.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import fs from 'node:fs';
import path from 'node:path';

const mockQuery = jest.fn<(...a: unknown[]) => Promise<{ rows: unknown[] }>>();
jest.mock('@/lib/db/postgres', () => ({ __esModule: true, query: (...a: unknown[]) => mockQuery(...a) }));

// Team orientation API (founder ruling 2026-12-06, "Yes, workspace"). Its storage is stubbed so
// these tests reach only the real admin auth; the route's own tests cover its behaviour.
const mockOrientationWrite = jest.fn<(...a: unknown[]) => Promise<unknown>>();
jest.mock('@/lib/marketing/teamOrientationState', () => ({
  __esModule: true,
  readOrientation: async () => ({ where: null, invitations: [], questions: [] }),
  readRoster: async () => [],
  collectWorkspaceRecords: async () => [],
  saveWhere: (...a: unknown[]) => mockOrientationWrite('where', ...a),
  createInvitation: (...a: unknown[]) => mockOrientationWrite('invite', ...a),
  respondToInvitation: (...a: unknown[]) => mockOrientationWrite('respond', ...a),
  createQuestion: (...a: unknown[]) => mockOrientationWrite('question', ...a),
  answerQuestion: (...a: unknown[]) => mockOrientationWrite('answer', ...a),
}));

import { ACCESS_RULES, checkAccess, type Role, type Tier } from '@/config/accessMatrix';
import { MARKETING_WORKSPACE_ROLES } from '@/lib/admin/marketingWorkspaceRoles';
import { TEAM_LIBRARY_READERS } from '@/lib/teamLibrary/readers';
import { resolveSessionCredentialAuthority } from '@/lib/auth/sessionCredentialAuthority';
import { NextRequest } from 'next/server';
import { GET as orientationGET, POST as orientationPOST } from '@/app/api/admin/marketing-roadmap/orientation/route';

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

describe('the team orientation API (/api/admin/marketing-roadmap/orientation)', () => {
  const URL_ = 'http://localhost/api/admin/marketing-roadmap/orientation';
  const ID = '11111111-1111-4111-8111-111111111111';
  const FOUNDER_ONLY = [
    { action: 'where', lines: ['One line'], expectedVersion: null },
    { action: 'invite', addressedTo: ID, title: 'Try it', steps: ['Open it'], estimate: 'About 5 minutes' },
    { action: 'answer', id: ID, answer: 'Yes.', saveAsRecord: false, expectedVersion: 'v1' },
  ];
  const ANYONE = [{ action: 'ask', question: 'What is next?' }, { action: 'question', text: 'Where is the calendar?' }];

  const req = (body?: unknown, token: string | null = 'tok') =>
    new NextRequest(URL_, {
      method: body === undefined ? 'GET' : 'POST',
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      headers: token ? { 'x-session-token': token } : {},
    });

  /** A verified session whose member holds this admin_role (null: signed in, no admin role). */
  function sessionAs(adminRole: string | null) {
    mockQuery.mockImplementation(async (sql: unknown) =>
      String(sql).includes('FROM members m') && adminRole ? { rows: [{ id: `m-${adminRole}`, admin_role: adminRole }] } : { rows: [] },
    );
  }

  beforeEach(() => {
    mockQuery.mockReset();
    mockOrientationWrite.mockReset();
    mockOrientationWrite.mockResolvedValue({ ok: true, value: {} });
    delete process.env.LABTOOLS_ADMIN_PASSWORD;
  });

  it('refuses an unauthenticated request, for reading and every action', async () => {
    sessionAs(null);
    expect((await orientationGET(req(undefined, null))).status).toBe(401);
    for (const body of [...FOUNDER_ONLY, ...ANYONE]) expect((await orientationPOST(req(body, null))).status).toBe(401);
    expect(mockOrientationWrite).not.toHaveBeenCalled();
  });

  it.each(['tester', 'practitioner_admin', null])('refuses a non-workspace session (admin_role %s)', async (role) => {
    sessionAs(role);
    expect((await orientationGET(req())).status).toBe(401);
    for (const body of [...FOUNDER_ONLY, ...ANYONE]) expect((await orientationPOST(req(body))).status).toBe(401);
    expect(mockOrientationWrite).not.toHaveBeenCalled();
  });

  it.each(['admin_support', 'cto', 'operations', 'founder'])('admits workspace role %s to read, ask and raise a question', async (role) => {
    sessionAs(role);
    expect((await orientationGET(req())).status).toBe(200);
    for (const body of ANYONE) expect((await orientationPOST(req(body))).status).toBe(200);
  });

  it.each(['admin_support', 'cto', 'operations'])('only the founder writes O2, offers invitations or answers O5 (refuses %s)', async (role) => {
    sessionAs(role);
    for (const body of FOUNDER_ONLY) expect((await orientationPOST(req(body))).status).toBe(403);
    expect(mockOrientationWrite).not.toHaveBeenCalled();
  });

  it('the founder can write O2, offer an invitation and answer O5', async () => {
    sessionAs('founder');
    for (const body of FOUNDER_ONLY) expect((await orientationPOST(req(body))).status).toBe(200);
    expect(mockOrientationWrite.mock.calls.map((c) => c[0])).toEqual(['where', 'invite', 'answer']);
  });
});
