/**
 * Team Soullab message notices: DM and @mention emails.
 *
 * Runs the real notification module and the real managed-SMTP admission
 * (reserveManagedAuthSend) against a small in-memory stand-in for Postgres. Only the
 * provider call itself is a stub, so "an email was sent" means admission said yes.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

type Row = Record<string, unknown>;
const THREAD = 'a1b2c3d4-0000-4000-8000-00000000d001';
const CHANNEL = 'a1b2c3d4-0000-4000-8000-00000000c001';
const KELLY = '11111111-0000-4000-8000-000000000001';
const NATHAN = '11111111-0000-4000-8000-000000000002';
const OUTSIDER = '11111111-0000-4000-8000-000000000003';

const db = {
  members: new Map<string, { email: string; name: string | null; username: string }>(),
  teamMembers: new Set<string>(),
  dmReadAt: new Map<string, number | null>(), // member -> last_read_at (ms)
  channelReadAt: new Map<string, number | null>(),
  presenceAt: new Map<string, number>(),
  reservations: [] as Array<{ member: string; purpose: string; key: string; at: number }>,
  prefs: new Map<string, boolean>(), // `${event}:${channel}` -> enabled
};
let now = Date.UTC(2026, 11, 16, 12, 0, 0);
const sent: Array<Record<string, unknown>> = [];

function usage() {
  const day = db.reservations.filter((r) => r.at > now - 24 * 3600_000).length;
  const minute = db.reservations.filter((r) => r.at > now - 60_000).length;
  return { minute_count: String(minute), day_count: String(day) };
}

async function run(sqlRaw: unknown, params: unknown[] = []): Promise<{ rows: Row[]; rowCount: number }> {
  const sql = String(sqlRaw);
  const rows = (r: Row[]) => ({ rows: r, rowCount: r.length });
  if (sql.includes('pg_advisory_xact_lock')) return rows([]);
  // Boundary
  if (sql.includes('team-notice:scope-dm')) {
    const [thread, member, email] = params as string[];
    const m = db.members.get(member);
    const ok = thread === THREAD && m && m.email.toLowerCase() === email && db.teamMembers.has(member) && db.dmReadAt.has(member);
    return rows(ok ? [{ last_read_at: db.dmReadAt.get(member) ?? null }] : []);
  }
  if (sql.includes('team-notice:scope-channel')) {
    const [channel, member, email] = params as string[];
    const m = db.members.get(member);
    const ok = channel === CHANNEL && m && m.email.toLowerCase() === email && db.teamMembers.has(member);
    return rows(ok ? [{ last_read_at: db.channelReadAt.get(member) ?? null, has_marker: db.channelReadAt.has(member) }] : []);
  }
  if (sql.includes('team-notice:debounce-read')) {
    const [member, key, lastRead] = params as [string, string, number | null];
    const hit = db.reservations.some((r) => r.member === member && r.key === key && (lastRead === null || lastRead <= r.at));
    return rows([{ suppressed: hit }]);
  }
  if (sql.includes('team-notice:debounce-window')) {
    const [member, key, hours] = params as [string, string, number];
    const hit = db.reservations.some((r) => r.member === member && r.key === key && r.at > now - hours * 3600_000);
    return rows([{ suppressed: hit }]);
  }
  if (sql.includes('team-notice:usage')) return rows([usage()]);
  if (sql.includes('team-notice:reserve')) {
    const [member, purpose, key] = params as string[];
    db.reservations.push({ member, purpose, key, at: now });
    return rows([{ id: 'r' }]);
  }
  // Notification module
  if (sql.includes('FROM team_dm_members') && sql.includes('member_id != $2')) {
    const [thread, sender] = params as string[];
    return rows(thread === THREAD ? [...db.dmReadAt.keys()].filter((k) => k !== sender).map((k) => ({ member_id: k })) : []);
  }
  if (sql.includes('FROM team_presence')) {
    const [member, minutes] = params as [string, number];
    const seen = db.presenceAt.get(member);
    return rows([{ active: seen !== undefined && seen > now - minutes * 60_000 }]);
  }
  if (sql.includes('SELECT email, name, username FROM members WHERE id')) {
    const m = db.members.get(params[0] as string);
    return rows(m ? [m] : []);
  }
  if (sql.includes('SELECT name, username FROM members WHERE id')) {
    const m = db.members.get(params[0] as string);
    return rows(m ? [{ name: m.name, username: m.username }] : []);
  }
  if (sql.includes('SELECT id, email, name, username FROM members WHERE username')) {
    const hit = [...db.members.entries()].find(([, m]) => m.username === params[0]);
    return rows(hit ? [{ id: hit[0], ...hit[1] }] : []);
  }
  if (sql.includes('FROM team_channels WHERE id')) return rows([{ name: 'general', slug: 'general' }]);
  throw new Error(`Unexpected fictional query: ${sql.slice(0, 80)}`);
}

jest.mock('@/lib/db/postgres', () => ({
  query: (sql: unknown, params?: unknown[]) => run(sql, params),
  transaction: async (fn: (c: { query: typeof run }) => Promise<unknown>) => fn({ query: run }),
}));
jest.mock('@/lib/team/notificationPreferences', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { defaultPreference } = require('@/lib/team/notificationTypes');
  return {
    resolveNotificationPreference: async (_member: string, event: string, channel: string) =>
      db.prefs.has(`${event}:${channel}`) ? db.prefs.get(`${event}:${channel}`) : defaultPreference(event, channel),
  };
});

// The provider boundary: real admission, stubbed delivery.
jest.mock('@/lib/email/sendEmail', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { reserveManagedAuthSend } = require('@/lib/email/senderCapacity');
  return {
    sendEmail: async (opts: Record<string, unknown>) => {
      const admission = await reserveManagedAuthSend({
        purpose: opts.purpose, from: opts.from, to: opts.to, correlationId: opts.correlationId,
        idempotencyKey: opts.idempotencyKey, memberId: opts.memberId,
      });
      if (!admission.admitted) {
        return { success: false, failureKind: admission.kind, providerCode: admission.code };
      }
      sent.push(opts);
      return { success: true };
    },
  };
});

import { notifyDMRecipient, notifyChannelMentions, notifyThreadReply } from '../notifications';
import { defaultPreference } from '../notificationTypes';

beforeEach(() => {
  now = Date.UTC(2026, 11, 16, 12, 0, 0);
  sent.length = 0;
  db.members.clear(); db.teamMembers.clear(); db.dmReadAt.clear(); db.channelReadAt.clear();
  db.presenceAt.clear(); db.reservations.length = 0; db.prefs.clear();
  db.members.set(KELLY, { email: 'kelly@example.invalid', name: 'Kelly', username: 'kelly' });
  db.members.set(NATHAN, { email: 'nathan@example.invalid', name: 'Nathan', username: 'nathan' });
  db.members.set(OUTSIDER, { email: 'outside@example.invalid', name: 'Outside', username: 'outside' });
  db.teamMembers.add(KELLY); db.teamMembers.add(NATHAN);
  db.dmReadAt.set(KELLY, now - 3600_000);
  db.dmReadAt.set(NATHAN, now - 3600_000);
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

describe('direct message notice', () => {
  it('emails the recipient a who-and-where notice from noreply, with no message text', async () => {
    await notifyDMRecipient(THREAD, KELLY, 'my private secret words');
    expect(sent).toHaveLength(1);
    const mail = sent[0] as { purpose: string; from: string; to: string; replyTo: string; subject: string; html: string; text: string; headers: Record<string, string> };
    expect(mail.purpose).toBe('notify:dm');
    expect(mail.from).toBe('Soullab Team <noreply@soullab.life>');
    expect(mail.to).toBe('nathan@example.invalid');
    expect(mail.replyTo).toBe('support@soullab.life');
    expect(mail.subject).toBe('Kelly sent you a message in Team Soullab');
    expect(mail.headers['List-Unsubscribe']).toBe('<https://soullab.life/team/notifications>');
    expect(mail.html).toContain(`https://soullab.life/team/dm/${THREAD}`);
    expect(mail.html).toContain('https://soullab.life/team/notifications');
    for (const body of [mail.subject, mail.html, mail.text]) {
      expect(body).not.toContain('private secret');
      expect(body).not.toContain('SoulComms');
    }
  });

  it('sends no second email for a second message in an unread conversation', async () => {
    await notifyDMRecipient(THREAD, KELLY, 'one');
    await notifyDMRecipient(THREAD, KELLY, 'two');
    await notifyDMRecipient(THREAD, KELLY, 'three');
    expect(sent).toHaveLength(1);
    expect(db.reservations).toHaveLength(1);
  });

  it('sends a new notice after the recipient has read the conversation', async () => {
    await notifyDMRecipient(THREAD, KELLY, 'one');
    now += 10 * 60_000;
    db.dmReadAt.set(NATHAN, now); // opened the conversation
    now += 60_000;
    await notifyDMRecipient(THREAD, KELLY, 'two');
    expect(sent).toHaveLength(2);
  });

  it('sends nothing when the recipient turned DM email off', async () => {
    db.prefs.set('dm_received:email', false);
    await notifyDMRecipient(THREAD, KELLY, 'hello');
    expect(sent).toHaveLength(0);
    expect(db.reservations).toHaveLength(0);
  });

  it('sends nothing when the recipient was in Team Soullab in the last 5 minutes', async () => {
    db.presenceAt.set(NATHAN, now - 2 * 60_000);
    await notifyDMRecipient(THREAD, KELLY, 'hello');
    expect(sent).toHaveLength(0);
    db.presenceAt.set(NATHAN, now - 6 * 60_000);
    await notifyDMRecipient(THREAD, KELLY, 'hello again');
    expect(sent).toHaveLength(1);
  });

  it('escapes names in the HTML and keeps the subject on one line', async () => {
    db.members.set(KELLY, { email: 'kelly@example.invalid', name: '<img src=x onerror=alert(1)>\r\nBcc: x@example.invalid', username: 'kelly' });
    db.members.set(NATHAN, { email: 'nathan@example.invalid', name: '<b>Nate</b>', username: 'nathan' });
    await notifyDMRecipient(THREAD, KELLY, 'hello');
    const mail = sent[0] as { subject: string; html: string };
    expect(mail.html).not.toContain('<img');
    expect(mail.html).not.toContain('<b>Nate</b>');
    expect(mail.html).toContain('&lt;img');
    expect(mail.subject).not.toMatch(/[\r\n]/);
  });

  it('does not send once the 10-a-minute notice allowance is used', async () => {
    for (let i = 0; i < 10; i++) db.reservations.push({ member: OUTSIDER, purpose: 'notify:dm', key: `dm:other-${i}`, at: now - 1000 });
    await notifyDMRecipient(THREAD, KELLY, 'hello');
    expect(sent).toHaveLength(0);
  });
});

describe('@mention notice', () => {
  it('emails a mentioned team member who and where only, with the channel address', async () => {
    await notifyChannelMentions(CHANNEL, KELLY, 'hey @nathan the secret plan is in the doc');
    expect(sent).toHaveLength(1);
    const mail = sent[0] as { purpose: string; from: string; subject: string; html: string; text: string };
    expect(mail.purpose).toBe('notify:mention');
    expect(mail.from).toBe('Soullab Team <noreply@soullab.life>');
    expect(mail.subject).toBe('Kelly mentioned you in #general');
    expect(mail.html).toContain('https://soullab.life/team/general');
    for (const body of [mail.subject, mail.html, mail.text]) {
      expect(body).not.toContain('secret plan');
      expect(body).not.toContain('SoulComms');
    }
  });

  it('sends one notice per recipient and channel until it is read', async () => {
    await notifyChannelMentions(CHANNEL, KELLY, '@nathan one');
    await notifyChannelMentions(CHANNEL, KELLY, '@nathan two');
    expect(sent).toHaveLength(1);
    now += 60_000;
    db.channelReadAt.set(NATHAN, now);
    now += 60_000;
    await notifyChannelMentions(CHANNEL, KELLY, '@nathan three');
    expect(sent).toHaveLength(2);
  });

  it('without a read marker, allows one notice per channel per 6 hours', async () => {
    await notifyChannelMentions(CHANNEL, KELLY, '@nathan one');
    now += 5 * 3600_000;
    await notifyChannelMentions(CHANNEL, KELLY, '@nathan two');
    expect(sent).toHaveLength(1);
    now += 2 * 3600_000;
    await notifyChannelMentions(CHANNEL, KELLY, '@nathan three');
    expect(sent).toHaveLength(2);
  });

  it('sends nothing when the mention email is off or the member is active, and nothing to non-team members', async () => {
    db.prefs.set('mentioned:email', false);
    await notifyChannelMentions(CHANNEL, KELLY, '@nathan hi');
    expect(sent).toHaveLength(0);
    db.prefs.delete('mentioned:email');
    db.presenceAt.set(NATHAN, now - 60_000);
    await notifyChannelMentions(CHANNEL, KELLY, '@nathan hi');
    expect(sent).toHaveLength(0);
    await notifyChannelMentions(CHANNEL, KELLY, '@outside hi');
    expect(sent).toHaveLength(0);
  });
});

describe('thread replies and channel activity are not emailed', () => {
  it('thread-reply email is off by default and makes no send attempt', async () => {
    expect(defaultPreference('thread_reply', 'email')).toBe(false);
    expect(defaultPreference('channel_activity', 'email')).toBe(false);
    expect(defaultPreference('dm_received', 'email')).toBe(true);
    expect(defaultPreference('mentioned', 'email')).toBe(true);
    db.prefs.set('thread_reply:email', true); // even a stored "on" attempts nothing
    await notifyThreadReply(CHANNEL, 'parent', KELLY, 'a reply');
    expect(sent).toHaveLength(0);
    expect(db.reservations).toHaveLength(0);
  });
});
