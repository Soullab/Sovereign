/**
 * The shared member-creation helper: an email is stored only with proof of
 * control, a duplicate email is refused the same way every other refusal is,
 * and the check-then-insert runs under an advisory lock.
 */
import { describe, it, expect, beforeEach } from '@jest/globals';
import {
  insertMemberWithProvenEmail,
  memberCreationRefusalResponse,
  MemberCreationRefused,
} from '../memberCreation';
import { issueRegistrationProof, RegistrationProofError } from '../registrationProof';
import { providerVerifiedEmail } from '../nativeOAuthIdentity';
import { createFakeAuthDb } from './fakeAuthDb';

const db = createFakeAuthDb();
const client = { query: db.query };

const COLUMNS = { passkey: 'P-1', username: 'ada', password_hash: 'h', name: 'Ada', onboarding_step: 'faq' };
const create = (email: string | null, proof: Parameters<typeof insertMemberWithProvenEmail>[1]['proof']) =>
  insertMemberWithProvenEmail(client, { email, proof, columns: COLUMNS, returning: ['username'] });

/** The only way to make a provider-verified proof: the function that reads a verified token's claims. */
const verified = (email: string) => {
  const value = providerVerifiedEmail({ email, email_verified: true });
  if (!value) throw new Error('test fixture: not a verifiable email');
  return { kind: 'provider-verified' as const, email: value };
};

async function issue(email: string) {
  return (await issueRegistrationProof(client, { challengeId: 'c-1', email })).proof;
}

beforeEach(() => db.reset());

describe('proof required for any stored email', () => {
  it('no proof: refuses with a stable code and runs no statement at all', async () => {
    await expect(create('ada@example.invalid', null)).rejects.toMatchObject({ code: 'EMAIL_PROOF_REQUIRED', status: 403 });
    expect(db.calls).toHaveLength(0);
    expect(db.members).toHaveLength(0);
  });

  it('a valid one-use proof for the email creates the member and is consumed', async () => {
    const proof = await issue('ada@example.invalid');
    const member = await create('Ada@Example.invalid', { kind: 'registration-proof', proof });
    expect(member.id).toBeTruthy();
    expect(db.members).toHaveLength(1);
    expect(db.members[0].email).toBe('ada@example.invalid');
    // One use: the same proof cannot create a second member.
    await expect(create('ada@example.invalid', { kind: 'registration-proof', proof })).rejects.toBeInstanceOf(RegistrationProofError);
    expect(db.members).toHaveLength(1);
  });

  it('a proof for email A cannot create email B, and stores nothing', async () => {
    const proof = await issue('a@example.invalid');
    await expect(create('b@example.invalid', { kind: 'registration-proof', proof })).rejects.toMatchObject({
      code: 'REGISTRATION_PROOF_EMAIL_MISMATCH',
    });
    expect(db.memberInserts()).toHaveLength(0);
    expect(db.members).toHaveLength(0);
  });

  it('an unknown or malformed proof stores nothing', async () => {
    await expect(create('a@example.invalid', { kind: 'registration-proof', proof: 'x'.repeat(50) })).rejects.toMatchObject({
      code: 'REGISTRATION_PROOF_INVALID',
    });
    await expect(create('a@example.invalid', { kind: 'registration-proof', proof: 'short' })).rejects.toMatchObject({
      code: 'REGISTRATION_PROOF_INVALID',
    });
    expect(db.members).toHaveLength(0);
  });

  it('a provider-verified email is accepted as proof', async () => {
    const member = await create('ada@example.invalid', verified('ada@example.invalid'));
    expect(member.id).toBeTruthy();
    expect(db.members[0].email).toBe('ada@example.invalid');
  });

  it('a provider-verified proof for another email stores nothing', async () => {
    await expect(create('b@example.invalid', verified('a@example.invalid'))).rejects.toThrow();
    expect(db.members).toHaveLength(0);
  });

  it('an unverified claim is not a provider-verified proof', () => {
    expect(providerVerifiedEmail({ email: 'a@example.invalid', email_verified: false })).toBeNull();
    expect(providerVerifiedEmail({ email: 'a@example.invalid' })).toBeNull();
  });

  it('refuses an `email` column: the stored email comes only from the proven input', async () => {
    const proof = await issue('ada@example.invalid');
    await expect(
      insertMemberWithProvenEmail(client, {
        email: 'ada@example.invalid',
        proof: { kind: 'registration-proof', proof },
        columns: { ...COLUMNS, email: 'someone.else@example.invalid' },
        returning: ['username'],
      }),
    ).rejects.toThrow(/email/i);
    await expect(
      insertMemberWithProvenEmail(client, {
        email: null,
        proof: null,
        columns: { ...COLUMNS, Email: 'someone.else@example.invalid' },
        returning: ['username'],
      }),
    ).rejects.toThrow(/email/i);
    expect(db.members).toHaveLength(0);
  });

  it('a member with no email needs no email proof, takes no email lock, and stores no email', async () => {
    await create(null, null);
    expect(db.calls.some((c) => c.sql.includes('pg_advisory_xact_lock'))).toBe(false);
    expect(db.memberInserts()[0].sql).not.toMatch(/\bemail\b/);
    expect(db.members).toHaveLength(1);
  });
});

