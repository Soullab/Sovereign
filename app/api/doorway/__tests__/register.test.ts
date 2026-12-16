/**
 * STUDIO-A-LA-CARTE-01 Phase 3 — the doorway redemption API. The invitation is the gate, enforced here.
 * It redeems for the SIGNED-IN member; it creates no account.
 */
const query = jest.fn();
const txQuery = jest.fn();
jest.mock('@/lib/db/postgres', () => ({
  query: (...a: unknown[]) => query(...a),
  transaction: async (cb: (tx: { query: typeof txQuery }) => unknown) => cb({ query: txQuery }),
}));
let mockSessionMember: string | null = 'm1';
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: async () => mockSessionMember }));
const createSession = jest.fn();
jest.mock('@/lib/auth/serverSessions', () => ({
  createSession: (...a: unknown[]) => createSession(...a),
  setSessionCookie: jest.fn(),
  setAccessCookies: jest.fn(),
}));
jest.mock('@/lib/auth/rateLimiter', () => ({
  checkRateLimit: async () => ({ allowed: true, remainingAttempts: 5, blockedUntil: null, retryAfterSeconds: null }),
  getClientIP: () => '127.0.0.1',
  buildRateLimitHeaders: () => ({}),
}));
const logAuthEvent = jest.fn();
jest.mock('@/lib/security/authAudit', () => ({ logAuthEvent: (...a: unknown[]) => logAuthEvent(...a) }));

import { NextRequest } from 'next/server';
import { POST as register } from '@/app/api/doorway/register/route';
import { POST as check } from '@/app/api/doorway/check/route';
import { hashInvitedEmail } from '@/lib/studios/doorwayInvitations';

const post = (url: string, body: unknown) =>
  new NextRequest(`https://writer.soullab.life${url}`, { method: 'POST', body: JSON.stringify(body) });
const good = { studio: 'writer', code: 'WRITER-7KQ2-M9XD-4HTP' };
let memberEmail: string | null = 'ada@example.com';

const saved = process.env.STUDIO_DOORWAYS_ENABLED;
beforeEach(() => {
  jest.resetAllMocks();
  process.env.STUDIO_DOORWAYS_ENABLED = 'true';
  mockSessionMember = 'm1';
  memberEmail = 'ada@example.com';
  query.mockImplementation(async (sql: string) =>
    String(sql).includes('FROM members WHERE id = $1')
      ? { rows: [{ id: 'm1', email: memberEmail, onboarded: true }] }
      : { rows: [] });
  createSession.mockResolvedValue({ sessionToken: 't', expiresAt: new Date(Date.now() + 1e6) });
});
afterAll(() => {
  if (saved === undefined) delete process.env.STUDIO_DOORWAYS_ENABLED;
  else process.env.STUDIO_DOORWAYS_ENABLED = saved;
});

it('⭐ switch off: both routes 404 and touch nothing', async () => {
  delete process.env.STUDIO_DOORWAYS_ENABLED;
  expect((await register(post('/api/doorway/register', good))).status).toBe(404);
  expect((await check(post('/api/doorway/check', good))).status).toBe(404);
  expect(query).not.toHaveBeenCalled();
  expect(txQuery).not.toHaveBeenCalled();
});

