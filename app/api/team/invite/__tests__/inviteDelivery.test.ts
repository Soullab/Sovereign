/**
 * TEAM-INVITE-MAIL-01 — the POST /api/team/invite contract: an invitation is created, and the
 * response says truthfully what happened to the email. sendEmail is mocked here (its admission is
 * covered in lib/email/__tests__/teamInviteMail.test.ts); no mail is sent.
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/db/postgres', () => {
  const query = jest.fn();
  return { query, transaction: jest.fn(async (cb: (tx: { query: unknown }) => unknown) => cb({ query })) };
});
jest.mock('@/lib/email/sendEmail', () => ({ sendEmail: jest.fn() }));
jest.mock('@/lib/team/teamMembership', () => ({
  resolveTeamIdForInviter: jest.fn(),
  addMemberToTeam: jest.fn(async () => true),
  canInviteToTeam: jest.fn(async () => true),
  isTeamMember: jest.fn(async () => true),
}));

import { NextRequest } from 'next/server';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { query } from '@/lib/db/postgres';
import { sendEmail } from '@/lib/email/sendEmail';
import { addMemberToTeam, canInviteToTeam } from '@/lib/team/teamMembership';
import { POST } from '../route';

const mockAuth = getMemberIdFromRequest as jest.Mock;
const mockQuery = query as jest.Mock;
const mockSend = sendEmail as jest.Mock;
const mockCanInvite = canInviteToTeam as jest.Mock;

const INVITER = '11111111-1111-4111-8111-111111111111';
const TEAM = '22222222-2222-4222-8222-222222222222';
const EXPIRES = '2027-01-01T00:00:00.000Z';

const req = (body: unknown) =>
  new NextRequest('http://localhost/api/team/invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

let inviterRow = { name: 'Kelly', username: 'kelly' };
let pending: Array<{ id: string; token: string }> = [];
let existingMember = false;

beforeEach(() => {
  jest.clearAllMocks();
  mockAuth.mockResolvedValue(INVITER);
  mockCanInvite.mockResolvedValue(true);
  inviterRow = { name: 'Kelly', username: 'kelly' };
  pending = [];
  existingMember = false;
  mockSend.mockResolvedValue({ success: true, id: 'prov-1' });
  mockQuery.mockImplementation(async (sql: string) => {
    const text = String(sql);
    if (/INSERT INTO team_invites/i.test(text)) {
      return { rows: [{ id: 'invite-1', token: 'tok-1', expires_at: new Date(EXPIRES) }], rowCount: 1 };
    }
    if (/UPDATE team_invites/i.test(text)) return { rows: [{ expires_at: new Date(EXPIRES) }], rowCount: 1 };
    if (/SELECT id, token FROM team_invites/i.test(text)) return { rows: pending, rowCount: pending.length };
    if (/SELECT name, username FROM members/i.test(text)) return { rows: [inviterRow], rowCount: 1 };
    if (/SELECT id FROM members WHERE LOWER\(email\)/i.test(text)) {
      return existingMember ? { rows: [{ id: 'existing-member' }], rowCount: 1 } : { rows: [], rowCount: 0 };
    }
    return { rows: [], rowCount: 0 };
  });
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

const inserts = () => mockQuery.mock.calls.filter((c) => /INSERT INTO team_invites/i.test(String(c[0])));
const sentWith = () => mockSend.mock.calls[0][0] as {
  purpose: string; to: string; subject: string; html: string;
  teamInvite: Record<string, unknown>;
};

describe('new person: invite created, email accepted for sending', () => {
  it('reports inviteCreated + delivery accepted, with the link and expiry for the inviter', async () => {
    const res = await POST(req({ email: 'Guest@Example.com', teamId: TEAM }));
    expect(res.status).toBe(200);
    const d = await res.json();
    expect(d).toMatchObject({
      ok: true, inviteCreated: true, inviteId: 'invite-1', delivery: 'accepted',
      expiresAt: EXPIRES, emailSent: true,
    });
    expect(d.inviteUrl).toMatch(/\/team\/invite\/tok-1$/);
    expect(JSON.stringify(d)).not.toMatch(/deliver(ed)?\b(?!y)/i); // 'delivery' is a key; never claim "delivered"
  });
  it('hands admission the invite, the Co-Lab and the sending inviter, for a lower-cased recipient', async () => {
    await POST(req({ email: 'Guest@Example.com', teamId: TEAM }));
    const s = sentWith();
    expect(s.purpose).toBe('invite:team');
    expect(s.to).toBe('guest@example.com');
    expect(s.teamInvite).toEqual({ teamId: TEAM, inviterId: INVITER, inviteId: 'invite-1' });
  });
});

describe('new person: invite created, email NOT sent — the response says so and keeps the link', () => {
  const cases: Array<[string, Record<string, unknown>, string]> = [
    ['provider/transport failure', { success: false, failureKind: 'provider_auth', providerCode: 'EAUTH' }, 'failed'],
    ['capacity unavailable (fails closed)', { success: false, failureKind: 'provider_error', providerCode: 'team_invite_capacity_unavailable' }, 'failed'],
    ['intentional refusal: not sendable', { success: false, failureKind: 'provider_error', providerCode: 'team_invite_not_sendable' }, 'refused'],
    ['intentional refusal: scope', { success: false, failureKind: 'provider_error', providerCode: 'team_invite_scope_refused' }, 'refused'],
    ['a daily/minute limit', { success: false, failureKind: 'rate_limited', providerCode: 'team_invite_rate_limited' }, 'rate_limited'],
    ['the per-invite cap', { success: false, failureKind: 'rate_limited', providerCode: 'team_invite_limit_reached' }, 'rate_limited'],
    ['transport exception: acceptance unknown', { success: false, failureKind: 'exception', providerCode: 'Error' }, 'unconfirmed'],
    ['inside the per-invite window', { success: false, failureKind: 'rate_limited', providerCode: 'team_invite_duplicate' }, 'duplicate_suppressed'],
  ];
  it.each(cases)('%s -> delivery %s', async (_label, sendResult, delivery) => {
    mockSend.mockResolvedValue(sendResult);
    const res = await POST(req({ email: 'guest@example.com', teamId: TEAM }));
    expect(res.status).toBe(200);
    const d = await res.json();
    expect(d).toMatchObject({ ok: true, inviteCreated: true, delivery, emailSent: false });
    expect(d.inviteUrl).toMatch(/tok-1/);
  });
});

describe('which limit was hit', () => {
  it('tells the screen whether it is the permanent per-invite cap or a limit that lifts', async () => {
    mockSend.mockResolvedValue({ success: false, failureKind: 'rate_limited', providerCode: 'team_invite_limit_reached' });
    expect(await (await POST(req({ email: 'g@example.com', teamId: TEAM }))).json()).toMatchObject({ delivery: 'rate_limited', rateLimit: 'invite_cap' });
    mockSend.mockResolvedValue({ success: false, failureKind: 'rate_limited', providerCode: 'team_invite_rate_limited' });
    expect(await (await POST(req({ email: 'g@example.com', teamId: TEAM }))).json()).toMatchObject({ delivery: 'rate_limited', rateLimit: 'try_later' });
  });
  it('adds no rateLimit field to other outcomes', async () => {
    expect((await (await POST(req({ email: 'g@example.com', teamId: TEAM }))).json()).rateLimit).toBeUndefined();
  });
});

describe('a malformed request', () => {
  const raw = (body: string) =>
    new NextRequest('http://localhost/api/team/invite', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
    });
  it.each(['{not json', '', 'null', '[]', '"text"'])('body %j is a 400, creating and sending nothing', async (body) => {
    const res = await POST(raw(body));
    expect(res.status).toBe(400);
    expect(inserts()).toHaveLength(0);
    expect(mockSend).not.toHaveBeenCalled();
  });
});

describe('spam hardening', () => {
  it('rejects a note over 500 characters with 400, creating nothing and sending nothing', async () => {
    const res = await POST(req({ email: 'g@example.com', teamId: TEAM, message: 'x'.repeat(501) }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/500 characters/);
    expect(inserts()).toHaveLength(0);
    expect(mockSend).not.toHaveBeenCalled();
  });
  it('accepts a note of exactly 500 characters', async () => {
    expect((await POST(req({ email: 'g@example.com', teamId: TEAM, message: 'x'.repeat(500) }))).status).toBe(200);
  });
  it('truncates a very long inviter display name to 80 characters in the subject and body', async () => {
    inviterRow = { name: 'N'.repeat(300), username: 'kelly' };
    await POST(req({ email: 'g@example.com', teamId: TEAM }));
    const s = sentWith() as unknown as { subject: string; html: string; text: string };
    expect(s.subject).toBe(`${'N'.repeat(80)} invited you to Soullab`);
    expect(s.html).not.toContain('N'.repeat(81));
    expect(s.text).not.toContain('N'.repeat(81));
  });
  it('sends a text/plain alternative that carries the link', async () => {
    await POST(req({ email: 'g@example.com', teamId: TEAM, message: 'hello' }));
    const t = (mockSend.mock.calls[0][0] as { text: string }).text;
    expect(t).toMatch(/\/team\/invite\/tok-1/);
    expect(t).toContain('hello');
  });
  it('marks every response that carries inviteUrl private, no-store', async () => {
    const res = await POST(req({ email: 'g@example.com', teamId: TEAM }));
    expect((await res.clone().json()).inviteUrl).toBeDefined();
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
  });
});

describe('duplicate protection', () => {
  it('re-inviting while pending refreshes expiry, creates no second invite, and reports duplicate_suppressed', async () => {
    pending = [{ id: 'invite-0', token: 'tok-0' }];
    mockSend.mockResolvedValue({ success: false, failureKind: 'rate_limited', providerCode: 'team_invite_duplicate' });
    const res = await POST(req({ email: 'guest@example.com', teamId: TEAM }));
    const d = await res.json();
    expect(inserts()).toHaveLength(0);
    expect(mockQuery.mock.calls.some((c) => /UPDATE team_invites/i.test(String(c[0])))).toBe(true);
    expect(d).toMatchObject({ inviteCreated: true, inviteId: 'invite-0', delivery: 'duplicate_suppressed', expiresAt: EXPIRES });
    expect(d.inviteUrl).toMatch(/tok-0$/);
    // The same invite id is what admission counts against.
    expect(sentWith().teamInvite).toMatchObject({ inviteId: 'invite-0' });
  });
});

describe('authorization is unchanged', () => {
  it('a non-admin of the Co-Lab gets 403 and nothing is created or sent', async () => {
    mockCanInvite.mockResolvedValue(false);
    const res = await POST(req({ email: 'guest@example.com', teamId: TEAM }));
    expect(res.status).toBe(403);
    expect(inserts()).toHaveLength(0);
    expect(mockSend).not.toHaveBeenCalled();
  });
  it('signed-out callers get 401', async () => {
    mockAuth.mockResolvedValue(null);
    expect((await POST(req({ email: 'guest@example.com', teamId: TEAM }))).status).toBe(401);
    expect(mockSend).not.toHaveBeenCalled();
  });
});

describe('an existing account holder is invited like anyone else, and joins only by accepting', () => {
  const lookups = () => mockQuery.mock.calls.filter((c) => /FROM members WHERE LOWER\(email\)/i.test(String(c[0])));

  it('is NOT added to the Co-Lab at invite time', async () => {
    existingMember = true;
    await POST(req({ email: 'guest@example.com', teamId: TEAM, role: 'admin' }));
    expect(addMemberToTeam).not.toHaveBeenCalled();
  });
  it('gets the same pending invite (with the invited role) and the same single invitation email', async () => {
    existingMember = true;
    const d = await (await POST(req({ email: 'guest@example.com', teamId: TEAM, role: 'admin' }))).json();
    expect(inserts()).toHaveLength(1);
    expect(inserts()[0][1]).toEqual(['guest@example.com', INVITER, null, TEAM, 'admin']);
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(sentWith().teamInvite).toEqual({ teamId: TEAM, inviterId: INVITER, inviteId: 'invite-1' });
    expect(sentWith().html).toMatch(/Accept invitation/);
    expect(d).toMatchObject({ ok: true, inviteCreated: true, delivery: 'accepted' });
  });
  it('the route never asks whether the address has an account', async () => {
    existingMember = true;
    await POST(req({ email: 'guest@example.com', teamId: TEAM }));
    expect(lookups()).toHaveLength(0);
  });
  it('the response has exactly the same shape (keys) for an existing and a new address, and no account-existence fields', async () => {
    existingMember = true;
    const withAccount = await (await POST(req({ email: 'a@example.com', teamId: TEAM }))).json();
    existingMember = false;
    const without = await (await POST(req({ email: 'b@example.com', teamId: TEAM }))).json();
    expect(Object.keys(withAccount).sort()).toEqual(Object.keys(without).sort());
    for (const k of ['alreadyMember', 'addedToTeam', 'existing', 'isExistingMember']) {
      expect(k in withAccount).toBe(false);
    }
  });
  it('the same holds when the email is refused or unapproved', async () => {
    mockSend.mockResolvedValue({ success: false, failureKind: 'provider_error', providerCode: 'team_invite_colab_not_approved' });
    existingMember = true;
    const a = await (await POST(req({ email: 'a@example.com', teamId: TEAM }))).json();
    existingMember = false;
    const b = await (await POST(req({ email: 'b@example.com', teamId: TEAM }))).json();
    expect(Object.keys(a).sort()).toEqual(Object.keys(b).sort());
    expect(a).toMatchObject({ delivery: 'refused', refusal: 'colab_not_approved', inviteCreated: true });
  });
});

describe('Co-Lab not approved for automatic email', () => {
  it('still creates the invite and returns the link, and says which refusal it was', async () => {
    mockSend.mockResolvedValue({ success: false, failureKind: 'provider_error', providerCode: 'team_invite_colab_not_approved' });
    const d = await (await POST(req({ email: 'g@example.com', teamId: TEAM }))).json();
    expect(d).toMatchObject({ ok: true, inviteCreated: true, delivery: 'refused', refusal: 'colab_not_approved', emailSent: false });
    expect(d.inviteUrl).toMatch(/tok-1/);
  });
});

describe('member-supplied text is HTML-escaped in the email', () => {
  it('escapes the note and the inviter name (new person)', async () => {
    inviterRow = { name: '<img src=x onerror=alert(1)>Kelly', username: 'kelly' };
    await POST(req({ email: 'guest@example.com', teamId: TEAM, message: '<script>alert("x")</script> & more' }));
    const { html } = sentWith();
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; more');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;Kelly');
  });
  it('keeps a display name from breaking the subject onto a second line', async () => {
    inviterRow = { name: 'Kelly\r\nBcc: x@example.com', username: 'kelly' };
    await POST(req({ email: 'guest@example.com', teamId: TEAM }));
    expect(sentWith().subject).not.toMatch(/[\r\n]/);
  });
  it('drops a non-string note instead of coercing it', async () => {
    await POST(req({ email: 'guest@example.com', teamId: TEAM, message: { evil: true } }));
    expect(sentWith().html).not.toContain('[object Object]');
    expect(inserts()[0][1]).toEqual(['guest@example.com', INVITER, null, TEAM, 'member']);
  });
});