describe('no new duplicate accounts', () => {
  it('refuses when a member with the same lower(email) exists, creating nothing', async () => {
    db.members.push({ id: 'existing', email: 'Ada@Example.invalid' });
    const proof = await issue('ada@example.invalid');
    await expect(create('ada@example.invalid', { kind: 'registration-proof', proof })).rejects.toMatchObject({
      code: 'ACCOUNT_CREATION_REFUSED',
      status: 409,
    });
    expect(db.members).toHaveLength(1);
    // The proof is not spent by a refused creation.
    expect([...db.proofs.values()][0].consumed_at).toBeNull();
  });

  it('refuses a duplicate for a provider-verified email too', async () => {
    db.members.push({ id: 'existing', email: 'ada@example.invalid' });
    await expect(create('ada@example.invalid', verified('ada@example.invalid'))).rejects.toBeInstanceOf(MemberCreationRefused);
    expect(db.members).toHaveLength(1);
  });

  it('takes pg_advisory_xact_lock(hashtext(lower(email))) before the check and before the insert', async () => {
    const proof = await issue('ada@example.invalid');
    db.calls.length = 0;
    await create('ada@example.invalid', { kind: 'registration-proof', proof });
    const sqls = db.calls.map((c) => c.sql);
    const lock = sqls.findIndex((s) => s.includes('pg_advisory_xact_lock(hashtext(lower($1)))'));
    const check = sqls.findIndex((s) => /FROM members WHERE lower\(email\) = lower\(\$1\)/.test(s));
    const insert = sqls.findIndex((s) => /^\s*INSERT INTO members/.test(s));
    expect(lock).toBeGreaterThanOrEqual(0);
    expect(check).toBeGreaterThan(lock);
    expect(insert).toBeGreaterThan(check);
    expect(db.calls[lock].params).toEqual(['ada@example.invalid']);
  });

  it('the lock key is the lower-cased email, so case variants share one lock', async () => {
    await create('ADA@Example.invalid', verified('ADA@Example.invalid'));
    const lock = db.calls.find((c) => c.sql.includes('pg_advisory_xact_lock'))!;
    expect(lock.params).toEqual(['ada@example.invalid']);
  });
});

describe('refusals share one shape', () => {
  it('missing proof, bad proof and duplicate email differ only in code and message', async () => {
    const shapes: string[][] = [];
    const record = async (error: unknown) => {
      const res = memberCreationRefusalResponse(error)!;
      shapes.push(Object.keys(await res.json()).sort());
      return res.status;
    };
    expect(await record(new MemberCreationRefused('EMAIL_PROOF_REQUIRED'))).toBe(403);
    expect(await record(new MemberCreationRefused('ACCOUNT_CREATION_REFUSED'))).toBe(409);
    expect(await record(new RegistrationProofError('REGISTRATION_PROOF_EMAIL_MISMATCH', 'x'))).toBe(403);
    expect(await record(new RegistrationProofError('REGISTRATION_PROOF_CONSUMED', 'x'))).toBe(409);
    for (const shape of shapes) expect(shape).toEqual(shapes[0]);
    expect(shapes[0]).toEqual(['code', 'error', 'reason', 'success']);
  });

  it('the duplicate refusal tells the person to sign in and does not mention the email', async () => {
    const body = await memberCreationRefusalResponse(new MemberCreationRefused('ACCOUNT_CREATION_REFUSED'))!.json();
    expect(body.error).toMatch(/sign in/i);
    expect(body.error).not.toMatch(/@|exists|already registered/i);
  });

  it('returns null for errors that are not creation refusals', () => {
    expect(memberCreationRefusalResponse(new Error('boom'))).toBeNull();
  });
});