it('⭐ a code that does not claim refuses with 403 and creates no member', async () => {
  txQuery.mockImplementation(async (sql: string) => (sql.includes('UPDATE studio_doorway_invitations') ? { rows: [] } : { rows: [] }));
  const res = await register(post('/api/doorway/register', good));
  expect(res.status).toBe(403);
  expect(txQuery.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO members'))).toBe(false);
  expect(createSession).not.toHaveBeenCalled();
});

it('the claim is scoped to this studio and the hashed code, never the raw code', async () => {
  txQuery.mockResolvedValue({ rows: [] });
  await register(post('/api/doorway/register', good));
  const [, params] = txQuery.mock.calls[0];
  expect(params[1]).toBe('writer');
  expect(params[0]).toMatch(/^[0-9a-f]{64}$/);
  expect(JSON.stringify(txQuery.mock.calls)).not.toContain('7KQ2');
});

it('⭐ the claim is bound to the SIGNED-IN member\'s email (hash only), never to one the request names', async () => {
  memberEmail = ' Ada@Example.com ';
  txQuery.mockResolvedValue({ rows: [] });
  await register(post('/api/doorway/register', { ...good, email: 'someone.else@example.com' }));
  const [sql, params] = txQuery.mock.calls[0];
  expect(String(sql)).toContain('email_sha256 = $3');
  expect(params[2]).toBe(hashInvitedEmail('ada@example.com'));
  expect(params[2]).not.toBe(hashInvitedEmail('someone.else@example.com'));
  expect(JSON.stringify(txQuery.mock.calls)).not.toContain('ada@example.com');
});

it('a code that was sent to a different email is refused, says why, and changes nothing', async () => {
  memberEmail = 'someone.else@example.com';
  txQuery.mockImplementation(async (_sql: string, p: unknown[]) =>
    String(_sql).includes('UPDATE studio_doorway_invitations') && p[2] === hashInvitedEmail('ada@example.com')
      ? { rows: [{ id: 7 }] } : { rows: [] });
  const res = await register(post('/api/doorway/register', good));
  expect(res.status).toBe(403);
  expect((await res.json()).error).toMatch(/email address your invitation was sent to/);
  expect(txQuery.mock.calls.some(([sql]) => String(sql).includes('studio_doorway_redemptions'))).toBe(false);
});

it('an unknown studio is refused before any lookup', async () => {
  const res = await register(post('/api/doorway/register', { ...good, studio: 'maia' }));
  expect(res.status).toBe(403);
  expect(query).not.toHaveBeenCalled();
});

it('⭐ no session: 401 SIGN_IN_REQUIRED, nothing claimed, nothing created', async () => {
  mockSessionMember = null;
  const res = await register(post('/api/doorway/register', good));
  expect(res.status).toBe(401);
  expect((await res.json()).code).toBe('SIGN_IN_REQUIRED');
  expect(txQuery).not.toHaveBeenCalled();
  expect(createSession).not.toHaveBeenCalled();
});

it('a signed-in member with no email on record is refused and nothing is claimed', async () => {
  memberEmail = null;
  const res = await register(post('/api/doorway/register', good));
  expect(res.status).toBe(403);
  expect((await res.json()).code).toBe('MEMBER_EMAIL_REQUIRED');
  expect(txQuery).not.toHaveBeenCalled();
});

it('it never creates an account, whatever the body offers (name, email, password, proof)', async () => {
  txQuery.mockImplementation(async (sql: string) => (sql.includes('UPDATE studio_doorway_invitations') ? { rows: [{ id: 7 }] } : { rows: [] }));
  const res = await register(post('/api/doorway/register', {
    ...good, name: 'Mallory', email: 'victim@example.com', password: 'longenough', registrationProof: 'p'.repeat(48),
  }));
  expect(res.status).toBe(200);
  expect(txQuery.mock.calls.some(([sql]) => /INSERT INTO members/.test(String(sql)))).toBe(false);
  expect(txQuery.mock.calls.some(([sql]) => /UPDATE members/.test(String(sql)))).toBe(false);
  expect(createSession).not.toHaveBeenCalled();
});

it('a good code redeems for the signed-in member, records the door, and sends them to the Studio', async () => {
  txQuery.mockImplementation(async (sql: string) => (sql.includes('UPDATE studio_doorway_invitations') ? { rows: [{ id: 7 }] } : { rows: [] }));
  const res = await register(post('/api/doorway/register', good));
  expect(res.status).toBe(200);
  const body = await res.json();
  expect(body.next).toBe('/writers-studio');
  expect(body.signedIn).toBe(true);
  expect(body.session).toBeUndefined();
  expect(txQuery.mock.calls.some(([sql, p]) => String(sql).includes('studio_doorway_redemptions') && p[0] === 7 && p[1] === 'm1' && p[2] === 'writer')).toBe(true);
  expect(createSession).not.toHaveBeenCalled();
  expect(logAuthEvent).toHaveBeenCalledWith(expect.objectContaining({ action: 'register_success', memberId: 'm1' }), expect.anything());
});

it('⭐ an allowlisted College Essay path survives redemption', async () => {
  txQuery.mockImplementation(async (sql: string) => {
    if (sql.includes('UPDATE studio_doorway_invitations')) return { rows: [{ id: 7 }] };
    return { rows: [] };
  });
  const res = await register(post('/api/doorway/register', { ...good, path: 'college-essay' }));
  expect(res.status).toBe(200);
  expect((await res.json()).next).toBe('/writers-studio?path=college-essay');
});

it('NEGATIVE: an unknown or cross-Studio path is ignored, never used as a return URL', async () => {
  txQuery.mockImplementation(async (sql: string) => {
    if (sql.includes('UPDATE studio_doorway_invitations')) return { rows: [{ id: 7 }] };
    return { rows: [] };
  });
  const bad = await register(post('/api/doorway/register', { ...good, path: 'https://evil.example/' }));
  expect((await bad.json()).next).toBe('/writers-studio');

  const sound = await register(post('/api/doorway/register', { ...good, studio: 'sound', path: 'college-essay' }));
  expect((await sound.json()).next).toBe('/listen');
});

it('check answers only { valid } and never takes a use', async () => {
  query.mockResolvedValue({ rows: [{ ok: 1 }] });
  const res = await check(post('/api/doorway/check', { studio: 'writer', code: good.code }));
  expect(await res.json()).toEqual({ valid: true });
  expect(String(query.mock.calls[0][0])).toMatch(/^\s*SELECT/);
});

describe('an invitation that carries a Writer\'s Studio beta grant (founder choice 2026-11-13)', () => {
  const until = new Date('2027-11-13T23:59:59Z');
  const claimWith = (row: Record<string, unknown>) =>
    txQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('UPDATE studio_doorway_invitations')) return { rows: [{ id: 7, ...row }] };
      if (sql.includes('SELECT admin_role FROM members WHERE id = $1 FOR UPDATE')) return { rows: [{ admin_role: 'founder' }] };
        return { rows: [] };
    });

  it('⭐ writes the dated grant in the same transaction, attributed to the issuer, and reports its end date', async () => {
    claimWith({ beta_grant_until: until, beta_grant_cohort: 'beta-2026', issuer_member_id: 'f1' });
    const res = await register(post('/api/doorway/register', good));
    expect(res.status).toBe(200);
    const grant = txQuery.mock.calls.find(([sql]) => String(sql).includes('INSERT INTO writers_studio_beta_grant_events'));
    expect(grant).toBeDefined();
    expect(grant![1]).toEqual(['m1', until, 'beta-2026', 'f1', 'Studio doorway invitation #7']);
    expect((await res.json()).betaGrantUntil).toBe(until.toISOString());
  });

  it.each(['operations', null])('NEGATIVE: beta-only invitation refuses current issuer role %s', async (role) => {
    txQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('UPDATE studio_doorway_invitations')) {
        return { rows: [{ id: 7, beta_grant_until: until, beta_grant_cohort: 'beta-2026', issuer_member_id: 'f1', grants_writers_studio: false }] };
      }
      if (sql.includes('SELECT admin_role FROM members WHERE id = $1 FOR UPDATE')) {
        return { rows: role === null ? [] : [{ admin_role: role }] };
      }
        return { rows: [] };
    });
    const res = await register(post('/api/doorway/register', good));
    expect(res.status).toBe(403);
    expect(txQuery.mock.calls.some(([sql]) => String(sql).includes('SELECT admin_role FROM members WHERE id = $1 FOR UPDATE'))).toBe(true);
    expect(txQuery.mock.calls.some(([sql]) => String(sql).includes('studio_doorway_redemptions'))).toBe(false);
    expect(txQuery.mock.calls.some(([sql]) => String(sql).includes('writers_studio_beta_grant_events'))).toBe(false);
    expect(createSession).not.toHaveBeenCalled();
  });

  it('NEGATIVE: beta-only invitation with missing issuer refuses before anything is recorded', async () => {
    claimWith({ beta_grant_until: until, beta_grant_cohort: null, issuer_member_id: null, grants_writers_studio: false });
    const res = await register(post('/api/doorway/register', good));
    expect(res.status).toBe(403);
    expect(txQuery.mock.calls.some(([sql]) => String(sql).includes('studio_doorway_redemptions'))).toBe(false);
    expect(createSession).not.toHaveBeenCalled();
  });

  it('an invitation without a grant writes none', async () => {
    claimWith({ beta_grant_until: null, beta_grant_cohort: null, issuer_member_id: null });
    const res = await register(post('/api/doorway/register', good));
    expect(res.status).toBe(200);
    expect(txQuery.mock.calls.some(([sql]) => String(sql).includes('writers_studio_beta_grant_events'))).toBe(false);
    expect((await res.json()).betaGrantUntil).toBeNull();
  });

  it('⭐ only Writer\'s Studio invitations can carry it (another studio never writes a Writer grant)', async () => {
    claimWith({ beta_grant_until: until, beta_grant_cohort: null, issuer_member_id: 'f1' });
    await register(post('/api/doorway/register', { ...good, studio: 'sound' }));
    expect(txQuery.mock.calls.some(([sql]) => String(sql).includes('writers_studio_beta_grant_events'))).toBe(false);
  });

  it('the claim refuses an invitation whose grant date has already passed', async () => {
    txQuery.mockResolvedValue({ rows: [] });
    await register(post('/api/doorway/register', good));
    expect(String(txQuery.mock.calls[0][0])).toContain('beta_grant_until IS NULL OR beta_grant_until > now()');
  });
});


