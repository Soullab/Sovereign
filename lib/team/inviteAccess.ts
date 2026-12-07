/**
 * Invite-page helpers (client-safe, no server imports).
 *
 * Receiving an invite grants nothing. A person joins a Co-Lab only by signing in (or creating an
 * account the normal way) with the invited address and then accepting.
 */

/** "kelly@example.com" -> "k***@example.com". Enough to recognise, not enough to harvest. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 1) return '***';
  const local = Array.from(email.slice(0, at));
  return `${local[0]}***${email.slice(at)}`;
}

/** Invite tokens are 32 random bytes, hex-encoded. */
export const INVITE_TOKEN_PATTERN = /^[0-9a-f]{64}$/;

/** Where the normal sign-in / sign-up flow sends someone to come back to this invite. */
export function inviteReturnPath(token: string): string {
  return `/team/invite/${token}`;
}

/** The normal front door, with the invite as the return destination and the invited address prefilled. */
export function inviteSigninHref(token: string, email: string): string {
  return `/signin?next=${encodeURIComponent(inviteReturnPath(token))}&email=${encodeURIComponent(email)}`;
}
