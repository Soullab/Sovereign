/**
 * TEAM-INVITE-MAIL-01 — the words the invite screen shows, per outcome. The screen renders these
 * views; the repo has no component harness for TeamSidebar, so the contract is tested here.
 */
import { deliveryFromSend, describeInviteOutcome, type InviteDelivery } from '@/lib/team/inviteDelivery';
import { buildExistingMemberEmail, buildNewInviteEmail, escapeHtml } from '@/lib/team/inviteEmail';

const URL = 'https://example.invalid/team/invite/abc';
const EMAIL = 'guest@example.com';

describe('three honest states for a new invitation', () => {
  it('invite created + email accepted for sending: no promise of arrival, no copy button', () => {
    const v = describeInviteOutcome({ inviteCreated: true, delivery: 'accepted', inviteUrl: URL }, EMAIL);
    expect(v.tone).toBe('ok');
    expect(v.title).toBe(`Invite created for ${EMAIL}`);
    expect(v.detail).toMatch(/accepted for sending/i);
    expect(v.detail).toMatch(/cannot confirm/i);
    expect(v.copyLink).toBeUndefined();
  });
  it.each<[InviteDelivery, RegExp]>([
    ['failed', /went wrong on our side/i],
    ['refused', /could not send an email for this invite/i],
    ['rate_limited', /limit for invitation emails.*try again later/i],
    ['duplicate_suppressed', /An email for this invite was already attempted in the last 24 hours/],
  ])('invite created, email NOT sent (%s): reason in plain words plus the link to copy', (delivery, reason) => {
    const v = describeInviteOutcome({ inviteCreated: true, delivery, inviteUrl: URL }, EMAIL);
    expect(v.tone).toBe('warn');
    expect(v.title).toBe(`Invite created for ${EMAIL}`);
    expect(v.detail).toMatch(/email was not sent/i);
    expect(v.detail).toMatch(reason);
    expect(v.detail).toMatch(/copy the invite link/i);
    expect(v.copyLink).toBe(URL);
  });
  it('acceptance unknown: says it could not confirm, does not say "not sent", still offers the link', () => {
    const v = describeInviteOutcome({ inviteCreated: true, delivery: 'unconfirmed', inviteUrl: URL }, EMAIL);
    expect(v.tone).toBe('warn');
    expect(v.detail).toMatch(/We couldn't confirm whether the email went out/);
    expect(v.detail).not.toMatch(/was not sent/i);
    expect(v.copyLink).toBe(URL);
  });
  it('duplicate copy says "attempted", never "we emailed"', () => {
    const v = describeInviteOutcome({ delivery: 'duplicate_suppressed', inviteUrl: URL }, EMAIL);
    expect(v.detail).not.toMatch(/we emailed|already emailed/i);
  });
  it('splits the permanent per-invite cap from limits that lift with time', () => {
    const cap = describeInviteOutcome({ delivery: 'rate_limited', rateLimit: 'invite_cap', inviteUrl: URL }, EMAIL);
    expect(cap.detail).toMatch(/This invite has reached its email limit — share the link instead\./);
    expect(cap.detail).not.toMatch(/try again later/i);
    expect(cap.copyLink).toBe(URL);
    const later = describeInviteOutcome({ delivery: 'rate_limited', rateLimit: 'try_later', inviteUrl: URL }, EMAIL);
    expect(later.detail).toMatch(/Try again later/);
    expect(later.detail).not.toMatch(/reached its email limit/);
    expect(later.copyLink).toBe(URL);
  });
  it('the 7-day refresh is mentioned only for the duplicate case', () => {
    expect(describeInviteOutcome({ delivery: 'duplicate_suppressed', inviteUrl: URL }, EMAIL).detail).toMatch(/another 7 days/);
    expect(describeInviteOutcome({ delivery: 'failed', inviteUrl: URL }, EMAIL).detail).not.toMatch(/7 days/);
  });
  it('a response with no delivery field is a neutral "Invite created" with the link and no claim about email', () => {
    const v = describeInviteOutcome({ ok: true, inviteUrl: URL }, EMAIL);
    expect(v.title).toBe('Invite created');
    expect(v.copyLink).toBe(URL);
    expect(v.detail).not.toMatch(/email|sent|accepted|receive/i);
    const m = describeInviteOutcome({ ok: true, alreadyMember: true }, EMAIL);
    expect(m.detail).not.toMatch(/email|sent|accepted|receive/i);
  });
  it('never says "they\'ll receive", "will receive", "delivered" or "invite sent" in any state', () => {
    const all: InviteDelivery[] = ['accepted', 'unconfirmed', 'failed', 'refused', 'rate_limited', 'duplicate_suppressed'];
    for (const delivery of all) for (const alreadyMember of [false, true]) {
      const v = describeInviteOutcome({ delivery, alreadyMember, inviteUrl: URL }, EMAIL);
      expect(`${v.title} ${v.detail}`).not.toMatch(/will receive|they'll receive|delivered|invite sent/i);
    }
  });
});

describe('existing member', () => {
  it('says whether the email was accepted for sending', () => {
    const ok = describeInviteOutcome({ alreadyMember: true, delivery: 'accepted' }, EMAIL);
    expect(ok.title).toBe(`${EMAIL} added to the Co-lab`);
    expect(ok.detail).toMatch(/accepted for sending/i);
    expect(ok.copyLink).toBeUndefined();
    const no = describeInviteOutcome({ alreadyMember: true, delivery: 'rate_limited' }, EMAIL);
    expect(no.tone).toBe('warn');
    expect(no.detail).toMatch(/email was not sent/i);
    expect(no.detail).not.toMatch(/7 days/);
    expect(no.copyLink).toBeUndefined();
  });
});

describe('deliveryFromSend (what the API reports)', () => {
  it.each<[Record<string, unknown>, InviteDelivery]>([
    [{ success: true }, 'accepted'],
    [{ success: false, providerCode: 'team_invite_duplicate' }, 'duplicate_suppressed'],
    [{ success: false, providerCode: 'team_invite_rate_limited' }, 'rate_limited'],
    [{ success: false, providerCode: 'team_invite_limit_reached' }, 'rate_limited'],
    [{ success: false, providerCode: 'Error', failureKind: 'exception' }, 'unconfirmed'],
    [{ success: false, providerCode: 'EAUTH', failureKind: 'provider_auth' }, 'failed'],
    [{ success: false, providerCode: 'team_invite_not_sendable' }, 'refused'],
    [{ success: false, providerCode: 'team_invite_scope_refused' }, 'refused'],
    [{ success: false, providerCode: 'team_invite_capacity_unavailable' }, 'failed'],
    [{ success: false, providerCode: 'smtp_rejected_recipients' }, 'failed'],
    [{ success: false }, 'failed'],
  ])('%j -> %s', (r, expected) => {
    expect(deliveryFromSend(r as { success: boolean; providerCode?: string; failureKind?: string })).toBe(expected);
  });
});

describe('email bodies escape member-supplied text', () => {
  it('escapeHtml covers the five significant characters', () => {
    expect(escapeHtml(`<>&"'`)).toBe('&lt;&gt;&amp;&quot;&#39;');
  });
  it('new-invite and existing-member bodies never contain raw markup from the name or the note', () => {
    const evil = { inviterName: '<script>x</script>', message: '"><img src=x onerror=1>' };
    const a = buildNewInviteEmail({ ...evil, acceptUrl: URL });
    const b = buildExistingMemberEmail({ ...evil, signinUrl: URL });
    for (const { html, subject } of [a, b]) {
      expect(html).not.toContain('<script>');
      expect(html).not.toContain('<img');
      expect(html).toContain('&lt;script&gt;x&lt;/script&gt;');
      expect(subject).not.toMatch(/[\r\n]/);
    }
  });
  it('truncates the inviter name to 80 characters and the plain-text part carries the link', () => {
    const a = buildNewInviteEmail({ inviterName: 'N'.repeat(200), message: 'hi', acceptUrl: URL });
    expect(a.subject).toBe(`${'N'.repeat(80)} invited you to Soullab`);
    expect(a.text).toContain(URL);
    expect(a.text).toContain('hi');
    expect(buildExistingMemberEmail({ inviterName: 'K', signinUrl: URL }).text).toContain(URL);
  });
  it('omits the note paragraph when there is none', () => {
    expect(buildNewInviteEmail({ inviterName: 'K', acceptUrl: URL }).html).not.toContain('font-style:italic');
  });
});
