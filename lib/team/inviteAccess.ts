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

/**
 * The normal front door, with the invite as the return destination, opened on the emailed-code step.
 * The invited address is deliberately NOT in the link: addresses do not belong in URLs, history,
 * referrers or logs. The person types it, guided by the masked hint on the invite page.
 */
export function inviteSigninHref(token: string): string {
  return `/signin?next=${encodeURIComponent(inviteReturnPath(token))}&method=code`;
}
