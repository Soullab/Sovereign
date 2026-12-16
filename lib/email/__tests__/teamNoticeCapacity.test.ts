import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockQuery = jest.fn<(...args: unknown[]) => Promise<{ rows: unknown[]; rowCount: number }>>();
const mockTransaction = jest.fn<(fn: (client: { query: typeof mockQuery }) => Promise<unknown>) => Promise<unknown>>();
jest.mock('@/lib/db/postgres', () => ({
  transaction: (fn: (client: { query: typeof mockQuery }) => Promise<unknown>) => mockTransaction(fn),
}));

import {
  reserveManagedAuthSend,
  teamNoticeConversationKey,
  teamNoticeIdempotencyKey,
  MANAGED_AUTH_CAPACITY,
  TEAM_NOTICE_CAPACITY,
  TEAM_NOTICE_CAPACITY_CODE,
  TEAM_NOTICE_SUPPRESSED_CODE,
} from '../senderCapacity';

const MEMBER = '0f6c8f1e-5c1a-4a52-9c52-3b2a0e1d7a11';
const THREAD = 'a1b2c3d4-0000-4000-8000-00000000d001';
const CHANNEL = 'a1b2c3d4-0000-4000-8000-00000000c001';
const AUTH_ID = 'df3eeaf5-6bc8-4fb5-b832-c00606ce4148';

function dmRequest(over: Record<string, unknown> = {}) {
  const key = teamNoticeConversationKey('notify:dm', THREAD);
  return {
    purpose: 'notify:dm', from: 'Soullab Team <noreply@soullab.life>', to: 'fiction@example.invalid',
    memberId: MEMBER, correlationId: key,
    idempotencyKey: teamNoticeIdempotencyKey('notify:dm', MEMBER, key), ...over,
  };
}
function mentionRequest(over: Record<string, unknown> = {}) {
  const key = teamNoticeConversationKey('notify:mention', CHANNEL);
  return {
    purpose: 'notify:mention', from: 'Soullab Team <noreply@soullab.life>', to: 'fiction@example.invalid',
    memberId: MEMBER, correlationId: key,
    idempotencyKey: teamNoticeIdempotencyKey('notify:mention', MEMBER, key), ...over,
  };
}
const authRequest = {
  purpose: 'auth:email-code', from: 'Soullab <noreply@soullab.life>', to: 'fiction@example.invalid',
  correlationId: AUTH_ID, idempotencyKey: `AUTH_CODE:${AUTH_ID}`,
};

