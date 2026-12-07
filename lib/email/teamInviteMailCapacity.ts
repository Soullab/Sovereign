/**
 * TEAM-INVITE-MAIL-01 — admission for Co-Lab invitation mail through Soullab's own SMTP identity.
 *
 * Only the purpose `invite:team` is admitted here (no other `invite:*`). Like practitioner mail
 * (practitionerMailCapacity.ts) it has its own reservation table and its own advisory lock, and it
 * NEVER reads or consumes the sign-in-code budget (senderCapacity.ts, lock (1179796564, 1)).
 *
 * Authorization is re-checked at admission, not trusted from the caller:
 *   - new invitee: the invite row exists, is pending, unexpired, bound to the named Co-Lab, its
 *     email is the single recipient, and the sender currently passes canInviteToTeam for that Co-Lab;
 *   - existing member ("you're in" mail): the recipient is a member of that Co-Lab with that email,
 *     and the sender currently passes canInviteToTeam.
 * A revoked invite is a deleted row, so it simply fails the first check.
 *
 * Privacy: a reservation holds ids and timestamps only — never a recipient address, subject or body.
 *
 * Fails closed: any database error means no provider call. Refusals are never transport-wide kinds
 * (they must not page "EMAIL TRANSPORT DOWN"): limit hits are `rate_limited`, everything else is
 * `provider_error` with a distinct code.
 */

import { transaction } from '@/lib/db/postgres';
import { canInviteToTeam } from '@/lib/team/teamMembership';
import { MANAGED_AUTH_MAILBOX, extractMailbox, senderMatchesMailbox } from './senderCapacity';

export const TEAM_INVITE_MAIL_PURPOSE = 'invite:team' as const;

// Local, conservative limits — not a claim about the provider's account quota.
export const TEAM_INVITE_MAIL_GLOBAL_CAPACITY = { perMinute: 5, perDay: 50 } as const;
export const TEAM_INVITE_MAIL_PER_INVITER_PER_DAY = 20;
/** Across all inviters of one Co-Lab, so a single Co-Lab cannot use the whole global budget. */
export const TEAM_INVITE_MAIL_PER_TEAM_PER_DAY = 20;
/** One email per invite per rolling 24h, and at most three in total. */
export const TEAM_INVITE_MAIL_PER_INVITE = { windowHours: 24, maxInWindow: 1, maxTotal: 3 } as const;

// Distinct from the auth budget's (1179796564, 1) and practitioner mail's (1179796564, 2).
const LOCK_NAMESPACE = 1179796564;
const LOCK_KEY = 3;

export function isTeamInvitePurpose(purpose: string): boolean {
  return purpose === TEAM_INVITE_MAIL_PURPOSE;
}

export interface TeamInviteSendContext {
  /** 'invite' = an invitation link to someone without an account; 'existing_member' = "you're in". */
  kind: 'invite' | 'existing_member';
  teamId: string;
  /** The signed-in member sending this email (the one whose authority is re-checked). */
  inviterId: string;
  /** Required for kind 'invite'. */
  inviteId?: string;
  /** Required for kind 'existing_member'. */
  recipientMemberId?: string;
}

export interface TeamInviteSendRequest {
  purpose: string;
  from: string;
  to: string | string[];
  context?: TeamInviteSendContext;
}

export type TeamInviteSendCode =
  | 'team_invite_scope_refused'
  | 'team_invite_not_sendable'
  | 'team_invite_duplicate'
  | 'team_invite_rate_limited'   // a daily or per-minute limit: trying later can work
  | 'team_invite_limit_reached'  // the permanent per-invite cap: this invite will not be emailed again
  | 'team_invite_capacity_unavailable';

export type TeamInviteSendAdmission =
  | { admitted: true }
  | {
      admitted: false;
      /** Never a transport-wide kind: a refusal here must not page "EMAIL TRANSPORT DOWN". */
      kind: 'rate_limited' | 'provider_error';
      code: TeamInviteSendCode;
      detail: string;
      /** Overrides the kind's default retry policy when retrying shortly cannot help. */
      retryable?: boolean;
    };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const refuse = (
  kind: 'rate_limited' | 'provider_error',
  code: TeamInviteSendCode,
  detail: string,
  retryable?: boolean,
): TeamInviteSendAdmission => ({
  admitted: false, kind, code, detail, ...(retryable === undefined ? {} : { retryable }),
});

