/**
 * #1819 — POST /api/members/signout revokes the session the client presents,
 * whether it arrives as the maia_session cookie (web) or the x-session-token
 * header (Safari/iOS via apiFetch). Cookie-only behaviour is unchanged.
 *
 * The real handler runs; only the cookie store and the database are replaced.
 */
const cookieJar = new Map<string, string>();
const setCalls: Array<[string, string, Record<string, unknown>]> = [];
jest.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name) } : undefined),
    set: (name: string, value: string, options: Record<string, unknown>) => {
      setCalls.push([name, value, options]);
    },
  }),
}));
jest.mock('@/lib/db/postgres', () => ({
  query: jest.fn(async () => ({ rows: [], rowCount: 1 })),
}));

import { NextRequest } from 'next/server';
import { query } from '@/lib/db/postgres';
import { POST } from '../route';

const db = query as jest.Mock;
const ORIGIN = 'https://soullab.life';
const REVOKE = /UPDATE auth_sessions\s+SET revoked = TRUE, revoked_at = NOW\(\), revoked_reason = 'user_signout'\s+WHERE session_token = \$1/;

function signoutRequest(headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(`${ORIGIN}/api/members/signout`, {
    method: 'POST',
    headers: { origin: ORIGIN, host: 'soullab.life', 'sec-fetch-site': 'same-origin', ...headers },
  });
}

function revokedTokens(): string[] {
  return db.mock.calls.map(([sql, params]) => {
    expect(sql).toMatch(REVOKE);
    return params[0];
  });
}

beforeEach(() => {
  cookieJar.clear();
  setCalls.length = 0;
  db.mockClear();
});

describe('POST /api/members/signout (#1819)', () => {
  it('cookie client: revokes the cookie session exactly as before and clears the cookies', async () => {
    cookieJar.set('maia_session', 'cookie-token');
    const res = await POST(signoutRequest());
    expect(res.status).toBe(200);
    expect(revokedTokens()).toEqual(['cookie-token']);
    expect(setCalls.map(([name]) => name).sort()).toEqual(['maia_member_id', 'maia_roles', 'maia_session', 'maia_tier']);
  });

  it('header client (Safari/iOS): revokes the x-session-token session', async () => {
    const res = await POST(signoutRequest({ 'x-session-token': 'header-token' }));
    expect(res.status).toBe(200);
    expect(revokedTokens()).toEqual(['header-token']);
  });

  it('revokes both when cookie and header name different sessions', async () => {
    cookieJar.set('maia_session', 'cookie-token');
    await POST(signoutRequest({ 'x-session-token': 'header-token' }));
    expect(revokedTokens()).toEqual(['cookie-token', 'header-token']);
  });

  it('revokes once when cookie and header carry the same session', async () => {
    cookieJar.set('maia_session', 'same-token');
    await POST(signoutRequest({ 'x-session-token': 'same-token' }));
    expect(revokedTokens()).toEqual(['same-token']);
  });

  it('ignores a malformed header token (same rule as the auth layer)', async () => {
    await POST(signoutRequest({ 'x-session-token': '' }));
    await POST(signoutRequest({ 'x-session-token': 'x'.repeat(4097) }));
    expect(db).not.toHaveBeenCalled();
  });

  it('still refuses a cross-origin request before revoking anything', async () => {
    const res = await POST(
      signoutRequest({ origin: 'https://elsewhere.example', 'sec-fetch-site': 'cross-site', 'x-session-token': 'header-token' }),
    );
    expect(res.status).toBe(403);
    expect(db).not.toHaveBeenCalled();
  });
});
