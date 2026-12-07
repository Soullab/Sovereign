import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';

const FOUNDER = 'f0f0f0f0-f0f0-4f0f-8f0f-f0f0f0f0f0f0';
const ADMIN = 'a0a0a0a0-a0a0-4a0a-8a0a-a0a0a0a0a0a0';
const TESTER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const ADMIN_PW = 'shared-admin-secret';

type QueryResult = { rows: any[] };
const mockQuery = jest.fn<(sql: string, params?: unknown[]) => Promise<QueryResult>>();

jest.mock('@/lib/db/postgres', () => ({
  __esModule: true,
  query: (sql: string, params?: unknown[]) => mockQuery(sql, params),
  default: { query: (sql: string, params?: unknown[]) => mockQuery(sql, params) },
}));

import { GET } from '../route';
import { POST as lookup } from '../lookup/route';
import { POST as grant } from '../grant/route';

const SESSIONS: Record<string, { id: string; admin_role: string }> = {
  'founder-session': { id: FOUNDER, admin_role: 'founder' },
  'admin-session': { id: ADMIN, admin_role: 'operations' },
};
const MEMBERS = [
  { id: TESTER, username: 'tester-one', email: 'Tester.One@Example.test' },
  { id: OTHER, username: 'other', email: 'tester.one@example.test.au' },
  { id: FOUNDER, username: 'founder', email: 'founder@example.test' },
];
let events: { member_id: string; action: string; actor_member_id: string; reason: string | null }[];
let failEvents: boolean;

