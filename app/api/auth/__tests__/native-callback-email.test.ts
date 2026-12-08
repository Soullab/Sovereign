/**
 * Native Google/Apple sign-in: an existing member is only ever found by the
 * linked provider account, or by an email the provider verified inside the
 * signed token. An email sent by the app alongside the token is never used to
 * find a member or stored on a new one.
 */
import { describe, it, expect, jest, beforeEach, afterAll } from '@jest/globals';
import { NextRequest } from 'next/server';

type Rows = { rows: Record<string, unknown>[] };
let linkRows: Record<string, unknown>[] = [];
let emailRows: Record<string, unknown>[] = [];
const calls: { sql: string; params?: unknown[] }[] = [];

const mockQuery = jest.fn(async (sql: string, params?: unknown[]): Promise<Rows> => {
  calls.push({ sql, params });
  if (sql.includes('SELECT 1 FROM oauth_accounts')) return { rows: [{}] };
  if (sql.includes('FROM oauth_accounts oa')) return { rows: linkRows };
  if (/WHERE lower\(email\) = \$1/.test(sql)) return { rows: emailRows };
  if (sql.includes('INSERT INTO members'))
    return { rows: [{ id: 'new-member', username: 'u', name: 'Member', onboarded: false, onboarding_step: 'begin' }] };
  if (sql.includes('SELECT m.tier')) return { rows: [{ tier: 'free', roles: ['member'] }] };
  return { rows: [] };
});
jest.mock('@/lib/db/postgres', () => ({
  query: (s: string, p?: unknown[]) => mockQuery(s, p),
  transaction: (fn: (c: { query: (s: string, p?: unknown[]) => Promise<Rows> }) => unknown) =>
    fn({ query: (s: string, p?: unknown[]) => mockQuery(s, p) }),
}));
jest.mock('@/lib/auth/serverSessions', () => ({
  createSession: async () => ({ sessionToken: 'tok', expiresAt: new Date('2027-01-01T00:00:00Z') }),
  setSessionCookie: async () => undefined,
}));
jest.mock('@/lib/auth/recordSignIn', () => ({ recordSignIn: async () => undefined }));
jest.mock('next/headers', () => ({ cookies: async () => ({ set: () => undefined }) }));

let applePayload: Record<string, unknown> = {};
jest.mock('jose', () => ({
  createRemoteJWKSet: () => ({}),
  jwtVerify: async () => ({ payload: applePayload }),
}));

let googleClaims: Record<string, unknown> = {};
const realFetch = global.fetch;
global.fetch = (async () =>
  ({ ok: true, json: async () => googleClaims, text: async () => '' }) as unknown as Response) as typeof fetch;

const ENV = { ...process.env };
afterAll(() => {
  global.fetch = realFetch;
  process.env = ENV;
});

import { POST as googlePOST } from '../google/native-callback/route';
import { POST as applePOST } from '../apple/native-callback/route';

const VICTIM = 'victim@example.invalid';
const req = (path: string, body: Record<string, unknown>) =>
  new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
const emailLookups = () => calls.filter((c) => /WHERE lower\(email\) = \$1/.test(c.sql));
const memberInsert = () => calls.find((c) => c.sql.includes('INSERT INTO members'));
const oauthInsert = () => calls.find((c) => c.sql.includes('INSERT INTO oauth_accounts'));

beforeEach(() => {
  calls.length = 0;
  linkRows = [];
  emailRows = [{ id: 'victim-member', username: 'v', name: 'V', onboarded: true, onboarding_step: 'done' }];
  process.env = { ...ENV, GOOGLE_CLIENT_ID: 'our-client', NEXT_PUBLIC_GOOGLE_IOS_CLIENT_ID: '', NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID: '' };
  delete process.env.CAPACITOR_BUILD;
});

