/**
 * Web Google/Apple sign-in. A member is found by the linked provider account,
 * or by an email the provider marked verified. An unverified email neither
 * links to an existing member nor is stored on a new one. New members are
 * created through the shared helper (email lock, duplicate check, insert).
 */
import { describe, it, expect, jest, beforeEach, afterAll } from '@jest/globals';
import { NextRequest } from 'next/server';
import { createFakeAuthDb } from '@/lib/auth/__tests__/fakeAuthDb';

const db = createFakeAuthDb();
jest.mock('@/lib/db/postgres', () => ({
  query: (sql: string, params?: unknown[]) => db.query(sql, params),
  transaction: (fn: (c: { query: typeof db.query }) => unknown) => fn({ query: db.query }),
}));
const createSession = jest.fn(async (o: { memberId: string; ipAddress?: string }) => ({
  sessionToken: 'tok', expiresAt: new Date('2027-01-01T00:00:00Z'), memberId: o.memberId,
}));
jest.mock('@/lib/auth/serverSessions', () => ({
  createSession: (o: { memberId: string; ipAddress?: string }) => createSession(o),
  setSessionCookie: async () => undefined,
}));
jest.mock('@/lib/auth/recordSignIn', () => ({ recordSignIn: async () => undefined }));
jest.mock('next/headers', () => ({ cookies: async () => ({ set: () => undefined }) }));

let applePayload: Record<string, unknown> = {};
jest.mock('jose', () => ({
  createRemoteJWKSet: () => ({}),
  jwtVerify: async () => ({ payload: applePayload }),
  SignJWT: class {},
}));

let googleUserInfo: Record<string, unknown> = {};
const realFetch = global.fetch;
global.fetch = (async (url: unknown) => {
  const target = String(url);
  if (target === 'https://oauth2.googleapis.com/token') {
    return { ok: true, json: async () => ({ access_token: 'at' }), text: async () => '' } as unknown as Response;
  }
  return { ok: true, json: async () => googleUserInfo, text: async () => '' } as unknown as Response;
}) as typeof fetch;

const ENV = { ...process.env };
afterAll(() => {
  global.fetch = realFetch;
  process.env = ENV;
});

import { GET as googleGET } from '../signin/google/callback/route';
import { POST as appleWebPOST } from '../signin/apple/callback/route';
import { POST as googleNativePOST } from '../google/native-callback/route';
import { POST as appleNativePOST } from '../apple/native-callback/route';

const VICTIM = 'victim@example.invalid';
const EXISTING = { id: 'victim-member', username: 'v', name: 'V', onboarded: true, onboarding_step: 'complete', email: VICTIM };

const googleWeb = () =>
  googleGET(new NextRequest('http://localhost/api/auth/signin/google/callback?code=c&state=s', {
    headers: { 'x-forwarded-for': '198.51.100.9' },
  }));
const appleWeb = () => {
  const form = new FormData();
  form.set('code', 'c');
  form.set('state', 's');
  form.set('id_token', 'jwt');
  return appleWebPOST(new NextRequest('http://localhost/api/auth/signin/apple/callback', { method: 'POST', body: form }));
};
const redirectQuery = (res: Response) => new URL(res.headers.get('location')!).searchParams;

