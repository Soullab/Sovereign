/**
 * TEAM-INVITE-MAIL-01 — the words the invite screen shows, per outcome. The screen renders these
 * views; the repo has no component harness for TeamSidebar, so the contract is tested here.
 */
import { deliveryFromSend, describeInviteOutcome, type InviteDelivery } from '@/lib/team/inviteDelivery';
import { buildNewInviteEmail, escapeHtml } from '@/lib/team/inviteEmail';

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
    ['failed', /didn't go out. Check the address, or share the link/i],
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
  });
  it('never says "they\'ll receive", "will receive", "delivered" or "invite sent" in any state', () => {
    const all: InviteDelivery[] = ['accepted', 'unconfirmed', 'failed', 'refused', 'rate_limited', 'duplicate_suppressed'];
    for (const delivery of all) {
      const v = describeInviteOutcome({ delivery, inviteUrl: URL }, EMAIL);
      expect(`${v.title} ${v.detail}`).not.toMatch(/will receive|they'll receive|delivered|invite sent/i);
    }
  });
});

describe('Co-Lab not approved for automatic email', () => {
  it('says so plainly and offers the link', () => {
    const v = describeInviteOutcome({ delivery: 'refused', refusal: 'colab_not_approved', inviteUrl: URL }, EMAIL);
    expect(v.tone).toBe('warn');
    expect(v.detail).toBe("Automatic email isn't switched on for this Co-Lab yet. Share the link instead.");
    expect(v.copyLink).toBe(URL);
  });
  it('an ordinary refusal does not use that wording', () => {
    expect(describeInviteOutcome({ delivery: 'refused', inviteUrl: URL }, EMAIL).detail).not.toMatch(/switched on/);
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
    [{ success: false, providerCode: 'team_invite_colab_not_approved' }, 'refused'],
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
  it('the invitation body never contains raw markup from the name or the note', () => {
    const evil = { inviterName: '<script>x</script>', message: '"><img src=x onerror=1>' };
    const a = buildNewInviteEmail({ ...evil, acceptUrl: URL });
    expect(a.html).not.toContain('<script>');
    expect(a.html).not.toContain('<img');
    expect(a.html).toContain('&lt;script&gt;x&lt;/script&gt;');
    expect(a.subject).not.toMatch(/[\r\n]/);
  });
  it('truncates the inviter name to 80 characters and the plain-text part carries the link', () => {
    const a = buildNewInviteEmail({ inviterName: 'N'.repeat(200), message: 'hi', acceptUrl: URL });
    expect(a.subject).toBe(`${'N'.repeat(80)} invited you to Soullab`);
    expect(a.text).toContain(URL);
    expect(a.text).toContain('hi');
  });
  it('omits the note paragraph when there is none', () => {
    expect(buildNewInviteEmail({ inviterName: 'K', acceptUrl: URL }).html).not.toContain('font-style:italic');
  });
});