const notSendable = (detail: string) => refuse('provider_error', 'team_invite_not_sendable', detail, false);

const toCount = (v: unknown): number => {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n < 0) throw new Error('Team invite mail capacity could not be determined');
  return n;
};

export async function reserveTeamInviteSend(
  request: TeamInviteSendRequest,
): Promise<TeamInviteSendAdmission> {
  const recipients = Array.isArray(request.to) ? request.to : [request.to];
  const ctx = request.context;
  const recipient = recipients.length === 1 && typeof recipients[0] === 'string' ? recipients[0] : null;
  const mailbox = recipient === null ? null : extractMailbox(recipient);

  if (
    !isTeamInvitePurpose(request.purpose) ||
    !senderMatchesMailbox(request.from, MANAGED_AUTH_MAILBOX) ||
    recipient === null || mailbox === null || recipient.trim().toLowerCase() !== mailbox ||
    !ctx || !UUID.test(ctx.teamId ?? '') || !UUID.test(ctx.inviterId ?? '') ||
    (ctx.kind === 'invite' && !UUID.test(ctx.inviteId ?? '')) ||
    (ctx.kind === 'existing_member' && !UUID.test(ctx.recipientMemberId ?? '')) ||
    (ctx.kind !== 'invite' && ctx.kind !== 'existing_member')
  ) {
    return refuse(
      'provider_error', 'team_invite_scope_refused',
      'Co-Lab invitation mail requires purpose invite:team, one recipient, the Soullab sender and a Co-Lab invitation context.',
      false,
    );
  }

  // Authority is re-checked now, against current membership. canInviteToTeam fails closed (false on error).
  if (!(await canInviteToTeam(ctx.teamId, ctx.inviterId))) {
    return notSendable('The sender is not currently an owner or admin of that Co-Lab.');
  }

  try {
    return await transaction<TeamInviteSendAdmission>(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock($1, $2)', [LOCK_NAMESPACE, LOCK_KEY]);

      // ── Re-validate the thing being emailed ──────────────────────────────
      if (ctx.kind === 'invite') {
        // FOR SHARE: a concurrent revoke (DELETE) waits until this admission has finished.
        const inv = await client.query<{
          email: string | null; team_id: string | null; accepted_at: string | null; live: boolean;
        }>(
          `SELECT email, team_id, accepted_at, (expires_at > clock_timestamp()) AS live
             FROM team_invites WHERE id = $1 FOR SHARE`,
          [ctx.inviteId],
        );
        const row = inv.rows[0];
        if (!row) return notSendable('That invitation no longer exists (it may have been revoked).');
        if (row.accepted_at) return notSendable('That invitation has already been accepted.');
        if (!row.live) return notSendable('That invitation has expired.');
        if ((row.team_id ?? '').toLowerCase() !== ctx.teamId.toLowerCase()) {
          return notSendable('That invitation is not for this Co-Lab.');
        }
        if ((row.email ?? '').trim().toLowerCase() !== mailbox) {
          return notSendable('That invitation was created for a different email address.');
        }
      } else {
        const mem = await client.query<{ ok: number }>(
          `SELECT 1 AS ok
             FROM studio_team_members tm
             JOIN members m ON m.id = tm.member_id
            WHERE tm.team_id = $1 AND tm.member_id = $2 AND LOWER(m.email) = $3`,
          [ctx.teamId, ctx.recipientMemberId, mailbox],
        );
        if (mem.rows.length !== 1) {
          return notSendable('That person is not a member of this Co-Lab with that email address.');
        }
      }

      // ── Limits ───────────────────────────────────────────────────────────
      const targetSql = ctx.kind === 'invite'
        ? `kind = 'invite' AND invite_id = $1`
        : `kind = 'existing_member' AND team_id = $1 AND recipient_member_id = $2`;
      const targetParams = ctx.kind === 'invite' ? [ctx.inviteId] : [ctx.teamId, ctx.recipientMemberId];
      const target = await client.query<{ in_window: string; total: string }>(
        `SELECT
           COUNT(*) FILTER (WHERE reserved_at > clock_timestamp() - INTERVAL '${TEAM_INVITE_MAIL_PER_INVITE.windowHours} hours')::text AS in_window,
           COUNT(*)::text AS total
         FROM team_invite_mail_reservations
         WHERE ${targetSql}`,
        targetParams,
      );
      const inWindow = toCount(target.rows[0]?.in_window);
      const total = toCount(target.rows[0]?.total);

      const usage = await client.query<{ inviter_day: string; team_day: string; all_minute: string; all_day: string }>(
        `SELECT
           COUNT(*) FILTER (WHERE inviter_id = $1)::text AS inviter_day,
           COUNT(*) FILTER (WHERE team_id = $2)::text AS team_day,
           COUNT(*) FILTER (WHERE reserved_at > clock_timestamp() - INTERVAL '1 minute')::text AS all_minute,
           COUNT(*)::text AS all_day
         FROM team_invite_mail_reservations
         WHERE reserved_at > clock_timestamp() - INTERVAL '24 hours'`,
        [ctx.inviterId, ctx.teamId],
      );
      const inviterDay = toCount(usage.rows[0]?.inviter_day);
      const teamDay = toCount(usage.rows[0]?.team_day);
      const allMinute = toCount(usage.rows[0]?.all_minute);
      const allDay = toCount(usage.rows[0]?.all_day);

      if (inWindow >= TEAM_INVITE_MAIL_PER_INVITE.maxInWindow) {
        return refuse(
          'rate_limited', 'team_invite_duplicate',
          'This invitation was already emailed within the last 24 hours.', false,
        );
      }
      if (total >= TEAM_INVITE_MAIL_PER_INVITE.maxTotal) {
        return refuse(
          'rate_limited', 'team_invite_limit_reached',
          'This invitation has reached its email limit.', false,
        );
      }
      if (inviterDay >= TEAM_INVITE_MAIL_PER_INVITER_PER_DAY) {
        return refuse(
          'rate_limited', 'team_invite_rate_limited',
          'You have reached the daily limit for Co-Lab invitation emails.', false,
        );
      }
      if (teamDay >= TEAM_INVITE_MAIL_PER_TEAM_PER_DAY) {
        return refuse(
          'rate_limited', 'team_invite_rate_limited',
          'This Co-Lab has reached its daily limit for invitation emails.', false,
        );
      }
      if (allDay >= TEAM_INVITE_MAIL_GLOBAL_CAPACITY.perDay) {
        return refuse(
          'rate_limited', 'team_invite_rate_limited',
          'Co-Lab invitation email has reached its daily capacity.', false,
        );
      }
      if (allMinute >= TEAM_INVITE_MAIL_GLOBAL_CAPACITY.perMinute) {
        return refuse(
          'rate_limited', 'team_invite_rate_limited',
          'Co-Lab invitation email is busy right now.',
        );
      }

      // Ids and timestamps only. No recipient address, subject or body.
      await client.query(
        `INSERT INTO team_invite_mail_reservations
           (kind, invite_id, inviter_id, team_id, recipient_member_id)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          ctx.kind,
          ctx.kind === 'invite' ? ctx.inviteId : null,
          ctx.inviterId,
          ctx.teamId,
          ctx.kind === 'existing_member' ? ctx.recipientMemberId : null,
        ],
      );
      return { admitted: true };
    });
  } catch (err) {
    // Class/code only: no recipient, no content.
    const e = err as { name?: unknown; code?: unknown } | null;
    console.error('[MAIA/team-invite-mail] capacity unavailable', {
      errorClass: typeof e?.name === 'string' ? e.name : 'unknown',
      code: typeof e?.code === 'string' ? e.code : undefined,
    });
    return refuse(
      'provider_error', 'team_invite_capacity_unavailable',
      'Co-Lab invitation mail capacity could not be reserved. No provider call was made.', false,
    );
  }
}