function req(path: string, opts: { session?: string; password?: string; body?: unknown } = {}): NextRequest {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (opts.session) headers['x-session-token'] = opts.session;
  if (opts.password) headers['x-admin-password'] = opts.password;
  return new NextRequest(`http://localhost/api/admin/beta-testers/astrology${path}`, {
    method: opts.body === undefined ? 'GET' : 'POST',
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
}

beforeEach(() => {
  process.env.LABTOOLS_ADMIN_PASSWORD = ADMIN_PW;
  process.env.ASTRO_PRO_FOUNDER_MEMBER_ID = FOUNDER;
  events = [];
  failEvents = false;
  mockQuery.mockReset();
  mockQuery.mockImplementation(async (sql, params = []) => {
    if (sql.includes('INSERT INTO admin_access_log')) return { rows: [] };
    if (sql.includes('FROM auth_sessions') || sql.includes('JOIN auth_sessions')) {
      const s = SESSIONS[params[0] as string];
      return { rows: s ? [s] : [] };
    }
    if (sql.includes('astro_pro_tester_grant_events')) {
      if (failEvents) throw new Error('db down');
      if (sql.includes('INSERT')) {
        events.push({ member_id: params[0] as string, action: params[1] as string, actor_member_id: params[2] as string, reason: params[3] as string | null });
        return { rows: [] };
      }
      if (sql.includes('DISTINCT ON')) {
        const latest = new Map<string, any>();
        events.forEach((e) => latest.set(e.member_id, e));
        return {
          rows: [...latest.values()].map((e) => ({
            member_id: e.member_id,
            username: MEMBERS.find((m) => m.id === e.member_id)?.username ?? null,
            action: e.action,
            occurred_at: new Date('2026-12-07T10:00:00Z'),
          })),
        };
      }
      const mine = events.filter((e) => e.member_id === params[0]);
      return { rows: mine.length ? [{ action: mine[mine.length - 1].action }] : [] };
    }
    if (sql.includes('lower(btrim(email))')) {
      return { rows: MEMBERS.filter((m) => m.email.trim().toLowerCase() === params[0]).map((m) => ({ id: m.id, username: m.username })) };
    }
    if (sql.includes('SELECT username FROM members WHERE id')) {
      const m = MEMBERS.find((x) => x.id === params[0]);
      return { rows: m ? [{ username: m.username }] : [] };
    }
    return { rows: [] };
  });
});

const body = (o: object) => ({ session: 'founder-session', body: o });

describe('astrology tester admin: who may do what', () => {
  it('refuses a caller who is not an admin, on every endpoint', async () => {
    expect((await GET(req(''))).status).toBe(401);
    expect((await lookup(req('/lookup', { body: { email: 'a@b.c' } }))).status).toBe(401);
    expect((await grant(req('/grant', { body: { memberId: TESTER, action: 'grant', reason: 'x' } }))).status).toBe(401);
    expect((await GET(req('', { session: 'unknown-session' }))).status).toBe(401);
  });

  it('lets an admin who is not the founder read, but not look up or write', async () => {
    const read = await GET(req('', { session: 'admin-session' }));
    expect(read.status).toBe(200);
    expect((await read.json()).canManage).toBe(false);
    expect((await lookup(req('/lookup', { session: 'admin-session', body: { email: 'tester.one@example.test' } }))).status).toBe(403);
    expect((await grant(req('/grant', { session: 'admin-session', body: { memberId: TESTER, action: 'grant', reason: 'x' } }))).status).toBe(403);
    expect(events).toHaveLength(0);
  });

  it('does not treat the shared admin password as the founder', async () => {
    expect((await GET(req('', { password: ADMIN_PW }))).status).toBe(200);
    expect((await lookup(req('/lookup', { password: ADMIN_PW, body: { email: 'x@y.z' } }))).status).toBe(403);
    expect((await grant(req('/grant', { password: ADMIN_PW, body: { memberId: TESTER, action: 'grant', reason: 'x' } }))).status).toBe(403);
  });

  it('fails closed when the founder id is unset or not a UUID', async () => {
    for (const bad of [undefined, 'not-a-uuid', '']) {
      if (bad === undefined) delete process.env.ASTRO_PRO_FOUNDER_MEMBER_ID;
      else process.env.ASTRO_PRO_FOUNDER_MEMBER_ID = bad;
      expect((await lookup(req('/lookup', body({ email: 'tester.one@example.test' })))).status).toBe(403);
      expect((await grant(req('/grant', body({ memberId: TESTER, action: 'grant', reason: 'x' })))).status).toBe(403);
    }
    expect(events).toHaveLength(0);
  });

  it('says whether tester access is switched on, from the same deploy settings', async () => {
    process.env.ASTRO_PRO_PREVIEW_ENABLED = 'true';
    process.env.ASTRO_PRO_ACCESS_PHASE = 'tester-grant';
    expect((await (await GET(req('', { session: 'admin-session' }))).json()).testerAccessOn).toBe(true);
    process.env.ASTRO_PRO_ACCESS_PHASE = 'founder-only';
    expect((await (await GET(req('', { session: 'admin-session' }))).json()).testerAccessOn).toBe(false);
    delete process.env.ASTRO_PRO_PREVIEW_ENABLED;
    delete process.env.ASTRO_PRO_ACCESS_PHASE;
    expect((await (await GET(req('', { session: 'admin-session' }))).json()).testerAccessOn).toBe(false);
  });

  it('tells the founder they can manage', async () => {
    const res = await GET(req('', { session: 'founder-session' }));
    expect(res.status).toBe(200);
    expect((await res.json()).canManage).toBe(true);
  });
});

describe('lookup', () => {
  it('finds one member by exact email, ignoring case and spaces, and returns only id and username', async () => {
    const res = await lookup(req('/lookup', body({ email: '  TESTER.one@EXAMPLE.test ' })));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ found: true, memberId: TESTER, username: 'tester-one' });
  });

  it('does not match partially', async () => {
    for (const email of ['tester.one', 'tester.one@example', 'one@example.test', '%', 'tester.one@example.te']) {
      const res = await lookup(req('/lookup', body({ email })));
      expect(await res.json()).toEqual({ found: false });
    }
  });

  it('returns found:false for an unknown email', async () => {
    const res = await lookup(req('/lookup', body({ email: 'nobody@example.test' })));
    expect(await res.json()).toEqual({ found: false });
  });

  it('rejects a missing email and fails closed on a database error', async () => {
    expect((await lookup(req('/lookup', body({})))).status).toBe(400);
    expect((await lookup(req('/lookup', body({ email: '   ' })))).status).toBe(400);
    mockQuery.mockImplementation(async (sql, params = []) => {
      if (sql.includes('JOIN auth_sessions')) return { rows: [SESSIONS[params[0] as string]] };
      if (sql.includes('admin_access_log')) return { rows: [] };
      throw new Error('db down');
    });
    const res = await lookup(req('/lookup', body({ email: 'a@b.c' })));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Database error' });
  });
});