beforeEach(() => {
  db.reset();
  createSession.mockClear();
  process.env = {
    ...ENV,
    NEXTAUTH_URL: 'http://localhost',
    GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'sec', APPLE_CLIENT_ID: 'acid',
  };
  delete process.env.CAPACITOR_BUILD;
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

const memberInsertSql = () => db.memberInserts()[0]?.sql ?? '';

describe('Google web sign-in', () => {
  it('does not link an existing member by an email Google did not verify, and stores no email', async () => {
    db.members.push({ ...EXISTING });
    googleUserInfo = { id: 'g-attacker', email: VICTIM, verified_email: false, name: 'Mallory' };
    const res = await googleWeb();
    expect(redirectQuery(res).get('ok')).toBe('1');
    expect(redirectQuery(res).get('memberId')).not.toBe('victim-member');
    expect(redirectQuery(res).get('isNew')).toBe('true');
    expect(db.members).toHaveLength(2);
    expect(memberInsertSql()).not.toMatch(/\bemail\b/);
    expect(db.oauthLinks[0]).toMatchObject({ provider_user_id: 'g-attacker', email: null });
  });

  it('treats a missing verified flag as unverified', async () => {
    db.members.push({ ...EXISTING });
    googleUserInfo = { id: 'g-x', email: VICTIM };
    const res = await googleWeb();
    expect(redirectQuery(res).get('memberId')).not.toBe('victim-member');
    expect(memberInsertSql()).not.toMatch(/\bemail\b/);
  });

  it('links an existing member by a Google-verified email (any case)', async () => {
    db.members.push({ ...EXISTING, email: 'Victim@Example.invalid' });
    googleUserInfo = { id: 'g-v', email: VICTIM, verified_email: true };
    const res = await googleWeb();
    expect(redirectQuery(res).get('memberId')).toBe('victim-member');
    expect(db.memberInserts()).toHaveLength(0);
    expect(db.oauthLinks[0]).toMatchObject({ member_id: 'victim-member', provider_user_id: 'g-v' });
  });

  it('creates a new member with a verified email through the lock, check, insert order', async () => {
    googleUserInfo = { id: 'g-new', email: 'new@example.invalid', verified_email: true, name: 'New' };
    const res = await googleWeb();
    expect(redirectQuery(res).get('isNew')).toBe('true');
    expect(db.members[0].email).toBe('new@example.invalid');
    const sqls = db.calls.map((c) => c.sql);
    const lock = sqls.findIndex((s) => s.includes('pg_advisory_xact_lock(hashtext(lower($1)))'));
    const check = sqls.findIndex((s) => /SELECT id FROM members WHERE lower\(email\) = lower\(\$1\)/.test(s));
    const insert = sqls.findIndex((s) => /^\s*INSERT INTO members/.test(s));
    expect(lock).toBeGreaterThanOrEqual(0);
    expect(check).toBeGreaterThan(lock);
    expect(insert).toBeGreaterThan(check);
  });

  it('an already-linked Google account still signs in, even with no verified email', async () => {
    db.members.push({ ...EXISTING });
    db.oauthLinks.push({ member_id: 'victim-member', provider_user_id: 'g-linked', email: VICTIM });
    googleUserInfo = { id: 'g-linked', email: 'changed@example.invalid', verified_email: false };
    const res = await googleWeb();
    expect(redirectQuery(res).get('ok')).toBe('1');
    expect(redirectQuery(res).get('memberId')).toBe('victim-member');
    expect(redirectQuery(res).get('isNew')).toBe('false');
    expect(db.memberInserts()).toHaveLength(0);
  });

  it('records the session address from the proxy-written entry, not a client-claimed one', async () => {
    googleUserInfo = { id: 'g-ip', email: 'ip@example.invalid', verified_email: true };
    await googleGET(new NextRequest('http://localhost/api/auth/signin/google/callback?code=c&state=s', {
      headers: { 'x-forwarded-for': '1.2.3.4, 198.51.100.9' },
    }));
    expect(createSession.mock.calls[0][0].ipAddress).toBe('198.51.100.9');
  });
});

describe('Apple web sign-in', () => {
  it('does not link by an email Apple did not mark verified, and stores no email', async () => {
    db.members.push({ ...EXISTING });
    applePayload = { sub: 'a-attacker', email: VICTIM, email_verified: 'false' };
    const res = await appleWeb();
    expect(redirectQuery(res).get('memberId')).not.toBe('victim-member');
    expect(db.members).toHaveLength(2);
    expect(memberInsertSql()).not.toMatch(/\bemail\b/);
    expect(db.oauthLinks[0]).toMatchObject({ provider_user_id: 'a-attacker', email: null });
  });

  it('links by an Apple-verified email (verified may arrive as a string)', async () => {
    db.members.push({ ...EXISTING });
    applePayload = { sub: 'a-v', email: VICTIM, email_verified: 'true' };
    const res = await appleWeb();
    expect(redirectQuery(res).get('memberId')).toBe('victim-member');
    expect(db.memberInserts()).toHaveLength(0);
  });

  it('an already-linked Apple account still signs in', async () => {
    db.members.push({ ...EXISTING });
    db.oauthLinks.push({ member_id: 'victim-member', provider_user_id: 'a-linked', email: null });
    applePayload = { sub: 'a-linked' };
    const res = await appleWeb();
    expect(redirectQuery(res).get('memberId')).toBe('victim-member');
    expect(redirectQuery(res).get('isNew')).toBe('false');
  });

  it('creates a new member with a verified email only via the helper', async () => {
    applePayload = { sub: 'a-new', email: 'new@example.invalid', email_verified: true };
    const res = await appleWeb();
    expect(redirectQuery(res).get('isNew')).toBe('true');
    expect(db.members[0].email).toBe('new@example.invalid');
    expect(db.calls.some((c) => c.sql.includes('pg_advisory_xact_lock(hashtext(lower($1)))'))).toBe(true);
  });
});

describe('native sign-in creates through the same helper', () => {
  const req = (path: string, body: Record<string, unknown>) =>
    new NextRequest(`http://localhost${path}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });

  it('Google native: a new verified email takes the email lock before inserting', async () => {
    process.env.GOOGLE_CLIENT_ID = 'our-client';
    googleUserInfo = { sub: 'g-n', aud: 'our-client', email: 'new@example.invalid', email_verified: 'true' };
    const res = await googleNativePOST(req('/api/auth/google/native-callback', { idToken: 'x' }));
    expect(res.status).toBe(200);
    expect(db.members[0].email).toBe('new@example.invalid');
    const sqls = db.calls.map((c) => c.sql);
    expect(sqls.findIndex((s) => s.includes('pg_advisory_xact_lock(hashtext(lower($1)))')))
      .toBeLessThan(sqls.findIndex((s) => /^\s*INSERT INTO members/.test(s)));
  });

  it('Google native: a mixed-case existing member is linked, never duplicated', async () => {
    process.env.GOOGLE_CLIENT_ID = 'our-client';
    db.members.push({ ...EXISTING, email: 'Victim@Example.invalid' });
    googleUserInfo = { sub: 'g-n2', aud: 'our-client', email: VICTIM, email_verified: 'true' };
    const res = await googleNativePOST(req('/api/auth/google/native-callback', { idToken: 'x' }));
    expect(((await res.json()) as { member: { id: string } }).member.id).toBe('victim-member');
    expect(db.memberInserts()).toHaveLength(0);
  });

  it('Apple native: a new verified email is inserted once, and a linked account signs in', async () => {
    applePayload = { sub: 'a-n', email: 'new@example.invalid', email_verified: true };
    const res = await appleNativePOST(req('/api/auth/apple/native-callback', { identityToken: 'x' }));
    expect(res.status).toBe(200);
    expect(db.members).toHaveLength(1);
    db.members.push({ ...EXISTING });
    db.oauthLinks.push({ member_id: 'victim-member', provider_user_id: 'a-linked', email: null });
    applePayload = { sub: 'a-linked' };
    const again = await appleNativePOST(req('/api/auth/apple/native-callback', { identityToken: 'x' }));
    expect(((await again.json()) as { member: { id: string } }).member.id).toBe('victim-member');
  });
});

describe('an email that matches more than one account is never linked', () => {
  const TWIN_A = { ...EXISTING, id: 'twin-a', email: VICTIM };
  const TWIN_B = { ...EXISTING, id: 'twin-b', email: 'VICTIM@example.invalid' };
  const nativeReq = (path: string, body: Record<string, unknown>) =>
    new NextRequest(`http://localhost${path}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
  const seedTwins = () => { db.members.push({ ...TWIN_A }, { ...TWIN_B }); };
  const lookupSql = () => db.calls.filter((c) => /FROM members WHERE lower\(email\) = \$1/.test(c.sql));

  it('Google web: fails closed with EMAIL_AMBIGUOUS, links nothing, creates nothing, signs nobody in', async () => {
    seedTwins();
    googleUserInfo = { id: 'g-twin', email: VICTIM, verified_email: true };
    const res = await googleWeb();
    expect(redirectQuery(res).get('ok')).toBe('0');
    expect(redirectQuery(res).get('code')).toBe('EMAIL_AMBIGUOUS');
    expect(db.oauthLinks).toHaveLength(0);
    expect(db.memberInserts()).toHaveLength(0);
    expect(createSession).not.toHaveBeenCalled();
    expect(lookupSql()[0].sql).toMatch(/LIMIT 2/);
  });

  it('Apple web: fails closed with EMAIL_AMBIGUOUS', async () => {
    seedTwins();
    applePayload = { sub: 'a-twin', email: VICTIM, email_verified: true };
    const res = await appleWeb();
    expect(redirectQuery(res).get('code')).toBe('EMAIL_AMBIGUOUS');
    expect(db.oauthLinks).toHaveLength(0);
    expect(db.memberInserts()).toHaveLength(0);
    expect(createSession).not.toHaveBeenCalled();
    expect(lookupSql()[0].sql).toMatch(/LIMIT 2/);
  });

  it('Google native: 409 EMAIL_AMBIGUOUS, no session, no link', async () => {
    process.env.GOOGLE_CLIENT_ID = 'our-client';
    seedTwins();
    googleUserInfo = { sub: 'g-n-twin', aud: 'our-client', email: VICTIM, email_verified: 'true' };
    const res = await googleNativePOST(nativeReq('/api/auth/google/native-callback', { idToken: 'x' }));
    expect(res.status).toBe(409);
    const body = (await res.json()) as { code: string; error: string };
    expect(body.code).toBe('EMAIL_AMBIGUOUS');
    expect(body.error).not.toMatch(/@/);
    expect(db.oauthLinks).toHaveLength(0);
    expect(db.memberInserts()).toHaveLength(0);
    expect(createSession).not.toHaveBeenCalled();
  });

  it('Apple native: 409 EMAIL_AMBIGUOUS, no session, no link', async () => {
    seedTwins();
    applePayload = { sub: 'a-n-twin', email: VICTIM, email_verified: true };
    const res = await appleNativePOST(nativeReq('/api/auth/apple/native-callback', { identityToken: 'x' }));
    expect(res.status).toBe(409);
    expect(((await res.json()) as { code: string }).code).toBe('EMAIL_AMBIGUOUS');
    expect(db.oauthLinks).toHaveLength(0);
    expect(createSession).not.toHaveBeenCalled();
  });

  it('logs a count only, never the address, id or username', async () => {
    const warn = console.warn as unknown as jest.Mock;
    seedTwins();
    googleUserInfo = { id: 'g-twin-log', email: VICTIM, verified_email: true };
    await googleWeb();
    const text = warn.mock.calls.map((c) => c.map(String).join(' ')).join('\n');
    expect(text).toMatch(/more than one account \(count 2\)/);
    expect(text).not.toMatch(/victim|twin-a|twin-b/i);
  });

  it('a Google account already linked still signs in when its email is ambiguous', async () => {
    seedTwins();
    db.oauthLinks.push({ member_id: 'twin-a', provider_user_id: 'g-linked-twin', email: VICTIM });
    googleUserInfo = { id: 'g-linked-twin', email: VICTIM, verified_email: true };
    const res = await googleWeb();
    expect(redirectQuery(res).get('ok')).toBe('1');
    expect(redirectQuery(res).get('memberId')).toBe('twin-a');
  });

  it('a single match still links (control)', async () => {
    db.members.push({ ...TWIN_A });
    googleUserInfo = { id: 'g-one', email: VICTIM, verified_email: true };
    const res = await googleWeb();
    expect(redirectQuery(res).get('memberId')).toBe('twin-a');
  });
});

describe('creating a member through a provider is limited per address; signing in is not', () => {
  const fresh = (i: number) => { googleUserInfo = { id: `g-new-${i}`, email: `new${i}@example.invalid`, verified_email: true }; };

  it('the sixth creation from one address is refused (RATE_LIMITED), nothing created', async () => {
    const outcomes: (string | null)[] = [];
    for (let i = 0; i < 6; i++) {
      fresh(i);
      const res = await googleWeb();
      outcomes.push(redirectQuery(res).get('ok') === '1' ? 'ok' : redirectQuery(res).get('code'));
    }
    expect(outcomes.slice(0, 5)).toEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
    expect(outcomes[5]).toBe('RATE_LIMITED');
    expect(db.members).toHaveLength(5);
  });

  it('a limited address can still sign in an account that is already linked, and linking by email is not counted', async () => {
    for (let i = 0; i < 6; i++) { fresh(i); await googleWeb(); }
    db.members.push({ ...EXISTING });
    db.oauthLinks.push({ member_id: 'victim-member', provider_user_id: 'g-linked-ok', email: VICTIM });
    googleUserInfo = { id: 'g-linked-ok', email: VICTIM, verified_email: true };
    const linked = await googleWeb();
    expect(redirectQuery(linked).get('memberId')).toBe('victim-member');
    googleUserInfo = { id: 'g-link-by-email', email: VICTIM, verified_email: true };
    const byEmail = await googleWeb();
    expect(redirectQuery(byEmail).get('memberId')).toBe('victim-member');
  });

  it('Apple web and both native routes share the same per-address creation bucket', async () => {
    process.env.GOOGLE_CLIENT_ID = 'our-client';
    const nativeReq = (path: string, body: Record<string, unknown>) =>
      new NextRequest(`http://localhost${path}`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.9' }, body: JSON.stringify(body),
      });
    for (let i = 0; i < 3; i++) { fresh(i); await googleWeb(); }
    for (let i = 0; i < 2; i++) {
      applePayload = { sub: `a-cr-${i}`, email: `apple${i}@example.invalid`, email_verified: true };
      const res = await appleNativePOST(nativeReq('/api/auth/apple/native-callback', { identityToken: 'x' }));
      expect(res.status).toBe(200);
    }
    googleUserInfo = { sub: 'g-cr-n', aud: 'our-client', email: 'gn@example.invalid', email_verified: 'true' };
    const sixth = await googleNativePOST(nativeReq('/api/auth/google/native-callback', { idToken: 'x' }));
    expect(sixth.status).toBe(429);
    expect(((await sixth.json()) as { code: string }).code).toBe('RATE_LIMITED');
    expect(db.members).toHaveLength(5);
  });
});
