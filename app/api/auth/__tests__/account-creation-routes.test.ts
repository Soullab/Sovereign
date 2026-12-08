/**
 * An account is created in one place: register-email, which rests on a one-use proof that the person controls
 * the email it stores. No proof stores nothing; a proof for one email never creates another; an email that
 * already has an account is refused with the generic response. Every other route acts on the signed-in member
 * and creates nothing. Runs against an in-memory stand-in for the tables involved.
 */
import { describe, it, expect, jest, beforeEach, afterAll } from '@jest/globals';
import { NextRequest } from 'next/server';
import { createFakeAuthDb } from '@/lib/auth/__tests__/fakeAuthDb';
import { issueRegistrationProof } from '@/lib/auth/registrationProof';
import { hashInvitedEmail } from '@/lib/studios/doorwayInvitations';

const db = createFakeAuthDb();
const claimParams: unknown[][] = [];
const extraQuery = async (sql: string, params: unknown[] = []) => {
  if (/FROM members WHERE id = \$1/.test(sql) && !sql.includes('FOR UPDATE')) {
    const member = db.members.find((m) => m.id === params[0]);
    return { rows: member ? [{ onboarded: false, ...member }] : [], rowCount: member ? 1 : 0 };
  }
  if (sql.includes('UPDATE studio_doorway_invitations')) claimParams.push(params);
  if (sql.includes('UPDATE studio_doorway_invitations')) return { rows: [{ id: 7 }], rowCount: 1 };
  if (sql.includes('FROM team_invites WHERE token')) {
    return {
      rows: [{ id: 'i1', email: 'ada@example.invalid', invited_by: null, accepted_at: null, expires_at: new Date(Date.now() + 1e8), team_id: 't1', role: 'member' }],
      rowCount: 1,
    };
  }
  return db.query(sql, params);
};

jest.mock('@/lib/db/postgres', () => ({
  query: (sql: string, params?: unknown[]) => extraQuery(sql, params),
  transaction: (fn: (c: { query: typeof extraQuery }) => unknown) => fn({ query: extraQuery }),
}));
jest.mock('@/lib/auth/passwordUtils', () => ({
  ...(jest.requireActual('@/lib/auth/passwordUtils') as Record<string, unknown>),
  hashPassword: async () => 'hashed',
}));
jest.mock('@/lib/auth/serverSessions', () => ({
  createSession: async (o: { memberId: string }) => ({ id: 's1', memberId: o.memberId, sessionToken: 'a'.repeat(64), expiresAt: new Date(Date.now() + 1e8), revoked: false }),
  validateSession: async () => ({ id: 's1', memberId: lastMember(), sessionToken: 'a'.repeat(64), expiresAt: new Date(Date.now() + 1e8), revoked: false }),
  revokeSession: async () => true,
  setSessionCookie: async () => undefined,
  setAccessCookies: async () => undefined,
}));
let mockSessionMember: string | null = null;
jest.mock('@/lib/auth/getMemberFromRequest', () => ({
  getMemberIdFromRequest: async () => mockSessionMember,
}));
jest.mock('@/lib/auth/setSessionCookies', () => ({ setSessionCookies: () => undefined }));
jest.mock('@/lib/security/authAudit', () => ({ logAuthEvent: async () => undefined }));
jest.mock('@/lib/team/teamMembership', () => ({
  resolveTeamIdForInviter: async () => 't1',
  addMemberToTeam: async () => undefined,
  isTeamMember: async () => true,
}));
jest.mock('@/lib/auth/passkeyAdmission', () => ({
  resolveAdmission: async () => ({ kind: 'admit', inviteId: 'inv-1', createdBy: null, inviterUsername: null, inviterName: null }),
  admissionRefusalMessage: () => 'refused',
}));

const lastMember = () => db.members[db.members.length - 1]?.id ?? 'none';

import { POST as registerEmail } from '@/app/api/members/register-email/route';
import { POST as registerPasskey } from '@/app/api/members/register/route';
import { POST as nowWhatRegister } from '@/app/api/now-what/register/route';
import { POST as doorwayRegister } from '@/app/api/doorway/register/route';
import { POST as teamRegister } from '@/app/api/team/invite/[token]/register/route';