describe('an invitation that carries Writer\'s Studio access (ledger #1938, 2026-11-13)', () => {
  const ISSUER = '11111111-1111-4111-8111-111111111111';
  function tx(claim: Record<string, unknown>) {
    txQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('UPDATE studio_doorway_invitations')) return { rows: [{ id: 7, beta_grant_until: null, ...claim }] };
        if (sql.includes('SELECT admin_role FROM members WHERE id = $1 FOR UPDATE')) return { rows: [{ admin_role: 'founder' }] };
      if (sql.includes('SELECT id, name, username, email, tier, roles, admin_role')) return { rows: [{ id: 'm1', name: 'Ada', username: 'ada', email: 'ada@example.com', tier: 'free', roles: ['member'], admin_role: null }] };
      if (sql.includes('INSERT INTO ops_contacts')) return { rows: [{ id: 'c1' }] };
      return { rows: [] };
    });
  }
  const sqls = () => txQuery.mock.calls.map(([s]) => String(s));

  it('⭐ adds the signed-in member to the Writer\'s Studio roster and audits it as the issuer, in the redemption transaction', async () => {
    tx({ issuer_member_id: ISSUER, grants_writers_studio: true });
    const res = await register(post('/api/doorway/register', good));
    expect(res.status).toBe(200);
    const all = sqls();
    const member = all.findIndex(s => s.includes('studio_doorway_redemptions'));
    const roster = all.findIndex(s => s.includes('INSERT INTO ops_contacts'));
    const audit = all.findIndex(s => s.includes('INSERT INTO audit_logs'));
    expect(member).toBeGreaterThanOrEqual(0);
    expect(roster).toBeGreaterThan(member);
    expect(audit).toBeGreaterThan(roster);
    expect(all[roster]).toContain('"writers_studio_beta": true');
    const auditParams = txQuery.mock.calls[audit][1] as unknown[];
    expect(auditParams[0]).toBe(ISSUER);          // actor = the founder/CTO who issued it
    expect(auditParams[2]).toBe('m1');            // target = the new member
  });

  it('NEGATIVE: an ordinary invitation adds no roster row and no audit record', async () => {
    tx({ issuer_member_id: null, grants_writers_studio: false });
    const res = await register(post('/api/doorway/register', good));
    expect(res.status).toBe(200);
    expect(sqls().some(s => s.includes('INSERT INTO ops_contacts'))).toBe(false);
    expect(sqls().some(s => s.includes('INSERT INTO audit_logs'))).toBe(false);
  });

  it('NEGATIVE: a studio-access invitation without an issuer refuses and records nothing', async () => {
    tx({ issuer_member_id: null, grants_writers_studio: true });
    const res = await register(post('/api/doorway/register', good));
    expect(res.status).toBe(403);
    expect(sqls().some(s => s.includes('INSERT INTO ops_contacts'))).toBe(false);
    expect(createSession).not.toHaveBeenCalled();
  });

  it('NEGATIVE: a previously authorized issuer cannot confer access after losing founder/CTO authority', async () => {
    txQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('UPDATE studio_doorway_invitations')) return { rows: [{ id: 7, beta_grant_until: null, issuer_member_id: ISSUER, grants_writers_studio: true }] };
        if (sql.includes('SELECT admin_role FROM members WHERE id = $1 FOR UPDATE')) return { rows: [{ admin_role: 'operations' }] };
      return { rows: [] };
    });
    const res = await register(post('/api/doorway/register', good));
    expect(res.status).toBe(403);
    expect(sqls().some(s => s.includes('INSERT INTO ops_contacts'))).toBe(false);
    expect(sqls().some(s => s.includes('INSERT INTO audit_logs'))).toBe(false);
    expect(createSession).not.toHaveBeenCalled();
  });
});