describe('managed SMTP: team notices', () => {
  let noticeMinute = 0;
  let noticeDay = 0;
  let authMinute = 0;
  let authDay = 0;
  let eligible = true;
  let hasChannelMarker = true;
  let suppressed: unknown = false;

  beforeEach(() => {
    noticeMinute = 0; noticeDay = 0; authMinute = 0; authDay = 0;
    eligible = true; hasChannelMarker = true; suppressed = false;
    mockQuery.mockReset(); mockTransaction.mockReset();
    mockTransaction.mockImplementation(async (fn) => fn({ query: mockQuery }));
    mockQuery.mockImplementation(async (statement) => {
      const sql = String(statement);
      if (sql.includes('pg_advisory_xact_lock')) return { rows: [], rowCount: 1 };
      if (sql.includes('team-notice:scope-dm')) {
        return { rows: eligible ? [{ last_read_at: '2026-12-16T10:00:00Z' }] : [], rowCount: eligible ? 1 : 0 };
      }
      if (sql.includes('team-notice:scope-channel')) {
        return {
          rows: eligible ? [{ last_read_at: hasChannelMarker ? '2026-12-16T10:00:00Z' : null, has_marker: hasChannelMarker }] : [],
          rowCount: eligible ? 1 : 0,
        };
      }
      if (sql.includes('team-notice:debounce')) return { rows: [{ suppressed }], rowCount: 1 };
      if (sql.includes('team-notice:usage')) {
        return { rows: [{ minute_count: String(noticeMinute), day_count: String(noticeDay) }], rowCount: 1 };
      }
      if (sql.includes('team-notice:reserve')) return { rows: [{ id: 'fictional-reservation' }], rowCount: 1 };
      // Sign-in code path (unchanged queries)
      if (sql.includes('minute_count')) return { rows: [{ minute_count: String(authMinute), day_count: String(authDay) }], rowCount: 1 };
      if (sql.includes('SELECT id')) return { rows: [{ id: AUTH_ID }], rowCount: 1 };
      if (sql.includes('UPDATE auth_email_challenges')) return { rows: [{ id: AUTH_ID }], rowCount: 1 };
      throw new Error('Unexpected fictional capacity query');
    });
  });

  const sqlText = () => mockQuery.mock.calls.map(([sql]) => String(sql)).join('\n');

  it('admits a direct-message notice from noreply within budget, and records one reservation', async () => {
    await expect(reserveManagedAuthSend(dmRequest())).resolves.toEqual({ admitted: true });
    expect(mockQuery).toHaveBeenCalledWith('SELECT pg_advisory_xact_lock(1179796564, 2)');
    expect(mockQuery).toHaveBeenLastCalledWith(
      expect.stringContaining('INSERT INTO team_notice_reservations'),
      [MEMBER, 'notify:dm', `dm:${THREAD}`],
    );
  });

  it('admits an @mention notice', async () => {
    await expect(reserveManagedAuthSend(mentionRequest())).resolves.toEqual({ admitted: true });
    expect(mockQuery).toHaveBeenLastCalledWith(
      expect.stringContaining('INSERT INTO team_notice_reservations'),
      [MEMBER, 'notify:mention', `channel:${CHANNEL}`],
    );
  });

  it('never reads or writes the sign-in challenge table for a notice, and uses a distinct lock', async () => {
    await reserveManagedAuthSend(dmRequest());
    expect(sqlText()).not.toContain('auth_email_challenges');
    expect(sqlText()).not.toContain('pg_advisory_xact_lock(1179796564, 1)');
  });

  it.each([
    ['notify:channel purpose', { purpose: 'notify:channel' }],
    ['thread reply purpose (underscore)', { purpose: 'notify:thread_reply' }],
    ['thread reply purpose (dash)', { purpose: 'notify:thread-reply' }],
    ['another notify purpose', { purpose: 'notify:partner' }],
    ['team@ sender (the old, token-less one)', { from: 'Soullab Team <team@soullab.life>' }],
    ['another mailbox', { from: 'Kelly <kelly@soullab.life>' }],
    ['header-injected sender', { from: 'Soullab Team <noreply@soullab.life>\r\nBcc:other@example.invalid' }],
    ['several recipients', { to: ['fiction@example.invalid', 'other@example.invalid'] }],
    ['display-name recipient', { to: 'Alias <fiction@example.invalid>' }],
    ['no recipient member id', { memberId: undefined }],
    ['malformed recipient member id', { memberId: 'not-a-uuid' }],
    ['no conversation key', { correlationId: undefined }],
    ['malformed conversation key', { correlationId: 'dm:not-a-uuid' }],
    ['channel key on a DM purpose', { correlationId: `channel:${CHANNEL}` }],
    ['idempotency key for another recipient', { idempotencyKey: teamNoticeIdempotencyKey('notify:dm', 'ffffffff-0000-4000-8000-000000000001', `dm:${THREAD}`) }],
    ['no idempotency key', { idempotencyKey: undefined }],
  ])('keeps refusing: %s', async (_label, override) => {
    await expect(reserveManagedAuthSend(dmRequest(override))).resolves.toMatchObject({
      admitted: false, kind: 'provider_config', code: 'smtp_scope_refused',
    });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it('refuses a mention with a DM-shaped key', async () => {
    await expect(reserveManagedAuthSend(mentionRequest({ correlationId: `dm:${THREAD}` }))).resolves.toMatchObject({
      admitted: false, code: 'smtp_scope_refused',
    });
  });

  it('refuses unregistered purposes exactly as before (no storage touched)', async () => {
    await expect(reserveManagedAuthSend({ ...authRequest, purpose: 'reminder:session' })).resolves.toMatchObject({
      admitted: false, code: 'smtp_scope_refused',
    });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it('refuses a recipient who is not a team member who can see the conversation', async () => {
    eligible = false;
    await expect(reserveManagedAuthSend(dmRequest())).resolves.toMatchObject({
      admitted: false, code: 'team_notice_recipient_not_eligible',
    });
    expect(sqlText()).not.toContain('INSERT INTO');
  });

  it('suppresses a second notice while the first is unread, without spending budget', async () => {
    suppressed = true;
    await expect(reserveManagedAuthSend(dmRequest())).resolves.toMatchObject({
      admitted: false, code: TEAM_NOTICE_SUPPRESSED_CODE,
    });
    expect(sqlText()).not.toContain('INSERT INTO');
    expect(sqlText()).not.toContain('team-notice:usage');
  });

  it('treats a malformed debounce answer as suppressed, not as permission', async () => {
    suppressed = undefined;
    await expect(reserveManagedAuthSend(dmRequest())).resolves.toMatchObject({ admitted: false, code: TEAM_NOTICE_SUPPRESSED_CODE });
  });

  it('uses the channel read marker when one exists, and the 6 hour window when none does', async () => {
    await reserveManagedAuthSend(mentionRequest());
    expect(sqlText()).toContain('team-notice:debounce-read');
    mockQuery.mockClear();
    hasChannelMarker = false;
    await reserveManagedAuthSend(mentionRequest());
    expect(sqlText()).toContain('team-notice:debounce-window');
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining('debounce-window'), [MEMBER, `channel:${CHANNEL}`, 6]);
  });

  it('uses the DM read marker for direct messages', async () => {
    await reserveManagedAuthSend(dmRequest());
    expect(sqlText()).toContain('team-notice:debounce-read');
  });

  it.each(['minute', 'day'])('refuses notices when the %s allowance is used up, without a reservation', async (window) => {
    if (window === 'minute') noticeMinute = TEAM_NOTICE_CAPACITY.perMinute;
    else noticeDay = TEAM_NOTICE_CAPACITY.perDay;
    await expect(reserveManagedAuthSend(dmRequest())).resolves.toMatchObject({
      admitted: false, kind: 'rate_limited', code: TEAM_NOTICE_CAPACITY_CODE,
    });
    expect(sqlText()).not.toContain('INSERT INTO');
  });

  it('has its own allowance: 10 a minute and 100 a day', () => {
    expect(TEAM_NOTICE_CAPACITY).toEqual({ perMinute: 10, perDay: 100 });
    expect(MANAGED_AUTH_CAPACITY).toEqual({ perMinute: 30, perDay: 500 });
  });

  it('an exhausted notice allowance does not stop a sign-in code', async () => {
    noticeMinute = TEAM_NOTICE_CAPACITY.perMinute;
    noticeDay = TEAM_NOTICE_CAPACITY.perDay;
    await expect(reserveManagedAuthSend(dmRequest())).resolves.toMatchObject({ admitted: false, code: TEAM_NOTICE_CAPACITY_CODE });
    await expect(reserveManagedAuthSend(authRequest)).resolves.toEqual({ admitted: true });
  });

  it('an exhausted sign-in allowance does not stop a notice', async () => {
    authMinute = MANAGED_AUTH_CAPACITY.perMinute;
    authDay = MANAGED_AUTH_CAPACITY.perDay;
    await expect(reserveManagedAuthSend(authRequest)).resolves.toMatchObject({ admitted: false, code: 'smtp_sender_capacity' });
    await expect(reserveManagedAuthSend(dmRequest())).resolves.toEqual({ admitted: true });
  });

  it('leaves the sign-in code path unchanged: same lock, same challenge checks, same budget', async () => {
    await expect(reserveManagedAuthSend(authRequest)).resolves.toEqual({ admitted: true });
    expect(mockQuery).toHaveBeenCalledWith('SELECT pg_advisory_xact_lock(1179796564, 1)');
    expect(mockQuery).toHaveBeenLastCalledWith(expect.stringContaining('SET smtp_reserved_at'), [AUTH_ID]);
    expect(sqlText()).not.toContain('team_notice_reservations');
  });

  it('refuses a sign-in code with a notice-shaped request, and a notice with a sign-in-shaped request', async () => {
    await expect(reserveManagedAuthSend({ ...authRequest, memberId: MEMBER, correlationId: `dm:${THREAD}` })).resolves.toMatchObject({
      admitted: false, code: 'smtp_scope_refused',
    });
    await expect(reserveManagedAuthSend(dmRequest({ correlationId: AUTH_ID, idempotencyKey: `AUTH_CODE:${AUTH_ID}` }))).resolves.toMatchObject({
      admitted: false, code: 'smtp_scope_refused',
    });
  });

  it('fails closed on malformed usage or failed storage', async () => {
    noticeMinute = Number.NaN;
    await expect(reserveManagedAuthSend(dmRequest())).resolves.toMatchObject({ admitted: false, kind: 'provider_error', code: 'team_notice_capacity_unavailable' });
    mockTransaction.mockRejectedValue(new Error('Fictional PG failure'));
    await expect(reserveManagedAuthSend(dmRequest())).resolves.toMatchObject({ admitted: false, kind: 'provider_error', code: 'team_notice_capacity_unavailable' });
  });
});