const EMAIL = 'ada@example.invalid';
const OTHER = 'someone.else@example.invalid';
const JUNK = 'p'.repeat(48);

async function proofFor(email: string): Promise<string> {
  return (await issueRegistrationProof({ query: db.query }, { challengeId: 'c-1', email })).proof;
}

const json = (url: string, body: Record<string, unknown>, headers: Record<string, string> = {}) =>
  new NextRequest(`http://localhost${url}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost',
      'sec-fetch-site': 'same-origin',
      'x-forwarded-for': '198.51.100.7',
      ...headers,
    },
    body: JSON.stringify(body),
  });

const registerEmailCall = (email: string, proof?: string, headers: Record<string, string> = {}) =>
  registerEmail(json('/api/members/register-email', {
    email, username: 'ada_l', password: 'a-long-password-1', name: 'Ada', registrationProof: proof,
  }, headers));

const saved = { ...process.env };
beforeEach(() => {
  db.reset();
  mockSessionMember = null;
  claimParams.length = 0;
  process.env.STUDIO_DOORWAYS_ENABLED = 'true';
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterAll(() => { process.env = saved; });

describe('POST /api/members/register-email (the one account-creating route)', () => {
  it('refuses without proof: stable 4xx code, no member row, no insert', async () => {
    const res = await registerEmailCall(EMAIL);
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('EMAIL_PROOF_REQUIRED');
    expect(db.memberInserts()).toHaveLength(0);
    expect(db.members).toHaveLength(0);
  });

  it('refuses a proof that does not exist', async () => {
    const res = await registerEmailCall(EMAIL, JUNK);
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('REGISTRATION_PROOF_INVALID');
    expect(db.members).toHaveLength(0);
  });

  it('succeeds with a valid proof for the stored email, stores that email, and spends the proof', async () => {
    const proof = await proofFor(EMAIL);
    const res = await registerEmailCall(EMAIL, proof);
    expect(res.status).toBe(200);
    expect(db.members).toHaveLength(1);
    expect(db.members[0].email).toBe(EMAIL);
    expect([...db.proofs.values()][0].consumed_by_member_id).toBe(db.members[0].id);
    // One use only.
    const again = await registerEmailCall(EMAIL, proof);
    expect(again.status).not.toBe(200);
    expect(db.members).toHaveLength(1);
  });

  it('a proof for another email never creates this one', async () => {
    const proof = await proofFor(OTHER);
    const res = await registerEmailCall(EMAIL, proof);
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('REGISTRATION_PROOF_EMAIL_MISMATCH');
    expect(db.members).toHaveLength(0);
  });

  it('refuses an existing lower(email) with the generic response and creates nothing', async () => {
    db.members.push({ id: 'existing', email: EMAIL.toUpperCase() });
    const proof = await proofFor(EMAIL);
    const res = await registerEmailCall(EMAIL, proof);
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.code).toBe('ACCOUNT_CREATION_REFUSED');
    expect(body.error).toMatch(/sign in/i);
    expect(db.members).toHaveLength(1);
    expect(db.members[0].id).toBe('existing');
    // The proof is not spent by a refused creation.
    expect([...db.proofs.values()][0].consumed_at).toBeNull();
  });

  it('answers the duplicate with the same keys as a proof refusal', async () => {
    const refused = await (await registerEmailCall(EMAIL)).json();
    db.members.push({ id: 'existing', email: EMAIL });
    const duplicate = await (await registerEmailCall(EMAIL, await proofFor(EMAIL))).json();
    expect(Object.keys(duplicate).sort()).toEqual(Object.keys(refused).sort());
  });

  it('creation goes through the email lock before the duplicate check and insert', async () => {
    await registerEmailCall(EMAIL, await proofFor(EMAIL));
    const sqls = db.calls.map((c) => c.sql);
    const lock = sqls.findIndex((s) => s.includes('pg_advisory_xact_lock(hashtext(lower($1)))'));
    const check = sqls.findIndex((s) => /SELECT id FROM members WHERE lower\(email\) = lower\(\$1\)/.test(s));
    const insert = sqls.findIndex((s) => /^\s*INSERT INTO members/.test(s));
    expect(lock).toBeGreaterThanOrEqual(0);
    expect(check).toBeGreaterThan(lock);
    expect(insert).toBeGreaterThan(check);
  });
});

describe('no enumeration through a refused proof', () => {
  // The person has not shown control of the email, so nothing about it may differ by whether it has an account.
  const attempts: [string, (email: string) => Promise<string | undefined>][] = [
    ['a proof issued for another email', async () => proofFor(OTHER)],
    ['no proof at all', async () => undefined],
    ['a proof that does not exist', async () => JUNK],
  ];

  it.each(attempts)('%s: same status and body whether or not the email has an account', async (_name, makeProof) => {
    const proofNew = await makeProof(EMAIL);
    const newEmail = await registerEmailCall(EMAIL, proofNew, { 'x-forwarded-for': '203.0.113.10' });
    const newBody = await newEmail.json();

    db.members.push({ id: 'existing', email: EMAIL });
    const proofExisting = await makeProof(EMAIL);
    const existing = await registerEmailCall(EMAIL, proofExisting, { 'x-forwarded-for': '203.0.113.11' });
    const existingBody = await existing.json();

    expect(existing.status).toBe(newEmail.status);
    expect(existingBody).toEqual(newBody);
    expect(db.members).toHaveLength(1);
  });

  it('a mismatched proof is refused with the same status and body for an existing and a new email', async () => {
    db.members.push({ id: 'existing', email: 'taken@example.invalid' });
    const proof = await proofFor(OTHER);
    const existing = await registerEmailCall('taken@example.invalid', proof, { 'x-forwarded-for': '203.0.113.20' });
    const fresh = await registerEmailCall('free@example.invalid', proof, { 'x-forwarded-for': '203.0.113.21' });
    expect(existing.status).toBe(403);
    expect(fresh.status).toBe(existing.status);
    expect(await fresh.json()).toEqual(await existing.json());
  });
});

describe('POST /api/members/register (invitation)', () => {
  const call = (extra: Record<string, unknown> = {}) =>
    registerPasskey(json('/api/members/register', {
      passkey: 'SOULLAB-ADA', username: 'ada_l', password: 'secretpass', name: 'Ada', ...extra,
    }));

  it('still admits by invitation alone and stores no email', async () => {
    const res = await call();
    expect(res.status).toBe(200);
    expect(db.members).toHaveLength(1);
    expect(db.memberInserts()[0].sql).not.toMatch(/\bemail\b/);
  });

  it('does not attach an email: an email is saved only by signing in with an emailed code', async () => {
    for (const extra of [{ email: EMAIL }, { email: EMAIL, registrationProof: await proofFor(EMAIL) }]) {
      const res = await call(extra);
      expect(res.status).toBe(400);
      expect((await res.json()).code).toBe('EMAIL_REQUIRES_SIGNIN');
    }
    expect(db.members).toHaveLength(0);
    expect([...db.proofs.values()].every((p) => p.consumed_at === null)).toBe(true);
  });
});

describe('routes that act on the signed-in member create nothing', () => {
  const nowWhat = () => nowWhatRegister(json('/api/now-what/register', {
    name: 'Ada', email: EMAIL, password: 'secretpass', next: '/now-what/room?fieldContext=now-what', registrationProof: JUNK,
  }));
  const doorway = () => doorwayRegister(json('/api/doorway/register', {
    studio: 'writer', code: 'WRITER-7KQ2-M9XD-4HTP', name: 'Ada', email: EMAIL, password: 'secretpass', registrationProof: JUNK,
  }));
  const team = () =>
    teamRegister(json('/api/team/invite/tok/register', { name: 'Ada', username: 'ada_l', password: 'secretpass', registrationProof: JUNK }), {
      params: Promise.resolve({ token: 'tok' }),
    });
  const routes: [string, () => Promise<Response>][] = [
    ['POST /api/now-what/register', nowWhat],
    ['POST /api/doorway/register', doorway],
    ['POST /api/team/invite/[token]/register', team],
  ];

  it.each(routes)('%s: with no session, 401 SIGN_IN_REQUIRED and no member, no email, no proof spent', async (_name, call) => {
    const res = await call();
    expect(res.status).toBe(401);
    expect((await res.json()).code).toBe('SIGN_IN_REQUIRED');
    expect(db.memberInserts()).toHaveLength(0);
    expect(db.members).toHaveLength(0);
  });

  it.each(routes)('%s: with a session, never inserts a member or sets an email, whatever the body says', async (_name, call) => {
    db.members.push({ id: 'signed-in', email: EMAIL, username: 'ada', name: 'Ada' });
    mockSessionMember = 'signed-in';
    const res = await call();
    expect(res.status).toBe(200);
    expect(db.memberInserts()).toHaveLength(0);
    expect(db.calls.some((c) => /UPDATE members SET[^;]*email/i.test(c.sql))).toBe(false);
    expect(db.members).toHaveLength(1);
  });

  it('doorway: the invitation is claimed against the signed-in member\'s own email, not one from the body', async () => {
    db.members.push({ id: 'signed-in', email: 'owner@example.invalid', username: 'ada', name: 'Ada' });
    mockSessionMember = 'signed-in';
    await doorway();
    expect(claimParams).toHaveLength(1);
    expect(claimParams[0][2]).toBe(hashInvitedEmail('owner@example.invalid'));
    expect(claimParams[0][2]).not.toBe(hashInvitedEmail(EMAIL));
    const redemption = db.calls.find((c) => c.sql.includes('studio_doorway_redemptions'));
    expect(redemption?.params[1]).toBe('signed-in');
  });

  it('doorway: a signed-in member with no email on record is refused', async () => {
    db.members.push({ id: 'signed-in', email: null, username: 'ada', name: 'Ada' });
    mockSessionMember = 'signed-in';
    const res = await doorway();
    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe('MEMBER_EMAIL_REQUIRED');
  });

  it('team invite: a signed-in member whose email differs from the invited email is refused', async () => {
    db.members.push({ id: 'signed-in', email: OTHER, username: 'ada', name: 'Ada' });
    mockSessionMember = 'signed-in';
    const res = await team();
    expect(res.status).toBe(403);
  });
});

describe('account creation is rate limited', () => {
  it('per IP: /api/members/register keeps its own per-address ceiling (fifth attempt refused)', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) {
      statuses.push((await registerPasskey(json('/api/members/register', {
        passkey: 'SOULLAB-ADA', username: `ada_${i}`, password: 'secretpass', name: 'Ada',
      }))).status);
    }
    expect(statuses.slice(0, 4)).toEqual([200, 200, 200, 200]);
    expect(statuses[4]).toBe(429);
  });

  it('per IP: register-email keeps its own per-address ceiling for junk attempts, whatever the email', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) statuses.push((await registerEmailCall(`p${i}@example.invalid`, JUNK)).status);
    expect(statuses.slice(0, 4)).toEqual([403, 403, 403, 403]);
    expect(statuses[4]).toBe(429);
  });

  it('a proof that does not validate never counts against the email, so it cannot lock the owner out', async () => {
    for (let i = 0; i < 5; i++) {
      expect((await registerEmailCall(EMAIL, JUNK, { 'x-forwarded-for': `203.0.113.${i + 1}` })).status).toBe(403);
    }
    // The owner, from another address, with a real proof, still creates the account.
    const res = await registerEmailCall(EMAIL, await proofFor(EMAIL), { 'x-forwarded-for': '192.0.2.50' });
    expect(res.status).toBe(200);
    expect(db.members).toHaveLength(1);
  });

  it('per email: once proofs validate, rotating X-Forwarded-For does not reset the email bucket', async () => {
    db.members.push({ id: 'existing', email: EMAIL });
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      statuses.push((await registerEmailCall(EMAIL, await proofFor(EMAIL), { 'x-forwarded-for': `203.0.113.${i + 1}` })).status);
    }
    expect(statuses.slice(0, 3)).toEqual([409, 409, 409]);
    expect(statuses[3]).toBe(429);
    expect(db.members).toHaveLength(1);
  });
});
