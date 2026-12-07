/**
 * What the invite API tells the inviter about the email, and how the screen words it.
 *
 * `accepted` means the mail provider accepted the message for sending. It does NOT mean the
 * message was delivered or read, and the copy below never says it was.
 *
 * Client-safe: type-only imports, no server modules.
 */
import type { SendEmailResult } from '@/lib/email/sendEmail';

export type InviteDelivery =
  | 'accepted'              // provider accepted the email for sending
  | 'unconfirmed'           // the send was attempted but whether it went out is unknown
  | 'failed'                // we tried (or could not reserve capacity) and it did not go
  | 'refused'               // intentionally not sent: not authorized / not sendable
  | 'rate_limited'          // a sending limit was reached (see RateLimitScope)
  | 'duplicate_suppressed'; // an email for this invite was already attempted in the last 24 hours

/** Which limit stopped the email: the invite's own permanent cap, or a limit that lifts with time. */
export type RateLimitScope = 'invite_cap' | 'try_later';

type SendShape = Pick<SendEmailResult, 'success' | 'providerCode'> & { failureKind?: string };

export function deliveryFromSend(r: SendShape): InviteDelivery {
  if (r.success) return 'accepted';
  switch (r.providerCode) {
    case 'team_invite_duplicate': return 'duplicate_suppressed';
    case 'team_invite_rate_limited':
    case 'team_invite_limit_reached': return 'rate_limited';
    case 'team_invite_not_sendable':
    case 'team_invite_scope_refused': return 'refused';
    default:
      // A transport exception means acceptance is unknown: the provider may have acted before we
      // lost the response. That is not the same as "failed".
      return r.failureKind === 'exception' ? 'unconfirmed' : 'failed';
  }
}

export function rateLimitScopeFromSend(r: Pick<SendEmailResult, 'providerCode'>): RateLimitScope | undefined {
  if (r.providerCode === 'team_invite_limit_reached') return 'invite_cap';
  if (r.providerCode === 'team_invite_rate_limited') return 'try_later';
  return undefined;
}

export interface InviteResponse {
  ok?: boolean;
  alreadyMember?: boolean;
  addedToTeam?: boolean;
  inviteCreated?: boolean;
  delivery?: InviteDelivery;
  rateLimit?: RateLimitScope;
  inviteUrl?: string;
  expiresAt?: string;
}

export interface InviteOutcomeView {
  tone: 'ok' | 'warn';
  title: string;
  detail: string;
  /** Present when a link exists to share by hand and the email is not known to have gone. */
  copyLink?: string;
}

function notSentReason(delivery: Exclude<InviteDelivery, 'accepted'>, rateLimit: RateLimitScope | undefined, person: 'invite' | 'member'): string {
  switch (delivery) {
    case 'unconfirmed':
      return "We couldn't confirm whether the email went out.";
    case 'refused':
      return 'Soullab could not send an email for this invite.';
    case 'rate_limited':
      return rateLimit === 'invite_cap'
        ? 'This invite has reached its email limit — share the link instead.'
        : 'We have reached the limit for invitation emails for now. Try again later.';
    case 'duplicate_suppressed':
      return person === 'invite'
        ? 'An email for this invite was already attempted in the last 24 hours, so we did not send another.'
        : 'An email for this person was already attempted in the last 24 hours, so we did not send another.';
    default:
      return 'Something went wrong on our side when sending it.';
  }
}

export function describeInviteOutcome(d: InviteResponse, email: string): InviteOutcomeView {
  const delivery = d.delivery;

  // A response with no `delivery` (an older server) supports no claim about the email at all.
  if (!delivery) {
    return d.alreadyMember
      ? { tone: 'ok', title: `${email} added to the Co-lab`, detail: 'They already have a Soullab account.' }
      : {
          tone: 'ok',
          title: 'Invite created',
          detail: 'You can copy the invite link and send it to them.',
          ...(d.inviteUrl ? { copyLink: d.inviteUrl } : {}),
        };
  }

  if (d.alreadyMember) {
    const added = `${email} added to the Co-lab`;
    return delivery === 'accepted'
      ? {
          tone: 'ok', title: added,
          detail: 'They already have a Soullab account. Email accepted for sending, with a sign-in link.',
        }
      : {
          tone: 'warn', title: added,
          detail: `${delivery === 'unconfirmed' ? '' : 'The email was not sent. '}${notSentReason(delivery, d.rateLimit, 'member')} They can sign in to Soullab as usual.`,
        };
  }

  if (delivery === 'accepted') {
    return {
      tone: 'ok',
      title: `Invite created for ${email}`,
      detail: 'Email accepted for sending. We cannot confirm it has arrived.',
    };
  }
  return {
    tone: 'warn',
    title: `Invite created for ${email}`,
    detail: `${delivery === 'unconfirmed' ? '' : 'The email was not sent. '}${notSentReason(delivery, d.rateLimit, 'invite')}${
      delivery === 'duplicate_suppressed' ? ' Their invite now lasts another 7 days.' : ''
    }${delivery === 'rate_limited' && d.rateLimit === 'invite_cap' ? '' : ' You can copy the invite link and send it to them yourself.'}`,
    ...(d.inviteUrl ? { copyLink: d.inviteUrl } : {}),
  };
}
