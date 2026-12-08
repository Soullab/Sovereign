/**
 * Which email, if any, a native sign-in may rely on.
 *
 * Only an email the identity provider itself put in the verified token, and
 * marked verified, may be used to find an existing member or be stored on a
 * new one. An email sent by the app alongside the token is never used for
 * either: the server cannot tell whose it is.
 */
declare const providerVerifiedBrand: unique symbol;

/** An email that providerVerifiedEmail returned. Only that function makes one. */
export type VerifiedProviderEmail = string & { readonly [providerVerifiedBrand]: true };

export function providerVerifiedEmail(claims: {
  email?: unknown;
  email_verified?: unknown;
}): VerifiedProviderEmail | null {
  const verified = claims.email_verified === true || claims.email_verified === 'true';
  if (!verified) return null;
  if (typeof claims.email !== 'string') return null;
  const email = claims.email.trim().toLowerCase();
  return email.includes('@') ? (email as VerifiedProviderEmail) : null;
}

/**
 * The Google client IDs a native token must be issued for. Empty means the
 * server is not configured, and sign-in must refuse rather than accept any
 * audience.
 */
export function googleAllowedAudiences(
  env: Record<string, string | undefined> = process.env,
): string[] {
  return [
    env.NEXT_PUBLIC_GOOGLE_IOS_CLIENT_ID,
    env.NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID,
    env.GOOGLE_CLIENT_ID,
  ].filter((v): v is string => typeof v === 'string' && v.length > 0);
}
