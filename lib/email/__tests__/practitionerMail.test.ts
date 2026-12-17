/**
 * PRACTITIONER-MAIL-01 — admission, sendEmail routing and the SMTP purpose allowlist.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

type Q = (sql: string, params?: unknown[]) => Promise<{ rows: unknown[]; rowCount: number }>;
const mockQuery = jest.fn<(sql: string, params?: unknown[]) => void>();
const mockTransaction = jest.fn<(fn: (c: { query: Q }) => Promise<unknown>) => Promise<unknown>>();
jest.mock('@/lib/db/postgres', () => ({
  transaction: (fn: (c: { query: Q }) => Promise<unknown>) => mockTransaction(fn),
}));
jest.mock('../ledger', () => ({
  openAttempt: async () => 'attempt',
  settleAttempt: async () => undefined,
  stateForFailure: () => 'refused',
}));
jest.mock('@/lib/ops/mailTransportAlert.server', () => ({ notifyMailTransportDown: async () => undefined }));

import {
  reservePractitionerSend,
  PRACTITIONER_MAIL_GLOBAL_CAPACITY,
} from '../practitionerMailCapacity';
import { sendEmail } from '../sendEmail';
import { SmtpProvider } from '../providers/SmtpProvider';
import type { EmailProvider } from '../providers/types';

const PID = '11111111-1111-4111-8111-111111111111';
const FROM = 'Ada via Soullab <noreply@soullab.life>';
const base = { practitionerId: PID, purpose: 'practitioner:scheduled-send', from: FROM, to: 'client@example.invalid' };

/** Scripted DB: grant row + usage counts. */
function db(opts: { grant?: { status: string; daily_limit: number } | null; own?: number; minute?: number; day?: number; fail?: boolean }) {
  mockTransaction.mockImplementation(async (fn) => {
    if (opts.fail) throw new Error('db down');
    return fn({
      query: async (sql: string, params?: unknown[]) => {
        mockQuery(sql, params);
        if (sql.includes('pg_advisory_xact_lock')) return { rows: [], rowCount: 0 };
        if (sql.includes('practitioner_mail_grants')) {
          return { rows: opts.grant ? [opts.grant] : [], rowCount: opts.grant ? 1 : 0 };
        }
        if (sql.includes('COUNT(*)')) {
          return { rows: [{ own_day: String(opts.own ?? 0), all_minute: String(opts.minute ?? 0), all_day: String(opts.day ?? 0) }], rowCount: 1 };
        }
        return { rows: [], rowCount: 1 }; // INSERT
      },
    });
  });
}
const inserted = () => mockQuery.mock.calls.some((c) => String(c[0]).includes('INSERT INTO practitioner_mail_reservations'));
const approved = { status: 'approved', daily_limit: 50 };

