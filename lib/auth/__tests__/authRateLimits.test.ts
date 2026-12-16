/**
 * Rate limits on the account and sign-in surfaces. The per-email (per
 * identifier) buckets are keyed on the email alone, so a caller who rotates
 * X-Forwarded-For does not reset them. The client address is the entry the
 * proxy wrote, not one the client claimed.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { NextRequest } from 'next/server';
import { createFakeAuthDb } from './fakeAuthDb';

const db = createFakeAuthDb();
const MEMBER = {
  id: 'm-1', passkey: 'P', username: 'ada', password_hash: 'h', name: 'Ada', preferred_name: null,
  email: 'ada@example.invalid', onboarded: true, onboarding_step: 'complete', tier: 'free', roles: ['member'],
  email_verified: false,
};
const memberQuery = async (sql: string, params: unknown[] = []) => {
  if (/LOWER\(username\) = LOWER\(\$1\) OR LOWER\(email\) = LOWER\(\$1\)/.test(sql)) {
    const id = String(params[0]).toLowerCase();
    return id === 'ada' || id === MEMBER.email ? { rows: [MEMBER], rowCount: 1 } : { rows: [], rowCount: 0 };
  }
  if (sql.includes('SELECT id, email, username, name, email_verified FROM members WHERE id')) {
    return { rows: [MEMBER], rowCount: 1 };
  }
  return db.query(sql, params);
};

jest.mock('@/lib/db/postgres', () => ({
  query: (sql: string, params?: unknown[]) => memberQuery(sql, params),
  transaction: (fn: (c: { query: typeof memberQuery }) => unknown) => fn({ query: memberQuery }),
}));
jest.mock('@/lib/auth/passwordUtils', () => ({
  ...(jest.requireActual('@/lib/auth/passwordUtils') as Record<string, unknown>),
  verifyPassword: async (pw: string) => ({ ok: pw === 'right-password', needsUpgrade: false }),
}));
jest.mock('@/lib/auth/serverSessions', () => ({
  createSession: async (o: { memberId: string }) => ({ id: 's1', memberId: o.memberId, sessionToken: 'tok', expiresAt: new Date(Date.now() + 1e8) }),
  revokeSession: async () => true,
  setSessionCookie: async () => undefined,
  setAccessCookies: async () => undefined,
}));
jest.mock('@/lib/security/authAudit', () => ({ logAuthEvent: async () => undefined }));
jest.mock('@/lib/stellium/clients', () => ({ resolveMemberDisplayName: () => 'Ada' }));
jest.mock('@/lib/email/sendEmail', () => ({
  sendEmail: async () => ({ success: true, id: 'msg-1', provider: 'test' }),
  SENDERS: { noreply: 'noreply@example.invalid' },
}));
jest.mock('@/lib/auth/recordSignIn', () => ({ recordSignIn: async () => undefined }));
jest.mock('@/lib/onboarding/telemetry', () => ({ trackOnboarding: () => undefined }));
jest.mock('@/lib/auth/emailCodeService', () => ({
  beginEmailChallenge: async () => ({ created: false, challenge: { status: 'accepted' } }),
  EmailCodeError: class extends Error {},
  settleEmailChallengeAccepted: async () => undefined,
  settleEmailChallengeFailure: async () => undefined,
}));

import { getClientIP } from '../rateLimiter';
import { POST as signin } from '@/app/api/members/signin/route';
import { POST as nowWhatSignin } from '@/app/api/now-what/signin/route';
import { POST as magicLink } from '@/app/api/members/magic-link/route';
import { POST as sendVerification } from '@/app/api/members/send-verification/route';
import { POST as verifyEmail } from '@/app/api/members/verify-email/route';
import { POST as emailCode } from '@/app/api/members/email-code/route';

const post = (url: string, body: Record<string, unknown>, ip: string, extra: Record<string, string> = {}) =>
  new NextRequest(`http://localhost${url}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost',
      'sec-fetch-site': 'same-origin',
      'x-forwarded-for': ip,
      ...extra,
    },
    body: JSON.stringify(body),
  });
const rotating = (i: number) => `203.0.113.${i + 1}`;

beforeEach(() => {
  db.reset();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('getClientIP', () => {
  const ip = (headers: Record<string, string>) => getClientIP(new Request('http://localhost', { headers }));

  it('uses the entry the proxy wrote, not an entry the client prepended', () => {
    expect(ip({ 'x-forwarded-for': '9.9.9.9, 198.51.100.7' })).toBe('198.51.100.7');
    expect(ip({ 'x-forwarded-for': '9.9.9.9,8.8.8.8 , 198.51.100.7' })).toBe('198.51.100.7');
  });

  it('a single proxy-written entry is used as is', () => {
    expect(ip({ 'x-forwarded-for': '198.51.100.7' })).toBe('198.51.100.7');
  });

  it('falls back to X-Real-IP, then to a fixed address', () => {
    expect(ip({ 'x-real-ip': '198.51.100.8' })).toBe('198.51.100.8');
    expect(ip({})).toBe('127.0.0.1');
  });

  it('a prepended spoof does not change the bucket', () => {
    const a = ip({ 'x-forwarded-for': '1.1.1.1, 198.51.100.7' });
    const b = ip({ 'x-forwarded-for': '2.2.2.2, 198.51.100.7' });
    expect(a).toBe(b);
  });
});

describe('password sign-in', () => {
  const attempt = (identifier: string, password: string, ip: string) =>
    signin(post('/api/members/signin', { username: identifier, password }, ip));
  const bucketKeys = () => [...db.buckets.keys()];

  it('an existing member still signs in with the right password', async () => {
    const res = await attempt('Ada', 'right-password', '198.51.100.7');
    expect(res.status).toBe(200);
    expect((await res.json()).member.id).toBe('m-1');
  });

  it('a success is never counted: repeated successful sign-ins leave no bucket and never block', async () => {
    for (let i = 0; i < 40; i++) expect((await attempt('ada', 'right-password', '198.51.100.7')).status).toBe(200);
    expect(bucketKeys()).toHaveLength(0);
  });

  it('per identifier + address: the 11th wrong attempt from one address is blocked', async () => {
    const statuses: number[] = [];
    // A different identifier each time would not reach the 11th for one of them, so use one identifier.
    for (let i = 0; i < 11; i++) statuses.push((await attempt('ada', 'wrong', '198.51.100.7')).status);
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses[10]).toBe(429);
  });

  it('once blocked, even the right password is refused for that identifier and address (read-only check, nothing counted)', async () => {
    for (let i = 0; i < 11; i++) await attempt('ada', 'wrong', '198.51.100.7');
    const before = new Map(db.buckets);
    expect((await attempt('ada', 'right-password', '198.51.100.7')).status).toBe(429);
    expect(new Map(db.buckets)).toEqual(before);
  });

  it('a blocked address+identifier does not lock the person out from another address', async () => {
    for (let i = 0; i < 11; i++) await attempt('ada', 'wrong', '198.51.100.7');
    expect((await attempt('ada', 'right-password', '203.0.113.99')).status).toBe(200);
  });

  it('per identifier across addresses: rotating the address does not reset it (51st wrong attempt blocked)', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 51; i++) statuses.push((await attempt('ada', 'wrong', `10.0.${Math.floor(i / 200)}.${(i % 200) + 1}`)).status);
    expect(statuses.slice(0, 50).every((s) => s === 401)).toBe(true);
    expect(statuses[50]).toBe(429);
  });

  it('the identifier is matched without regard to case', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await attempt(i % 2 ? 'ADA' : 'ada', 'wrong', '198.51.100.7')).status);
    expect(statuses[10]).toBe(429);
  });

  it("a successful sign-in clears that identifier's buckets but keeps the address bucket", async () => {
    for (let i = 0; i < 6; i++) await attempt('ada', 'wrong', '198.51.100.7');
    expect(bucketKeys().length).toBeGreaterThan(0);
    expect((await attempt('ada', 'right-password', '198.51.100.7')).status).toBe(200);
    const left = bucketKeys().filter((k) => k.includes('/api/members/signin'));
    expect(left.filter((k) => k.includes('#identifier'))).toHaveLength(0);
    expect(left.filter((k) => k.includes('#ip'))).toHaveLength(1);
  });

  it('spraying other accounts cannot be reset by signing in to one owned account (31st failure still blocked)', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 29; i++) statuses.push((await attempt(`user${i}`, 'wrong', '198.51.100.7')).status);
    expect((await attempt('ada', 'right-password', '198.51.100.7')).status).toBe(200);
    statuses.push((await attempt('user29', 'wrong', '198.51.100.7')).status);
    statuses.push((await attempt('user30', 'wrong', '198.51.100.7')).status);
    expect(statuses.slice(0, 30).every((s) => s === 401)).toBe(true);
    expect(statuses[30]).toBe(429);
  });

  it('per address across identifiers: 31st failing attempt is blocked', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 31; i++) statuses.push((await attempt(`user${i}`, 'wrong', '198.51.100.7')).status);
    expect(statuses.slice(0, 30).every((s) => s === 401)).toBe(true);
    expect(statuses[30]).toBe(429);
  });

  it.each([
    [{ username: { $ne: null }, password: 'x' }],
    [{ username: ['ada'], password: 'x' }],
    [{ username: 'ada', password: { a: 1 } }],
    [{ username: 7, password: 'x' }],
    [{ username: '   ', password: 'x' }],
    [{ username: 'ada' }],
    [{}],
  ])('non-string or empty input %j is a 400 before any database call', async (body) => {
    db.calls.length = 0;
    const res = await signin(post('/api/members/signin', body as Record<string, unknown>, '198.51.100.7'));
    expect(res.status).toBe(400);
    expect(db.calls).toHaveLength(0);
  });
});

describe('now-what password sign-in', () => {
  const attempt = (identifier: string, password: string, ip: string) =>
    nowWhatSignin(post('/api/now-what/signin', { identifier, password }, ip));

  it('an existing member still signs in', async () => {
    const res = await attempt('ada@example.invalid', 'right-password', '198.51.100.7');
    expect(res.status).toBe(200);
  });

  it('a success is never counted', async () => {
    for (let i = 0; i < 40; i++) expect((await attempt('ada@example.invalid', 'right-password', '198.51.100.7')).status).toBe(200);
    expect(db.buckets.size).toBe(0);
  });

  it('per identifier + address: the 11th wrong attempt is blocked; success clears', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await attempt('ada@example.invalid', 'wrong', '198.51.100.7')).status);
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses[10]).toBe(429);
    expect((await attempt('ada@example.invalid', 'right-password', '203.0.113.99')).status).toBe(200);
  });

  it('per identifier across addresses: the 51st wrong attempt is blocked', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 51; i++) statuses.push((await attempt('ada@example.invalid', 'wrong', `10.0.${Math.floor(i / 200)}.${(i % 200) + 1}`)).status);
    expect(statuses.slice(0, 50).every((s) => s === 401)).toBe(true);
    expect(statuses[50]).toBe(429);
  });

  it('an unknown identifier is counted like a wrong password (no enumeration through the limit)', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await attempt('nobody@example.invalid', 'wrong', '198.51.100.7')).status);
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses[10]).toBe(429);
  });

  it.each([
    [{ identifier: { $ne: null }, password: 'x' }],
    [{ identifier: 'ada', password: ['x'] }],
    [{ identifier: 5, password: 'x' }],
    [{}],
  ])('non-string input %j is a 400 before any database call', async (body) => {
    db.calls.length = 0;
    const res = await nowWhatSignin(post('/api/now-what/signin', body as Record<string, unknown>, '198.51.100.7'));
    expect(res.status).toBe(400);
    expect(db.calls).toHaveLength(0);
  });
});

describe('magic-link request', () => {
  const request = (email: string, ip: string) => magicLink(post('/api/members/magic-link', { email }, ip));

  it('per email: the fourth request is blocked even from a new address each time', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await request('ada@example.invalid', rotating(i))).status);
    expect(statuses.slice(0, 3).every((s) => s !== 429)).toBe(true);
    expect(statuses[3]).toBe(429);
  });

  it('is case-insensitive on the email', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await request(i % 2 ? 'ADA@example.invalid' : 'ada@example.invalid', rotating(i))).status);
    expect(statuses[3]).toBe(429);
  });

  it('per IP: the fifth request from one address is blocked whatever the email', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) statuses.push((await request(`p${i}@example.invalid`, '198.51.100.7')).status);
    expect(statuses.slice(0, 4).every((s) => s !== 429)).toBe(true);
    expect(statuses[4]).toBe(429);
  });

  it('the request log line no longer carries the address', async () => {
    const lines: string[] = [];
    (console.log as unknown as jest.Mock).mockImplementation((...a: unknown[]) => { lines.push(a.map(String).join(' ')); });
    await request('ada.private@example.invalid', '198.51.100.7');
    expect(lines.some((l) => l.startsWith('[MAGIC-LINK] Request for'))).toBe(false);
  });
});

describe('verification email', () => {
  it('send-verification: per destination email, regardless of member id or address', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      statuses.push((await sendVerification(post('/api/members/send-verification', { memberId: `id-${i}` }, rotating(i)))).status);
    }
    expect(statuses.slice(0, 3).every((s) => s !== 429)).toBe(true);
    expect(statuses[3]).toBe(429);
  });

  it('verify-email: per IP, the 21st token attempt is blocked', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 21; i++) {
      statuses.push((await verifyEmail(post('/api/members/verify-email', { token: `t${i}` }, '198.51.100.7'))).status);
    }
    expect(statuses.slice(0, 20).every((s) => s !== 429)).toBe(true);
    expect(statuses[20]).toBe(429);
  });
});

describe('emailed sign-in code request', () => {
  const request = (email: string, ip: string) =>
    emailCode(post('/api/members/email-code', { email }, ip, { 'x-soullab-auth-request': 'k'.repeat(24) }));

  it('per email: the sixth request is blocked even from a new address each time', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push((await request('ada@example.invalid', rotating(i))).status);
    expect(statuses.slice(0, 5).every((s) => s === 200)).toBe(true);
    expect(statuses[5]).toBe(429);
  });
});
