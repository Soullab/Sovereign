/**
 * Invite sign-in path: the invite is carried as the return destination of the NORMAL sign-in flow.
 * The existing return-destination guard (AUTH-RETURN-01) admits any same-origin path, so no
 * allowlist change is needed; these tests pin that the invite path survives it unchanged and that
 * the guard still refuses everything it refused before.
 */
import { normalizeReturnDestination } from '@/lib/auth/returnDestination';
import {
  INVITE_TOKEN_PATTERN, inviteReturnPath, inviteSigninHref, maskEmail,
} from '@/lib/team/inviteAccess';

const TOKEN = 'a1'.repeat(32); // 64 hex characters, like a real invite token

describe('invite return destination', () => {
  it('a real token matches the 64-hex pattern; shorter, longer or non-hex does not', () => {
    expect(INVITE_TOKEN_PATTERN.test(TOKEN)).toBe(true);
    for (const bad of [TOKEN.slice(1), `${TOKEN}0`, `${TOKEN.slice(1)}z`, '', '../etc']) {
      expect(INVITE_TOKEN_PATTERN.test(bad)).toBe(false);
    }
  });
  it('the invite path passes the existing return-destination guard unchanged', () => {
    expect(normalizeReturnDestination(inviteReturnPath(TOKEN))).toBe(`/team/invite/${TOKEN}`);
  });
  it('the guard still refuses external and scheme-relative destinations (nothing was widened)', () => {
    for (const evil of ['https://evil.example/team/invite/x', '//evil.example/team/invite/x', '/\\evil', '/%2f%2fevil.example']) {
      expect(normalizeReturnDestination(evil, '/home')).toBe('/home');
    }
  });
  it('the sign-in link carries the invite as `next`, opens the emailed-code step, and holds no address', () => {
    const href = inviteSigninHref(TOKEN);
    const u = new URL(href, 'https://x.invalid');
    expect(u.pathname).toBe('/signin');
    expect(u.searchParams.get('next')).toBe(`/team/invite/${TOKEN}`);
    expect(u.searchParams.get('method')).toBe('code');
    expect(u.searchParams.has('email')).toBe(false);
    expect(href).not.toContain('@');
    expect(href).not.toMatch(/%40/);
    expect(normalizeReturnDestination(u.searchParams.get('next'))).toBe(`/team/invite/${TOKEN}`);
  });
});

describe('maskEmail', () => {
  it('shows enough to recognise and no more', () => {
    expect(maskEmail('kelly@example.com')).toBe('k***@example.com');
    expect(maskEmail('a@b.co')).toBe('a***@b.co');
    expect(maskEmail('not-an-email')).toBe('***');
    expect(maskEmail('kelly@example.com')).not.toContain('elly');
  });
});