describe('Google native sign-in', () => {
  const g = (body: Record<string, unknown>) => googlePOST(req('/api/auth/google/native-callback', { idToken: 'x', ...body }));

  it('ignores an app-supplied email when the token carries none', async () => {
    googleClaims = { sub: 'g-attacker', aud: 'our-client' };
    const res = await g({ email: VICTIM });
    expect(res.status).toBe(200);
    expect(emailLookups()).toHaveLength(0);
    expect(memberInsert()?.sql).not.toMatch(/\bemail\b/);
    expect(oauthInsert()?.params?.[2]).toBeNull();
    expect(((await res.json()) as { member: { id: string } }).member.id).toBe('new-member');
  });

  it('does not match by an email Google did not verify', async () => {
    googleClaims = { sub: 'g-x', aud: 'our-client', email: VICTIM, email_verified: 'false' };
    await g({});
    expect(emailLookups()).toHaveLength(0);
    expect(memberInsert()?.sql).not.toMatch(/\bemail\b/);
  });

  it('still links an existing member by a Google-verified email', async () => {
    googleClaims = { sub: 'g-v', aud: 'our-client', email: VICTIM, email_verified: 'true' };
    const res = await g({});
    expect(emailLookups()[0].params).toEqual([VICTIM]);
    expect(oauthInsert()?.params?.slice(0, 3)).toEqual(['victim-member', expect.any(String), VICTIM]);
    expect(memberInsert()).toBeUndefined();
    expect(((await res.json()) as { member: { id: string } }).member.id).toBe('victim-member');
  });

  it('still signs in a member by their linked Google account', async () => {
    linkRows = [{ id: 'linked-member', username: 'l', name: 'L', onboarded: true, onboarding_step: 'done' }];
    googleClaims = { sub: 'g-linked', aud: 'our-client' };
    const res = await g({ email: VICTIM });
    expect(((await res.json()) as { member: { id: string } }).member.id).toBe('linked-member');
    expect(emailLookups()).toHaveLength(0);
  });

  it('refuses a token issued for another app', async () => {
    googleClaims = { sub: 'g', aud: 'someone-else', email: VICTIM, email_verified: 'true' };
    expect((await g({})).status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it('error responses carry no internal detail', async () => {
    googleClaims = { sub: 'g', aud: 'someone-else' };
    const body = (await (await g({})).json()) as Record<string, unknown>;
    expect(Object.keys(body)).toEqual(['error']);
  });

  it('refuses every token when no Google client is configured', async () => {
    process.env.GOOGLE_CLIENT_ID = '';
    googleClaims = { sub: 'g', aud: 'anything', email: VICTIM, email_verified: 'true' };
    expect((await g({})).status).toBe(401);
    expect(calls).toHaveLength(0);
  });
});

describe('Apple native sign-in', () => {
  const a = (body: Record<string, unknown>) => applePOST(req('/api/auth/apple/native-callback', { identityToken: 'x', ...body }));

  it('ignores an app-supplied email when the token carries none', async () => {
    applePayload = { sub: 'a-attacker' };
    const res = await a({ email: VICTIM });
    expect(res.status).toBe(200);
    expect(emailLookups()).toHaveLength(0);
    expect(memberInsert()?.sql).not.toMatch(/\bemail\b/);
    expect(oauthInsert()?.params?.[2]).toBeNull();
  });

  it('does not match by an email Apple did not verify', async () => {
    applePayload = { sub: 'a-x', email: VICTIM, email_verified: false };
    await a({});
    expect(emailLookups()).toHaveLength(0);
  });

  it('still links an existing member by an Apple-verified email', async () => {
    applePayload = { sub: 'a-v', email: VICTIM, email_verified: 'true' };
    const res = await a({});
    expect(emailLookups()[0].params).toEqual([VICTIM]);
    expect(oauthInsert()?.params?.slice(0, 3)).toEqual(['victim-member', expect.any(String), VICTIM]);
    expect(memberInsert()).toBeUndefined();
    expect(((await res.json()) as { member: { id: string } }).member.id).toBe('victim-member');
  });

  it('still signs in a member by their linked Apple account', async () => {
    linkRows = [{ id: 'linked-member', username: 'l', name: 'L', onboarded: true, onboarding_step: 'done' }];
    applePayload = { sub: 'a-linked' };
    const res = await a({ email: VICTIM });
    expect(((await res.json()) as { member: { id: string } }).member.id).toBe('linked-member');
  });

  it('refuses a token with no subject', async () => {
    applePayload = { email: VICTIM, email_verified: true };
    expect((await a({})).status).toBe(401);
    expect(calls).toHaveLength(0);
  });
});
