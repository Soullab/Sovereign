import { describe, it, expect } from '@jest/globals';
import { providerVerifiedEmail, googleAllowedAudiences } from '../nativeOAuthIdentity';

describe('providerVerifiedEmail', () => {
  it('returns the lower-cased email only when the provider marked it verified', () => {
    expect(providerVerifiedEmail({ email: 'A@Example.org', email_verified: true })).toBe('a@example.org');
    expect(providerVerifiedEmail({ email: 'a@example.org', email_verified: 'true' })).toBe('a@example.org');
  });
  it('returns null for unverified, missing or malformed claims', () => {
    expect(providerVerifiedEmail({ email: 'a@example.org', email_verified: false })).toBeNull();
    expect(providerVerifiedEmail({ email: 'a@example.org', email_verified: 'false' })).toBeNull();
    expect(providerVerifiedEmail({ email: 'a@example.org' })).toBeNull();
    expect(providerVerifiedEmail({ email_verified: true })).toBeNull();
    expect(providerVerifiedEmail({ email: 'not-an-email', email_verified: true })).toBeNull();
    expect(providerVerifiedEmail({ email: 42, email_verified: true })).toBeNull();
  });
});

describe('googleAllowedAudiences', () => {
  it('is empty when nothing is configured', () => {
    expect(googleAllowedAudiences({})).toEqual([]);
    expect(googleAllowedAudiences({ GOOGLE_CLIENT_ID: '' })).toEqual([]);
  });
  it('lists every configured client', () => {
    expect(
      googleAllowedAudiences({ NEXT_PUBLIC_GOOGLE_IOS_CLIENT_ID: 'ios', GOOGLE_CLIENT_ID: 'srv' }),
    ).toEqual(['ios', 'srv']);
  });
});