beforeEach(() => {
  mockQuery.mockReset();
  mockTransaction.mockReset();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

describe('reservePractitionerSend', () => {
  it('refuses with practitioner_not_approved when there is no grant', async () => {
    db({ grant: null });
    const r = await reservePractitionerSend(base);
    expect(r).toMatchObject({ admitted: false, code: 'practitioner_not_approved', awaitingApproval: true });
    expect(inserted()).toBe(false);
  });
  it('refuses a revoked grant', async () => {
    db({ grant: { status: 'revoked', daily_limit: 50 } });
    expect(await reservePractitionerSend(base)).toMatchObject({ admitted: false, code: 'practitioner_not_approved' });
  });
  it('admits an approved practitioner and records one reservation', async () => {
    db({ grant: approved });
    expect(await reservePractitionerSend({ ...base, sourceRef: 'abc' })).toEqual({ admitted: true });
    expect(inserted()).toBe(true);
  });
  it('takes the practitioner advisory lock, not the auth one', async () => {
    db({ grant: approved });
    await reservePractitionerSend(base);
    const locks = mockQuery.mock.calls.filter((c) => String(c[0]).includes('pg_advisory'));
    expect(locks).toHaveLength(1);
    expect(locks[0][1]).toEqual([1179796564, 2]);
    expect(mockQuery.mock.calls.some((c) => JSON.stringify(c[1] ?? []) === '[1179796564,1]')).toBe(false);
  });
  it('enforces the per-practitioner daily limit', async () => {
    db({ grant: { status: 'approved', daily_limit: 5 }, own: 5 });
    expect(await reservePractitionerSend(base)).toMatchObject({ admitted: false, code: 'practitioner_daily_limit', kind: 'rate_limited' });
    expect(inserted()).toBe(false);
  });
  it('enforces the global per-day and per-minute ceilings', async () => {
    db({ grant: approved, day: PRACTITIONER_MAIL_GLOBAL_CAPACITY.perDay });
    expect(await reservePractitionerSend(base)).toMatchObject({ admitted: false, code: 'practitioner_capacity' });
    db({ grant: approved, minute: PRACTITIONER_MAIL_GLOBAL_CAPACITY.perMinute });
    expect(await reservePractitionerSend(base)).toMatchObject({ admitted: false, code: 'practitioner_capacity' });
  });
  it('refuses a wrong sender mailbox before touching the database', async () => {
    db({ grant: approved });
    const r = await reservePractitionerSend({ ...base, from: 'Ada <ada@soullab.life>' });
    expect(r).toMatchObject({ admitted: false, code: 'practitioner_scope_refused' });
    expect(mockTransaction).not.toHaveBeenCalled();
  });
  it('refuses multiple recipients, non-practitioner and unregistered purposes, missing practitioner', async () => {
    db({ grant: approved });
    for (const bad of [
      { to: ['a@example.invalid', 'b@example.invalid'] },
      { purpose: 'auth:email-code' },
      { purpose: 'practitioner:unregistered-thing' },
      { practitionerId: undefined },
    ]) {
      expect(await reservePractitionerSend({ ...base, ...bad })).toMatchObject({ admitted: false, code: 'practitioner_scope_refused' });
    }
    expect(mockTransaction).not.toHaveBeenCalled();
  });
  it('fails closed on a database error', async () => {
    db({ fail: true });
    expect(await reservePractitionerSend(base)).toMatchObject({ admitted: false, code: 'practitioner_capacity_unavailable' });
  });
  it('stores no recipient, subject or body in the reservation insert', async () => {
    db({ grant: approved });
    await reservePractitionerSend({ ...base, sourceRef: 'row-1' });
    const insert = mockQuery.mock.calls.find((c) => String(c[0]).includes('INSERT INTO practitioner_mail_reservations'))![0] as string;
    expect(insert).not.toMatch(/recipient|subject|body|email/i);
  });
});

describe('sendEmail routing', () => {
  const mockSend = jest.fn<(m: unknown) => Promise<unknown>>();
  const provider = { name: 'smtp', isConfigured: () => true, send: (m: unknown) => mockSend(m) } as unknown as EmailProvider;
  beforeEach(() => mockSend.mockReset());

  const go = (extra: Record<string, unknown> = {}) =>
    sendEmail({ purpose: 'practitioner:scheduled-send', from: FROM, to: 'client@example.invalid', subject: 's', text: 't', provider, practitionerId: PID, ...extra });

  it('an unapproved practitioner makes no provider call and is flagged awaitingApproval', async () => {
    db({ grant: null });
    const r = await go();
    expect(r).toMatchObject({ success: false, awaitingApproval: true, providerCode: 'practitioner_not_approved' });
    expect(mockSend).not.toHaveBeenCalled();
  });
  it('an approved practitioner is sent through the provider', async () => {
    db({ grant: approved });
    mockSend.mockResolvedValue({ accepted: true, providerMessageId: 'id-1' });
    const r = await go();
    expect(r).toMatchObject({ success: true, id: 'id-1' });
    expect(r.awaitingApproval).toBeUndefined();
  });
  it('a practitioner purpose without practitionerId is refused with no provider call', async () => {
    db({ grant: approved });
    const r = await go({ practitionerId: undefined });
    expect(r.success).toBe(false);
    expect(mockSend).not.toHaveBeenCalled();
  });
  it('a non-smtp provider is still gated for practitioner purposes, and refused without practitionerId', async () => {
    const memory = { name: 'memory', isConfigured: () => true, send: (m: unknown) => mockSend(m) } as unknown as EmailProvider;
    db({ grant: null });
    const r = await go({ provider: memory });
    expect(r).toMatchObject({ success: false, awaitingApproval: true });
    const r2 = await go({ provider: memory, practitionerId: undefined });
    expect(r2.success).toBe(false);
    expect(mockSend).not.toHaveBeenCalled();
  });
  it('a practitioner send never touches auth_email_challenges', async () => {
    db({ grant: approved });
    mockSend.mockResolvedValue({ accepted: true, providerMessageId: 'id-2' });
    await go();
    expect(mockQuery.mock.calls.some((c) => String(c[0]).includes('auth_email_challenges'))).toBe(false);
    expect(mockQuery.mock.calls.some((c) => JSON.stringify(c[1] ?? []) === '[1179796564,1]')).toBe(false);
  });
  it('the auth purpose still takes the auth admission and never the practitioner one', async () => {
    // Auth admission needs a challenge row; with none it refuses with its own code.
    mockTransaction.mockImplementation(async (fn) =>
      fn({ query: async (sql: string) => { mockQuery(sql); return { rows: [], rowCount: 0 }; } }));
    const r = await sendEmail({
      purpose: 'auth:email-code', from: 'Soullab <noreply@soullab.life>', to: 'a@example.invalid',
      subject: 's', text: 't', provider,
      correlationId: '22222222-2222-4222-8222-222222222222',
      idempotencyKey: 'AUTH_CODE:22222222-2222-4222-8222-222222222222',
    });
    expect(r.providerCode).toBe('smtp_challenge_not_sendable');
    expect(mockQuery.mock.calls.some((c) => String(c[0]).includes('practitioner_mail'))).toBe(false);
    expect(mockSend).not.toHaveBeenCalled();
  });
});

describe('SmtpProvider purpose allowlist', () => {
  const msg = (purpose: string, from = FROM) => ({ purpose, from, to: 'c@example.invalid', subject: 's', text: 't' });
  function provider() {
    process.env.SMTP_HOST = 'smtp.protonmail.ch';
    process.env.SMTP_USER = 'noreply@soullab.life';
    process.env.SMTP_PASSWORD = 'fictional';
    return new SmtpProvider();
  }
  it('refuses unregistered purposes and foreign senders before any network call', async () => {
    const p = provider();
    for (const m of [msg('practitioner:made-up'), msg('invite:beta'), msg('practitioner:scheduled-send', 'x <kelly@soullab.life>')]) {
      const r = await p.send(m);
      expect(r).toMatchObject({ accepted: false, rawError: { name: 'smtp_sender_or_purpose_mismatch' } });
    }
  });
});
