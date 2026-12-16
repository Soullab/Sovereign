/**
 * TEAM-INVITE-MAIL-01 — admission for `invite:team`, its routing in sendEmail, and proof that it
 * never touches the sign-in budget. The database is scripted; no real mail is sent.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

type Q = (sql: string, params?: unknown[]) => Promise<{ rows: unknown[]; rowCount: number }>;
const mockQuery = jest.fn<(sql: string, params?: unknown[]) => void>();
const mockTransaction = jest.fn<(fn: (c: { query: Q }) => Promise<unknown>) => Promise<unknown>>();
const mockCanInvite = jest.fn<(teamId: string, memberId: string) => Promise<boolean>>();
const mockNotify = jest.fn<(a: unknown) => Promise<void>>();

jest.mock('@/lib/db/postgres', () => ({
  transaction: (fn: (c: { query: Q }) => Promise<unknown>) => mockTransaction(fn),
}));
jest.mock('@/lib/team/teamMembership', () => ({
  canInviteToTeam: (t: string, m: string) => mockCanInvite(t, m),
}));
jest.mock('../ledger', () => ({
  openAttempt: async () => 'attempt',
  settleAttempt: async () => undefined,
  stateForFailure: () => 'refused',
}));
jest.mock('@/lib/ops/mailTransportAlert.server', () => ({
  notifyMailTransportDown: (a: unknown) => mockNotify(a),
}));

import {
  reserveTeamInviteSend,
  TEAM_INVITE_MAIL_GLOBAL_CAPACITY,
  TEAM_INVITE_MAIL_PER_INVITER_PER_DAY,
  TEAM_INVITE_MAIL_PER_TEAM_PER_DAY,
  TEAM_INVITE_MAIL_PER_INVITE,
} from '../teamInviteMailCapacity';
import { MANAGED_AUTH_CAPACITY, reserveManagedAuthSend } from '../senderCapacity';
import { classifyProviderError, sendEmail } from '../sendEmail';
import { isRecipientSideSmtpRejection } from '../teamInviteClassify';
import { SmtpProvider } from '../providers/SmtpProvider';
import type { EmailProvider } from '../providers/types';

const TEAM = '22222222-2222-4222-8222-222222222222';
const OTHER_TEAM = '99999999-9999-4999-8999-999999999999';
const INVITER = '11111111-1111-4111-8111-111111111111';
const INVITE = '33333333-3333-4333-8333-333333333333';
const FROM = 'Soullab <noreply@soullab.life>';
const RECIPIENT = 'guest@example.invalid';

const inviteReq = (over: Record<string, unknown> = {}) => ({
  purpose: 'invite:team', from: FROM, to: RECIPIENT,
  context: { teamId: TEAM, inviterId: INVITER, inviteId: INVITE },
  ...over,
});

interface Script {
  invite?: { email?: string | null; team_id?: string | null; accepted_at?: string | null; live?: boolean } | null;
  grant?: { approved_at: string | null; revoked_at: string | null } | null;
  inWindow?: number; total?: number;
  inviterDay?: number; teamDay?: number; minute?: number; day?: number;
  fail?: boolean;
}
const approvedGrant = { approved_at: '2026-01-01T00:00:00Z', revoked_at: null };
const liveInvite = { email: RECIPIENT, team_id: TEAM, accepted_at: null, live: true };

function db(s: Script = {}) {
  const script = { invite: liveInvite, grant: approvedGrant, ...s };
  mockTransaction.mockImplementation(async (fn) => {
    if (script.fail) throw new Error('db down');
    return fn({
      query: async (sql: string, params?: unknown[]) => {
        mockQuery(sql, params);
        if (sql.includes('pg_advisory_xact_lock')) return { rows: [], rowCount: 0 };
        if (sql.includes('FROM team_invites')) {
          return { rows: script.invite ? [script.invite] : [], rowCount: script.invite ? 1 : 0 };
        }
        if (sql.includes('colab_invite_mail_grants')) {
          return { rows: script.grant ? [script.grant] : [], rowCount: script.grant ? 1 : 0 };
        }
        if (sql.includes('in_window')) {
          return { rows: [{ in_window: String(script.inWindow ?? 0), total: String(script.total ?? 0) }], rowCount: 1 };
        }
        if (sql.includes('inviter_day')) {
          return {
            rows: [{ inviter_day: String(script.inviterDay ?? 0), team_day: String(script.teamDay ?? 0), all_minute: String(script.minute ?? 0), all_day: String(script.day ?? 0) }],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 1 }; // INSERT
      },
    });
  });
}
const inserted = () => mockQuery.mock.calls.some((c) => String(c[0]).includes('INSERT INTO team_invite_mail_reservations'));
const flush = () => new Promise((r) => setImmediate(r));

beforeEach(() => {
  mockQuery.mockReset();
  mockTransaction.mockReset();
  mockCanInvite.mockReset().mockResolvedValue(true);
  mockNotify.mockReset().mockResolvedValue(undefined);
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

describe('limits are the founder-directed constants', () => {
  it('5/min and 50/day overall, 20/day per inviter, 20/day per Co-Lab, 1 per 24h and 3 total per invite', () => {
    expect(TEAM_INVITE_MAIL_GLOBAL_CAPACITY).toEqual({ perMinute: 5, perDay: 50 });
    expect(TEAM_INVITE_MAIL_PER_INVITER_PER_DAY).toBe(20);
    expect(TEAM_INVITE_MAIL_PER_TEAM_PER_DAY).toBe(20);
    expect(TEAM_INVITE_MAIL_PER_INVITE).toMatchObject({ windowHours: 24, maxInWindow: 1, maxTotal: 3 });
  });
  it('leaves the sign-in budget untouched (30/min, 500/day)', () => {
    expect(MANAGED_AUTH_CAPACITY).toEqual({ perMinute: 30, perDay: 500 });
  });
});

describe('reserveTeamInviteSend — success', () => {
  it('admits a pending, unexpired invite for this Co-Lab and records one reservation', async () => {
    db();
    expect(await reserveTeamInviteSend(inviteReq())).toEqual({ admitted: true });
    expect(inserted()).toBe(true);
    expect(mockCanInvite).toHaveBeenCalledWith(TEAM, INVITER);
  });
  it('takes only its own advisory lock (1179796564, 3)', async () => {
    db();
    await reserveTeamInviteSend(inviteReq());
    const locks = mockQuery.mock.calls.filter((c) => String(c[0]).includes('pg_advisory'));
    expect(locks).toHaveLength(1);
    expect(locks[0][1]).toEqual([1179796564, 3]);
  });
  it('stores ids and timestamps only: no address, subject or body', async () => {
    db();
    await reserveTeamInviteSend(inviteReq());
    const insert = mockQuery.mock.calls.find((c) => String(c[0]).includes('INSERT INTO team_invite_mail_reservations'))!;
    expect(String(insert[0])).not.toMatch(/recipient_email|email|subject|body|message/i);
    expect(JSON.stringify(insert[1])).not.toContain('@');
    expect(JSON.stringify(insert[1])).not.toContain(RECIPIENT);
  });
});

describe('reserveTeamInviteSend — authorization re-checked at admission', () => {
  it('refuses an inviter who is no longer an owner/admin of the Co-Lab, before any reservation', async () => {
    db();
    mockCanInvite.mockResolvedValue(false);
    expect(await reserveTeamInviteSend(inviteReq())).toMatchObject({
      admitted: false, kind: 'provider_error', code: 'team_invite_not_sendable',
    });
    expect(mockTransaction).not.toHaveBeenCalled();
    expect(inserted()).toBe(false);
  });
  it.each([
    ['revoked (row deleted)', { invite: null }],
    ['already accepted', { invite: { ...liveInvite, accepted_at: '2026-01-01T00:00:00Z' } }],
    ['expired', { invite: { ...liveInvite, live: false } }],
    ['for a different Co-Lab', { invite: { ...liveInvite, team_id: OTHER_TEAM } }],
    ['a legacy invite with no Co-Lab', { invite: { ...liveInvite, team_id: null } }],
    ['for a different recipient', { invite: { ...liveInvite, email: 'someone-else@example.invalid' } }],
  ] as Array<[string, Script]>)('refuses an invite that is %s', async (_label, script) => {
    db(script);
    expect(await reserveTeamInviteSend(inviteReq())).toMatchObject({
      admitted: false, kind: 'provider_error', code: 'team_invite_not_sendable',
    });
    expect(inserted()).toBe(false);
  });
  it('compares addresses case-insensitively, against the lower-cased recipient', async () => {
    db({ invite: { ...liveInvite, email: 'Guest@Example.Invalid' } });
    expect(await reserveTeamInviteSend(inviteReq({ to: 'GUEST@example.invalid' }))).toEqual({ admitted: true });
  });
});

describe('reserveTeamInviteSend — founder approval of the Co-Lab', () => {
  it.each([
    ['has no grant row', { grant: null }],
    ['was revoked', { grant: { approved_at: '2026-01-01T00:00:00Z', revoked_at: '2026-02-01T00:00:00Z' } }],
    ['has a row that was never approved', { grant: { approved_at: null, revoked_at: null } }],
  ] as Array<[string, Script]>)('an unapproved Co-Lab (%s) is refused, non-paging, with no reservation', async (_l, script) => {
    db(script);
    expect(await reserveTeamInviteSend(inviteReq())).toMatchObject({
      admitted: false, kind: 'provider_error', code: 'team_invite_colab_not_approved', retryable: false,
    });
    expect(inserted()).toBe(false);
  });
  it('an approved Co-Lab is admitted, and the grant is read for the invite\'s own Co-Lab', async () => {
    db();
    expect(await reserveTeamInviteSend(inviteReq())).toEqual({ admitted: true });
    const q = mockQuery.mock.calls.find((c) => String(c[0]).includes('colab_invite_mail_grants'))!;
    expect(q[1]).toEqual([TEAM]);
  });
  it('is checked under the advisory lock and before any count or insert', async () => {
    db();
    await reserveTeamInviteSend(inviteReq());
    const sqls = mockQuery.mock.calls.map((c) => String(c[0]));
    const lock = sqls.findIndex((q) => q.includes('pg_advisory_xact_lock'));
    const grant = sqls.findIndex((q) => q.includes('colab_invite_mail_grants'));
    expect(lock).toBe(0);
    expect(grant).toBeGreaterThan(lock);
    expect(grant).toBeLessThan(sqls.findIndex((q) => q.includes('in_window')));
    expect(grant).toBeLessThan(sqls.findIndex((q) => q.includes('INSERT INTO')));
  });
  it('an approved Co-Lab does not escape the limits', async () => {
    db({ inWindow: 1 });
    expect(await reserveTeamInviteSend(inviteReq())).toMatchObject({ code: 'team_invite_duplicate' });
  });
});

describe('reserveTeamInviteSend — scope', () => {
  it.each([
    ['another invite purpose', { purpose: 'invite:beta' }],
    ['the sign-in purpose', { purpose: 'auth:email-code' }],
    ['a broadcast purpose', { purpose: 'broadcast:update' }],
    ['a foreign sender', { from: 'Kelly <kelly@soullab.life>' }],
    ['two recipients', { to: [RECIPIENT, 'b@example.invalid'] }],
    ['a display-name recipient', { to: `Guest <${RECIPIENT}>` }],
    ['no context', { context: undefined }],
    ['a non-uuid team', { context: { teamId: 'not-a-uuid', inviterId: INVITER, inviteId: INVITE } }],
    ['an invite with no invite id', { context: { teamId: TEAM, inviterId: INVITER } }],
  ])('refuses %s before touching the database', async (_label, over) => {
    db();
    expect(await reserveTeamInviteSend(inviteReq(over as Record<string, unknown>))).toMatchObject({
      admitted: false, kind: 'provider_error', code: 'team_invite_scope_refused',
    });
    expect(mockTransaction).not.toHaveBeenCalled();
    expect(mockCanInvite).not.toHaveBeenCalled();
  });
});

describe('reserveTeamInviteSend — quotas (rate_limited, never a transport-wide kind)', () => {
  it('suppresses a second email for the same invite inside 24 hours', async () => {
    db({ inWindow: 1, total: 1 });
    expect(await reserveTeamInviteSend(inviteReq())).toMatchObject({
      admitted: false, kind: 'rate_limited', code: 'team_invite_duplicate', retryable: false,
    });
    expect(inserted()).toBe(false);
  });
  it('stops after three emails in total for one invite, even outside the window', async () => {
    db({ inWindow: 0, total: 3 });
    expect(await reserveTeamInviteSend(inviteReq())).toMatchObject({
      admitted: false, kind: 'rate_limited', code: 'team_invite_limit_reached', retryable: false,
    });
    db({ inWindow: 0, total: 2 });
    expect(await reserveTeamInviteSend(inviteReq())).toEqual({ admitted: true });
  });
  it('limits one inviter to 20 a day', async () => {
    db({ inviterDay: TEAM_INVITE_MAIL_PER_INVITER_PER_DAY });
    expect(await reserveTeamInviteSend(inviteReq())).toMatchObject({ admitted: false, kind: 'rate_limited', code: 'team_invite_rate_limited' });
    expect(inserted()).toBe(false);
  });
  it('limits one Co-Lab to 20 a day across all its inviters', async () => {
    db({ teamDay: TEAM_INVITE_MAIL_PER_TEAM_PER_DAY });
    expect(await reserveTeamInviteSend(inviteReq())).toMatchObject({
      admitted: false, kind: 'rate_limited', code: 'team_invite_rate_limited',
    });
    expect(inserted()).toBe(false);
    const q = mockQuery.mock.calls.find((c) => String(c[0]).includes('team_day'))!;
    expect(String(q[0])).toMatch(/team_id = \$2/);
    expect(q[1]).toEqual([INVITER, TEAM]);
  });
  it('limits all Co-Lab invitation mail to 50 a day and 5 a minute', async () => {
    db({ day: TEAM_INVITE_MAIL_GLOBAL_CAPACITY.perDay });
    expect(await reserveTeamInviteSend(inviteReq())).toMatchObject({ admitted: false, kind: 'rate_limited', code: 'team_invite_rate_limited' });
    db({ minute: TEAM_INVITE_MAIL_GLOBAL_CAPACITY.perMinute });
    expect(await reserveTeamInviteSend(inviteReq())).toMatchObject({ admitted: false, kind: 'rate_limited', code: 'team_invite_rate_limited' });
    expect(inserted()).toBe(false);
  });
  it('counts only its own table', async () => {
    db();
    await reserveTeamInviteSend(inviteReq());
    const counts = mockQuery.mock.calls.filter((c) => String(c[0]).includes('COUNT(*)'));
    expect(counts.length).toBeGreaterThan(0);
    for (const c of counts) expect(String(c[0])).toContain('FROM team_invite_mail_reservations');
  });
});

describe('reserveTeamInviteSend — call order', () => {
  it('takes the advisory lock BEFORE validating, counting or inserting, all in one transaction', async () => {
    db();
    await reserveTeamInviteSend(inviteReq());
    expect(mockTransaction).toHaveBeenCalledTimes(1);
    const sqls = mockQuery.mock.calls.map((c) => String(c[0]));
    const lock = sqls.findIndex((q) => q.includes('pg_advisory_xact_lock'));
    expect(lock).toBe(0);
    for (const needle of ['FROM team_invites', 'in_window', 'inviter_day', 'INSERT INTO team_invite_mail_reservations']) {
      const i = sqls.findIndex((q) => q.includes(needle));
      expect(i).toBeGreaterThan(lock);
    }
    // counts precede the insert
    expect(sqls.findIndex((q) => q.includes('inviter_day'))).toBeLessThan(
      sqls.findIndex((q) => q.includes('INSERT INTO')),
    );
  });
});

describe('reserveTeamInviteSend — fails closed', () => {
  it('a database error is a refusal, not an admission, and is not transport-wide', async () => {
    db({ fail: true });
    expect(await reserveTeamInviteSend(inviteReq())).toMatchObject({
      admitted: false, kind: 'provider_error', code: 'team_invite_capacity_unavailable',
    });
  });
  it('an unreadable count is a refusal', async () => {
    mockTransaction.mockImplementation(async (fn) =>
      fn({
        query: async (sql: string) => {
          mockQuery(sql);
          if (sql.includes('FROM team_invites')) return { rows: [liveInvite], rowCount: 1 };
          if (sql.includes('colab_invite_mail_grants')) return { rows: [approvedGrant], rowCount: 1 };
          if (sql.includes('in_window')) return { rows: [{ in_window: 'NaN', total: '0' }], rowCount: 1 };
          return { rows: [], rowCount: 0 };
        },
      }));
    expect(await reserveTeamInviteSend(inviteReq())).toMatchObject({ admitted: false, code: 'team_invite_capacity_unavailable' });
    expect(inserted()).toBe(false);
  });
  it('canInviteToTeam failing closed (false) means no reservation', async () => {
    db();
    mockCanInvite.mockResolvedValue(false);
    expect((await reserveTeamInviteSend(inviteReq())).admitted).toBe(false);
  });
});

describe('sendEmail routing for invite:team', () => {
  const mockSend = jest.fn<(m: unknown) => Promise<unknown>>();
  const smtp = { name: 'smtp', isConfigured: () => true, send: (m: unknown) => mockSend(m) } as unknown as EmailProvider;
  beforeEach(() => { mockSend.mockReset(); });

  const go = (extra: Record<string, unknown> = {}) =>
    sendEmail({
      purpose: 'invite:team', from: FROM, to: RECIPIENT, subject: 's', html: '<p>h</p>', provider: smtp,
      teamInvite: { teamId: TEAM, inviterId: INVITER, inviteId: INVITE },
      ...extra,
    });

  it('an admitted invite is sent once and reported as sent (accepted by the provider)', async () => {
    db();
    mockSend.mockResolvedValue({ accepted: true, providerMessageId: 'id-1' });
    const r = await go();
    expect(r).toMatchObject({ success: true, id: 'id-1' });
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['unauthorized inviter', () => mockCanInvite.mockResolvedValue(false), 'team_invite_not_sendable'],
    ['revoked invite', () => db({ invite: null }), 'team_invite_not_sendable'],
    ['expired invite', () => db({ invite: { ...liveInvite, live: false } }), 'team_invite_not_sendable'],
    ['accepted invite', () => db({ invite: { ...liveInvite, accepted_at: 'x' } }), 'team_invite_not_sendable'],
    ['wrong Co-Lab', () => db({ invite: { ...liveInvite, team_id: OTHER_TEAM } }), 'team_invite_not_sendable'],
    ['wrong recipient', () => db({ invite: { ...liveInvite, email: 'other@example.invalid' } }), 'team_invite_not_sendable'],
    ['unapproved Co-Lab', () => db({ grant: null }), 'team_invite_colab_not_approved'],
    ['revoked Co-Lab approval', () => db({ grant: { approved_at: 'x', revoked_at: 'y' } }), 'team_invite_colab_not_approved'],
    ['duplicate inside the window', () => db({ inWindow: 1 }), 'team_invite_duplicate'],
    ['per-invite total', () => db({ total: 3 }), 'team_invite_limit_reached'],
    ['per-Co-Lab daily quota', () => db({ teamDay: 20 }), 'team_invite_rate_limited'],
    ['per-inviter quota', () => db({ inviterDay: 20 }), 'team_invite_rate_limited'],
    ['global daily quota', () => db({ day: 50 }), 'team_invite_rate_limited'],
    ['global minute quota', () => db({ minute: 5 }), 'team_invite_rate_limited'],
    ['database error', () => db({ fail: true }), 'team_invite_capacity_unavailable'],
  ] as Array<[string, () => void, string]>)(
    '%s: no provider call, distinct code, and no "email transport down" page',
    async (_label, arrange, code) => {
      db();
      arrange();
      const r = await go();
      expect(r.success).toBe(false);
      expect(r.providerCode).toBe(code);
      expect(['rate_limited', 'provider_error']).toContain(r.failureKind);
      expect(mockSend).not.toHaveBeenCalled();
      await flush();
      expect(mockNotify).not.toHaveBeenCalled();
      expect(console.error).not.toHaveBeenCalledWith(expect.stringContaining('TRANSPORT_DOWN'));
    },
  );

  it('a send with no invitation context is refused with no provider call', async () => {
    db();
    const r = await go({ teamInvite: undefined });
    expect(r).toMatchObject({ success: false, providerCode: 'team_invite_scope_refused' });
    expect(mockSend).not.toHaveBeenCalled();
    expect(inserted()).toBe(false);
  });

  it('a duplicate or limit refusal is not retryable shortly; only the per-minute limit is', async () => {
    db({ inWindow: 1 });
    expect((await go()).retryable).toBe(false);
    db({ minute: 5 });
    expect((await go()).retryable).toBe(true);
  });

  it('a real provider auth failure is still classified, still retried by nobody, and still pages', async () => {
    db();
    mockSend.mockResolvedValue({ accepted: false, rawError: { code: 'EAUTH', message: 'bad credentials' } });
    const r = await go();
    expect(r).toMatchObject({ success: false, failureKind: 'provider_auth', ourFault: true });
    expect(mockSend).toHaveBeenCalledTimes(1);
    await flush();
    expect(mockNotify).toHaveBeenCalledTimes(1);
  });

  it('a transport exception is still classified as before', async () => {
    db();
    mockSend.mockRejectedValue(new Error('socket hang up'));
    const r = await go();
    expect(r).toMatchObject({ success: false, failureKind: 'exception', retryable: false });
  });

  it('is gated on a non-smtp provider too (no bypass in dev)', async () => {
    const memory = { name: 'memory', isConfigured: () => true, send: (m: unknown) => mockSend(m) } as unknown as EmailProvider;
    db({ invite: null });
    expect(await go({ provider: memory })).toMatchObject({ success: false, providerCode: 'team_invite_not_sendable' });
    expect(mockSend).not.toHaveBeenCalled();
  });
});

describe('recipient-side SMTP rejections (invite:team only)', () => {
  const mockSend = jest.fn<(m: unknown) => Promise<unknown>>();
  const smtp = { name: 'smtp', isConfigured: () => true, send: (m: unknown) => mockSend(m) } as unknown as EmailProvider;
  const memory = { name: 'memory', isConfigured: () => true, send: (m: unknown) => mockSend(m) } as unknown as EmailProvider;
  beforeEach(() => { mockSend.mockReset(); (console.error as unknown as jest.Mock).mockClear(); });

  const MESSAGES = [
    '550 5.1.1 Recipient address rejected: Domain not found',
    '550 5.1.1 <guest@example.invalid>: user unknown',
    '550 5.1.1 Mailbox unavailable',
    '550 No such user here',
  ];
  const rejection = (message: string) => ({ accepted: false, rawError: { code: 'EENVELOPE', responseCode: 550, message } });
  const go = () => sendEmail({
    purpose: 'invite:team', from: FROM, to: RECIPIENT, subject: 's', html: 'h', provider: smtp,
    teamInvite: { teamId: TEAM, inviterId: INVITER, inviteId: INVITE },
  });

  it.each(MESSAGES)('%s -> a per-recipient failure: no TRANSPORT_DOWN, no page', async (message) => {
    db();
    mockSend.mockResolvedValue(rejection(message));
    const r = await go();
    expect(r).toMatchObject({ success: false, failureKind: 'invalid_recipient', ourFault: false, retryable: false });
    await flush();
    expect(mockNotify).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalledWith(expect.stringContaining('TRANSPORT_DOWN'));
  });

  it.each(MESSAGES)('the generic classifier still reads "%s" as it always did (only invite:team is changed)', (message) => {
    // Same text, no invite purpose: unchanged classification for sign-in and practitioner mail.
    const generic = classifyProviderError({ code: 'EENVELOPE', responseCode: 550, message }).kind;
    expect(['provider_config', 'provider_error']).toContain(generic);
  });

  it('a non-invite purpose with the domain-not-found text is still transport-wide and still pages', async () => {
    mockSend.mockResolvedValue(rejection('550 5.1.1 Recipient address rejected: Domain not found'));
    const r = await sendEmail({ purpose: 'notify:something', from: FROM, to: RECIPIENT, subject: 's', html: 'h', provider: memory });
    expect(r.failureKind).toBe('provider_config');
    await flush();
    expect(mockNotify).toHaveBeenCalledTimes(1);
  });

  it.each([
    '535 5.7.8 Authentication credentials invalid',
    '550 5.7.1 Sender address rejected: Domain not found',
    '554 5.7.1 Relay access denied',
    '451 4.7.1 Too many messages, rate limit exceeded',
  ])('a message implicating the sender, auth, relay or throttling is NOT treated as recipient-side: %s', async (message) => {
    expect(isRecipientSideSmtpRejection({ responseCode: 550, message })).toBe(false);
    db();
    mockSend.mockResolvedValue(rejection(message));
    const r = await go();
    expect(r.failureKind).not.toBe('invalid_recipient');
  });

  it('EAUTH is never recipient-side, even with recipient words in the text', () => {
    expect(isRecipientSideSmtpRejection({ code: 'EAUTH', message: 'recipient user unknown' })).toBe(false);
  });
});

describe('sign-in reliability: invitations never touch the sign-in budget', () => {
  const mockSend = jest.fn<(m: unknown) => Promise<unknown>>();
  const smtp = { name: 'smtp', isConfigured: () => true, send: (m: unknown) => mockSend(m) } as unknown as EmailProvider;
  beforeEach(() => { mockSend.mockReset(); });

  it('an invitation send never reads auth_email_challenges nor takes the auth lock', async () => {
    db();
    mockSend.mockResolvedValue({ accepted: true, providerMessageId: 'id-2' });
    await sendEmail({
      purpose: 'invite:team', from: FROM, to: RECIPIENT, subject: 's', html: 'h', provider: smtp,
      teamInvite: { teamId: TEAM, inviterId: INVITER, inviteId: INVITE },
    });
    expect(mockQuery.mock.calls.some((c) => String(c[0]).includes('auth_email_challenges'))).toBe(false);
    expect(mockQuery.mock.calls.some((c) => String(c[0]).includes('smtp_reserved_at'))).toBe(false);
    expect(mockQuery.mock.calls.some((c) => JSON.stringify(c[1] ?? []).includes('[1179796564,1]'))).toBe(false);
    expect(mockQuery.mock.calls.some((c) => String(c[0]).includes('practitioner_mail'))).toBe(false);
  });

  it('exhausting the invitation budget does not change what sign-in admission does', async () => {
    db({ day: 50, minute: 5, inviterDay: 20, teamDay: 20 });
    const refused = await sendEmail({
      purpose: 'invite:team', from: FROM, to: RECIPIENT, subject: 's', html: 'h', provider: smtp,
      teamInvite: { teamId: TEAM, inviterId: INVITER, inviteId: INVITE },
    });
    expect(refused.success).toBe(false);

    // Sign-in admission with its own (scripted, healthy) challenge: admitted, and it queries only
    // its own table. The invitation reservations are not consulted at all.
    mockQuery.mockReset();
    const CHALLENGE = '55555555-5555-4555-8555-555555555555';
    mockTransaction.mockImplementation(async (fn) =>
      fn({
        query: async (sql: string) => {
          mockQuery(sql);
          if (sql.includes('FOR UPDATE')) return { rows: [{ id: CHALLENGE }], rowCount: 1 };
          if (sql.includes('minute_count')) return { rows: [{ minute_count: '0', day_count: '0' }], rowCount: 1 };
          return { rows: [{ id: CHALLENGE }], rowCount: 1 };
        },
      }));
    expect(await reserveManagedAuthSend({
      purpose: 'auth:email-code', from: FROM, to: 'member@example.invalid',
      correlationId: CHALLENGE, idempotencyKey: `AUTH_CODE:${CHALLENGE}`,
    })).toEqual({ admitted: true });
    expect(mockQuery.mock.calls.some((c) => String(c[0]).includes('team_invite_mail_reservations'))).toBe(false);
  });

  it.each(['invite:team', 'invite:beta', 'broadcast:update', 'practitioner:made-up'])(
    'the sign-in admission still refuses %s',
    async (purpose) => {
      mockTransaction.mockImplementation(async () => { throw new Error('must not be reached'); });
      expect(await reserveManagedAuthSend({
        purpose, from: FROM, to: RECIPIENT, correlationId: INVITE, idempotencyKey: `AUTH_CODE:${INVITE}`,
      })).toMatchObject({ admitted: false, code: 'smtp_scope_refused' });
    },
  );

  it.each(['invite:beta', 'broadcast:update'])(
    'sendEmail on smtp still refuses %s with no provider call and no invitation admission',
    async (purpose) => {
      db();
      const r = await sendEmail({ purpose, from: FROM, to: RECIPIENT, subject: 's', html: 'h', provider: smtp });
      expect(r).toMatchObject({ success: false, providerCode: 'smtp_scope_refused' });
      expect(mockSend).not.toHaveBeenCalled();
      expect(mockQuery.mock.calls.some((c) => String(c[0]).includes('team_invite_mail_reservations'))).toBe(false);
    },
  );
});

describe('SmtpProvider purpose allowlist', () => {
  function provider() {
    process.env.SMTP_HOST = 'smtp.protonmail.ch';
    process.env.SMTP_USER = 'noreply@soullab.life';
    process.env.SMTP_PASSWORD = 'fictional';
    return new SmtpProvider();
  }
  const msg = (purpose: string, from = FROM) => ({ purpose, from, to: RECIPIENT, subject: 's', text: 't' });

  it('still refuses every other invite purpose, broadcast, and a foreign sender for invite:team', async () => {
    const p = provider();
    for (const m of [
      msg('invite:beta'), msg('invite:gift'), msg('invite:steward'), msg('broadcast:update'),
      msg('invite:team', 'x <kelly@soullab.life>'),
    ]) {
      expect(await p.send(m)).toMatchObject({ accepted: false, rawError: { name: 'smtp_sender_or_purpose_mismatch' } });
    }
  });

  it('lets invite:team from the managed mailbox past the scope check (transport stubbed, nothing sent)', async () => {
    const p = provider();
    const sendMail = jest.fn(async () => ({ messageId: '<m@x>', accepted: [RECIPIENT], rejected: [] }));
    jest.spyOn(p as unknown as { getTransporter: () => unknown }, 'getTransporter').mockReturnValue({ sendMail });
    expect(await p.send(msg('invite:team'))).toMatchObject({ accepted: true });
    expect(sendMail).toHaveBeenCalledTimes(1);
  });
});

describe('recipient-side classifier — never demotes our own or the relay\'s refusal', () => {
  it.each([
    '550 5.7.1 Recipient address rejected: Access denied',
    '554 Recipient address rejected: restricted',
    '550 Recipient address rejected: account suspended',
    '550 Recipient address rejected: sending disabled',
    '452 Recipient address rejected: daily limit exceeded',
    '550 Recipient address rejected: policy violation',
    'server rejected 1 recipient(s)',
  ])('"%s" is NOT treated as a bad address', (message) => {
    expect(isRecipientSideSmtpRejection({ message })).toBe(false);
  });

  it.each([
    '550 5.1.1 Recipient address rejected: User unknown',
    '550 5.1.2 Recipient address rejected: Domain not found',
    '550 5.1.1 <x>: no such user here',
  ])('"%s" IS a bad address', (message) => {
    expect(isRecipientSideSmtpRejection({ message })).toBe(true);
  });
});
