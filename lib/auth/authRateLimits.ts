/**
 * Rate-limit settings for the account and sign-in surfaces, in one place.
 *
 * Storage and windows belong to lib/auth/rateLimiter.ts (15-minute window,
 * exponential backoff on repeat blocks). Values here are attempts ALLOWED per
 * window. A per-IP limit and a per-email limit are independent: the email
 * bucket is keyed on the email alone, so changing IP never resets it.
 */

import { NextResponse } from 'next/server';
import {
  buildRateLimitHeaders,
  checkRateLimit,
  getClientIP,
  peekRateLimit,
  resetRateLimit,
} from './rateLimiter';

export const AUTH_RATE_LIMITS = {
  /**
   * Every path that creates a member shares these buckets. The email bucket is
   * charged only once a registration proof for that exact email has validated,
   * so attempts with an invalid proof count against the IP only.
   */
  accountCreation: { endpoint: 'account-creation', ipMax: 5, emailMax: 3 },
  /** Redeeming an invitation for a signed-in member. */
  invitationRedeem: { endpoint: 'invitation-redeem', ipMax: 10 },
  /**
   * Password sign-in counts FAILED attempts only: per identifier + address, a
   * separate per-identifier cap across all addresses, and a per-address cap
   * across identifiers. A success is never counted and clears all three.
   */
  passwordSignin: { identifierAndIpMax: 10, identifierMax: 50, ipMax: 30 },
  /** Request one emailed sign-in code. */
  emailCodeRequest: { ipMax: 20, emailMax: 5 },
  /** Request one magic link. ipMax keeps the allowance the route already had. */
  magicLinkRequest: { ipMax: 4, emailMax: 3 },
  /** Send or confirm an email-verification message. */
  verification: { emailMax: 3, tokenIpMax: 20 },
} as const;

type Limited = Record<string, string>;

const TOO_MANY = 'Too many attempts. Please wait a moment and try again.';

function tooManyResponse(
  result: Parameters<typeof buildRateLimitHeaders>[0],
  headers: Limited,
  message: string,
): NextResponse {
  return NextResponse.json(
    { success: false, error: message, code: 'RATE_LIMITED' },
    { status: 429, headers: { 'Cache-Control': 'private, no-store', ...headers, ...buildRateLimitHeaders(result) } },
  );
}

/** Thrown from inside a transaction so a limit hit can end it with a 429. */
export class RateLimitedError extends Error {
  constructor(readonly response: NextResponse) {
    super('rate limited');
    this.name = 'RateLimitedError';
  }
}

/** Check one bucket; return the 429 response when it is exhausted, else null. */
export async function rateLimitRefusal(
  identifier: string,
  type: 'ip' | 'email',
  endpoint: string,
  maxAttempts: number,
  headers: Limited = {},
  message: string = TOO_MANY,
): Promise<NextResponse | null> {
  const result = await checkRateLimit(identifier, type, endpoint, { maxAttempts });
  return result.allowed ? null : tooManyResponse(result, headers, message);
}

/** Per-email bucket for a normalized email (or username-or-email identifier). */
export function emailRateLimitRefusal(
  email: string,
  endpoint: string,
  maxAttempts: number,
  headers: Limited = {},
  message?: string,
): Promise<NextResponse | null> {
  return rateLimitRefusal(email.trim().toLowerCase(), 'email', endpoint, maxAttempts, headers, message);
}

/** Account creation, per IP only. Attempts that never validate a proof stop here. */
export function accountCreationIpRefusal(request: Request, headers: Limited = {}): Promise<NextResponse | null> {
  const { endpoint, ipMax } = AUTH_RATE_LIMITS.accountCreation;
  return rateLimitRefusal(getClientIP(request), 'ip', endpoint, ipMax, headers);
}

/** Account creation, per email. Call only after a proof for this email validated. */
export function accountCreationEmailRefusal(email: string, headers: Limited = {}): Promise<NextResponse | null> {
  const { endpoint, emailMax } = AUTH_RATE_LIMITS.accountCreation;
  return emailRateLimitRefusal(email, endpoint, emailMax, headers);
}

/** Redeeming an invitation: per IP. */
export function invitationRedeemIpRefusal(request: Request): Promise<NextResponse | null> {
  const { endpoint, ipMax } = AUTH_RATE_LIMITS.invitationRedeem;
  return rateLimitRefusal(getClientIP(request), 'ip', endpoint, ipMax);
}

/**
 * The failed-attempt buckets for one password sign-in: this address across identifiers, this identifier at
 * this address, and this identifier anywhere.
 */
function signinBuckets(endpoint: string, identifier: string, ip: string) {
  const id = identifier.trim().toLowerCase();
  const { identifierAndIpMax, identifierMax, ipMax } = AUTH_RATE_LIMITS.passwordSignin;
  return [
    { bucketId: ip, type: 'ip' as const, endpoint: `${endpoint}#ip`, max: ipMax },
    { bucketId: `${id}|${ip}`, type: 'email' as const, endpoint: `${endpoint}#identifier+ip`, max: identifierAndIpMax },
    { bucketId: id, type: 'email' as const, endpoint: `${endpoint}#identifier`, max: identifierMax },
  ];
}

/** Before verifying a password: is any failed-attempt bucket blocked? Counts nothing. */
export async function signinBlockedRefusal(
  request: Request,
  endpoint: string,
  identifier: string,
): Promise<NextResponse | null> {
  for (const bucket of signinBuckets(endpoint, identifier, getClientIP(request))) {
    const peek = await peekRateLimit(bucket.bucketId, bucket.type, bucket.endpoint);
    if (!peek.allowed) return tooManyResponse(peek, {}, TOO_MANY);
  }
  return null;
}

/** After a FAILED password attempt: count it in every bucket. Returns a 429 once blocked. */
export async function recordSigninFailure(
  request: Request,
  endpoint: string,
  identifier: string,
): Promise<NextResponse | null> {
  let blocked: NextResponse | null = null;
  for (const bucket of signinBuckets(endpoint, identifier, getClientIP(request))) {
    const result = await checkRateLimit(bucket.bucketId, bucket.type, bucket.endpoint, { maxAttempts: bucket.max });
    if (!result.allowed && !blocked) blocked = tooManyResponse(result, {}, TOO_MANY);
  }
  return blocked;
}

/**
 * After a successful sign-in: clear this identifier's buckets. A success is never counted. The per-address
 * bucket is NOT cleared: one account's success must not wipe failures sprayed at other accounts from the same
 * address (it expires on its own window).
 */
export async function clearSigninFailures(request: Request, endpoint: string, identifier: string): Promise<void> {
  for (const bucket of signinBuckets(endpoint, identifier, getClientIP(request))) {
    if (bucket.endpoint.endsWith('#ip')) continue;
    await resetRateLimit(bucket.bucketId, bucket.type, bucket.endpoint);
  }
}
