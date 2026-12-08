/**
 * The one place a member row is created.
 *
 * Rule: an email may be stored on a new member only when the person is shown to
 * control it. Two proofs count:
 *
 *   - `registration-proof`: a one-use proof from the emailed-code flow
 *     (lib/auth/registrationProof.ts), valid for exactly the email stored.
 *   - `provider-verified`: an email an identity provider marked verified inside
 *     a verified token (lib/auth/nativeOAuthIdentity.ts -> providerVerifiedEmail).
 *
 * Without a proof the email is not stored and no member is created. A member
 * with no email at all carries no email claim, so it needs no email proof; the
 * route's own admission rule still applies to it.
 *
 * Duplicates: inside one transaction the email is serialized with an advisory
 * lock, checked case-insensitively, and only then inserted. No unique index is
 * involved. A refusal for an existing email is deliberately the same shape as
 * every other refusal, so a response does not reveal whether an email exists.
 */

import { NextResponse } from 'next/server';
import type { TransactionClient } from '@/lib/db/postgres';
import type { VerifiedProviderEmail } from './nativeOAuthIdentity';
import {
  consumeRegistrationProof,
  lockRegistrationProof,
  normalizeAuthEmail,
  RegistrationProofError,
} from './registrationProof';

export const REGISTRATION_PROOF_COOKIE = 'maia_registration_proof';

export type EmailProof =
  | { kind: 'registration-proof'; proof: string }
  /** `email` must be the value providerVerifiedEmail returned; nothing else type-checks. */
  | { kind: 'provider-verified'; email: VerifiedProviderEmail };

export type MemberCreationRefusalCode = 'EMAIL_PROOF_REQUIRED' | 'ACCOUNT_CREATION_REFUSED';

const REFUSAL_COPY: Record<MemberCreationRefusalCode, { status: number; message: string }> = {
  EMAIL_PROOF_REQUIRED: {
    status: 403,
    message: 'Confirm your email with a sign-in code before creating an account.',
  },
  ACCOUNT_CREATION_REFUSED: {
    status: 409,
    message: "We couldn't create an account with these details. If you already have an account, please sign in instead.",
  },
};

export class MemberCreationRefused extends Error {
  readonly status: number;
  constructor(readonly code: MemberCreationRefusalCode) {
    super(REFUSAL_COPY[code].message);
    this.name = 'MemberCreationRefused';
    this.status = REFUSAL_COPY[code].status;
  }
}

/** Every account-creation refusal has exactly this shape. */
function refusalBody(code: string, message: string) {
  return { success: false, error: message, code, reason: code };
}

/**
 * Map a creation refusal (missing proof, bad proof, existing email) to its
 * response. Returns null for anything else so the caller can rethrow it.
 */
export function memberCreationRefusalResponse(
  error: unknown,
  headers: Record<string, string> = {},
): NextResponse | null {
  if (error instanceof MemberCreationRefused) {
    return NextResponse.json(refusalBody(error.code, error.message), {
      status: error.status,
      headers: { 'Cache-Control': 'private, no-store', ...headers },
    });
  }
  if (error instanceof RegistrationProofError) {
    const status = error.code === 'REGISTRATION_PROOF_CONSUMED' ? 409 : 403;
    return NextResponse.json(refusalBody(error.code, error.message), {
      status,
      headers: { 'Cache-Control': 'private, no-store', ...headers },
    });
  }
  return null;
}

/** The proof the caller presented: request body first, then the HttpOnly cookie. */
export function registrationProofFromRequest(
  request: { cookies: { get(name: string): { value: string } | undefined } },
  body: unknown,
): string {
  const fromBody = (body as { registrationProof?: unknown } | null)?.registrationProof;
  const bodyProof = typeof fromBody === 'string' ? fromBody.trim() : '';
  return bodyProof || request.cookies.get(REGISTRATION_PROOF_COOKIE)?.value || '';
}