describe('grant and revoke', () => {
  it('records a grant with the founder as actor, then lists it', async () => {
    const res = await grant(req('/grant', body({ memberId: TESTER, action: 'grant', reason: 'Round one tester' })));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, changed: true, state: 'open' });
    expect(events).toEqual([{ member_id: TESTER, action: 'grant', actor_member_id: FOUNDER, reason: 'Round one tester' }]);
    const list = await (await GET(req('', { session: 'admin-session' }))).json();
    expect(list.standings).toEqual([
      { username: 'tester-one', action: 'grant', occurredAt: '2026-12-07T10:00:00.000Z' },
    ]);
    const founderList = await (await GET(req('', { session: 'founder-session' }))).json();
    expect(founderList.standings).toEqual([
      { memberId: TESTER, username: 'tester-one', action: 'grant', occurredAt: '2026-12-07T10:00:00.000Z' },
    ]);
  });

  it('accepts only JSON on lookup and grant, and writes nothing otherwise', async () => {
    for (const [path, handler, payload] of [
      ['/lookup', lookup, { email: 'tester.one@example.test' }],
      ['/grant', grant, { memberId: TESTER, action: 'grant', reason: 'x' }],
    ] as const) {
      const r = new NextRequest(`http://localhost/api/admin/beta-testers/astrology${path}`, {
        method: 'POST',
        headers: { 'content-type': 'text/plain', 'x-session-token': 'founder-session' },
        body: JSON.stringify(payload),
      });
      expect((await handler(r)).status).toBe(415);
    }
    expect(events).toHaveLength(0);
  });

  it('writes nothing for a duplicate grant and says it is already open', async () => {
    await grant(req('/grant', body({ memberId: TESTER, action: 'grant', reason: 'first' })));
    const res = await grant(req('/grant', body({ memberId: TESTER, action: 'grant', reason: 'again' })));
    expect(await res.json()).toMatchObject({ ok: true, changed: false, message: 'Already open' });
    expect(events).toHaveLength(1);
  });

  it('revokes an open grant, and a second revoke is a no-op', async () => {
    await grant(req('/grant', body({ memberId: TESTER, action: 'grant', reason: 'first' })));
    const res = await grant(req('/grant', body({ memberId: TESTER, action: 'revoke', reason: 'Finished' })));
    expect(await res.json()).toMatchObject({ ok: true, changed: true, state: 'closed' });
    expect(events[1]).toEqual({ member_id: TESTER, action: 'revoke', actor_member_id: FOUNDER, reason: 'Finished' });
    const again = await grant(req('/grant', body({ memberId: TESTER, action: 'revoke', reason: 'again' })));
    expect(await again.json()).toMatchObject({ changed: false, message: 'Already closed' });
    expect(events).toHaveLength(2);
  });

  it('does not write a revoke for someone who never had access', async () => {
    const res = await grant(req('/grant', body({ memberId: OTHER, action: 'revoke', reason: 'x' })));
    expect(await res.json()).toMatchObject({ changed: false, message: 'Already closed' });
    expect(events).toHaveLength(0);
  });

  it('refuses the founder own id, malformed ids, a missing reason and a bad action', async () => {
    const cases = [
      { memberId: FOUNDER, action: 'grant', reason: 'x' },
      { memberId: 'nope', action: 'grant', reason: 'x' },
      { memberId: TESTER, action: 'grant', reason: '   ' },
      { memberId: TESTER, action: 'grant' },
      { memberId: TESTER, action: 'delete', reason: 'x' },
      { memberId: TESTER, action: 'grant', reason: 'x'.repeat(501) },
    ];
    for (const c of cases) expect((await grant(req('/grant', body(c)))).status).toBe(400);
    expect(events).toHaveLength(0);
  });

  it('answers 404 for a well-formed id that is no member', async () => {
    const res = await grant(req('/grant', body({ memberId: '33333333-3333-4333-8333-333333333333', action: 'grant', reason: 'x' })));
    expect(res.status).toBe(404);
    expect(events).toHaveLength(0);
  });

  it('fails closed on a database error and writes nothing', async () => {
    failEvents = true;
    const res = await grant(req('/grant', body({ memberId: TESTER, action: 'grant', reason: 'x' })));
    expect(res.status).toBe(500);
    expect(events).toHaveLength(0);
    const read = await GET(req('', { session: 'admin-session' }));
    expect(read.status).toBe(500);
  });
});

describe('admin page wiring', () => {
  const root = process.cwd();
  const section = fs.readFileSync(path.join(root, 'app/admin/beta-testers/AstrologyTesters.tsx'), 'utf8');
  const page = fs.readFileSync(path.join(root, 'app/admin/beta-testers/page.tsx'), 'utf8');

  it('is on the Beta Testers page and sends requests through adminFetch', () => {
    expect(page).toContain('<AstrologyTesters />');
    expect(section).toContain('Astrology Studio testers');
    expect(section).toContain("adminFetch('/api/admin/beta-testers/astrology");
    expect(section).not.toMatch(/\bfetch\(/);
  });

  it('shows the controls to the founder only, with confirm steps and 16px phone fields', () => {
    expect(section).toContain('{canManage && (');
    expect(section).toContain('Open Astrology Studio for');
    expect(section).toContain('Yes, close access');
    expect(section).toContain('text-base');
  });
});