/** Serialize concurrent creations for one email until the transaction ends. */
export async function lockEmailForMemberCreation(
  client: Pick<TransactionClient, 'query'>,
  email: string,
): Promise<void> {
  await client.query(`SELECT pg_advisory_xact_lock(hashtext(lower($1)))`, [normalizeAuthEmail(email)]);
}

const COLUMN_NAME = /^[a-z_][a-z0-9_]*$/;

export interface NewMemberInput {
  /** The email to store, or null to create a member with no email. */
  email: string | null;
  /** Required whenever `email` is not null. */
  proof?: EmailProof | null;
  /** Member columns to set. `email` is not accepted here. Names are fixed by the caller. */
  columns: Record<string, unknown>;
  /**
   * Select-list expressions to return, fixed by the caller (never request
   * data). `id` is always returned.
   */
  returning: readonly string[];
  /**
   * Runs once the proof has validated for this email, before the duplicate
   * check. For a per-email rate limit that must not be charged to invalid proofs.
   */
  afterProofValid?: (client: Pick<TransactionClient, 'query'>) => Promise<void>;
  /**
   * Runs after the proof and duplicate checks and before the insert, inside the
   * same transaction. For route-specific checks that must not run before proof.
   */
  beforeInsert?: (client: Pick<TransactionClient, 'query'>) => Promise<void>;
}

/**
 * Create one member inside the caller's transaction. Order: advisory lock on the
 * email, proof, duplicate check, insert, then consume the proof. Any failure
 * leaves the caller's transaction to roll everything back.
 */
export async function insertMemberWithProvenEmail(
  client: Pick<TransactionClient, 'query'>,
  input: NewMemberInput,
): Promise<Record<string, unknown> & { id: string }> {
  const email = input.email === null ? null : normalizeAuthEmail(input.email);
  if (email === '') throw new Error('insertMemberWithProvenEmail: pass null, not an empty email');
  if (Object.keys(input.columns).some((name) => name.toLowerCase() === 'email')) {
    throw new Error('insertMemberWithProvenEmail: email is set only through the email input');
  }

  if (email !== null) {
    if (!input.proof) throw new MemberCreationRefused('EMAIL_PROOF_REQUIRED');

    if (input.proof.kind === 'provider-verified' && normalizeAuthEmail(input.proof.email) !== email) {
      throw new Error('insertMemberWithProvenEmail: provider proof is for a different email');
    }

    await lockEmailForMemberCreation(client, email);

    if (input.proof.kind === 'registration-proof') {
      await lockRegistrationProof(client, { proof: input.proof.proof, email });
    }
    if (input.afterProofValid) await input.afterProofValid(client);

    const existing = await client.query(
      `SELECT id FROM members WHERE lower(email) = lower($1) LIMIT 1`,
      [email],
    );
    if (existing.rows.length > 0) throw new MemberCreationRefused('ACCOUNT_CREATION_REFUSED');
  }

  if (input.beforeInsert) await input.beforeInsert(client);

  const names = Object.keys(input.columns);
  const values = names.map((name) => input.columns[name]);
  if (email !== null) {
    names.push('email');
    values.push(email);
  }
  const returning = Array.from(new Set(['id', ...input.returning]));
  for (const name of names) {
    if (!COLUMN_NAME.test(name)) throw new Error(`insertMemberWithProvenEmail: invalid column name ${name}`);
  }

  const inserted = await client.query(
    `INSERT INTO members (${names.join(', ')})
     VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')})
     RETURNING ${returning.join(', ')}`,
    values,
  );
  const member = inserted.rows[0] as (Record<string, unknown> & { id: string }) | undefined;
  if (!member) throw new Error('member insert returned no row');

  if (email !== null && input.proof?.kind === 'registration-proof') {
    await consumeRegistrationProof(client, { proof: input.proof.proof, email, memberId: member.id });
  }
  return member;
}
