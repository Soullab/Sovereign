/** AUTH-RETURN-01 — the narrow, durable managed SMTP send boundary. */

import { transaction } from '@/lib/db/postgres';

export const MANAGED_AUTH_MAILBOX = 'noreply@soullab.life' as const;
export const MANAGED_AUTH_PURPOSE = 'auth:email-code' as const;
/** The by-design refusal of any other purpose. Not an outage: sign-in email still flows. */
export const SMTP_SCOPE_REFUSED_CODE = 'smtp_scope_refused' as const;

// Local conservative budgets, not a claim about the provider's account quota.
// A reservation counts even when SMTP refuses or its response is lost. These
// limits are shared by all processes because admission is serialized in PG.
export const MANAGED_AUTH_CAPACITY = { perMinute: 30, perDay: 500 } as const;

export function extractMailbox(value: string): string | null {
  if (typeof value !== 'string' || /[\r\n]/.test(value)) return null;
  const trimmed = value.trim();
  const wrapped = trimmed.match(/^[^<>]*<([^<>]+)>$/);
  const mailbox = wrapped ? wrapped[1] : trimmed;
  return /^[^<>\s@;,]+@[^<>\s@;,]+$/.test(mailbox) ? mailbox.toLowerCase() : null;
}

export function senderMatchesMailbox(from: string, mailbox: string): boolean {
  const extracted = extractMailbox(from);
  return extracted !== null && extracted === mailbox.trim().toLowerCase();
}

export interface ManagedAuthSendRequest {
  purpose: string;
  from: string;
  to: string | string[];
  correlationId?: string;
  idempotencyKey?: string;
  /** Recipient member id. Required (and verified) for team notices; ignored by sign-in codes. */
  memberId?: string;
}

// ---------------------------------------------------------------------------
// Team notices (founder-approved 2026-12-16). The ONLY other purposes the managed
// SMTP boundary admits: a direct-message notice and an @mention notice, from the same
// noreply mailbox, to one verified team member, with a conversation key. They draw on
// their OWN durable allowance (team_notice_reservations) and never on the sign-in-code
// budget above, so a notice flood cannot stop anyone signing in.
// ---------------------------------------------------------------------------
export const TEAM_NOTICE_PURPOSES = ['notify:dm', 'notify:mention'] as const;
export type TeamNoticePurpose = (typeof TEAM_NOTICE_PURPOSES)[number];
export const TEAM_NOTICE_CAPACITY = { perMinute: 10, perDay: 100 } as const;
/** Channel with no read marker for the recipient: at most one mention notice per this window. */
export const TEAM_NOTICE_MENTION_FALLBACK_HOURS = 6;
/** Not an outage and not a fault: a notice was deliberately not sent (debounce). */
export const TEAM_NOTICE_SUPPRESSED_CODE = 'team_notice_suppressed' as const;
export const TEAM_NOTICE_CAPACITY_CODE = 'team_notice_capacity' as const;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isTeamNoticePurpose(purpose: string): purpose is TeamNoticePurpose {
  return (TEAM_NOTICE_PURPOSES as readonly string[]).includes(purpose);
}

/** Conversation key a notice must carry: `dm:<thread uuid>` or `channel:<channel uuid>`. */
export function teamNoticeConversationKey(purpose: TeamNoticePurpose, conversationId: string): string {
  return `${purpose === 'notify:dm' ? 'dm' : 'channel'}:${conversationId.toLowerCase()}`;
}

/** The idempotency key a notice must carry, bound to its recipient and conversation. */
export function teamNoticeIdempotencyKey(purpose: TeamNoticePurpose, memberId: string, conversationKey: string): string {
  return `TEAM_NOTICE:${purpose}:${memberId.toLowerCase()}:${conversationKey}`;
}

export type ManagedAuthSendAdmission =
  | { admitted: true }
  | {
      admitted: false;
      kind: 'provider_config' | 'rate_limited' | 'provider_error';
      code: string;
      detail: string;
    };

/**
 * Reserve capacity before contacting managed SMTP. This is separate from the
 * best-effort delivery ledger: a missing table/connection cannot allow a send.
 * The caller's challenge must still be pending, unexpired and for this exact
 * recipient. Its single durable reservation prevents duplicate provider calls.
 */
export async function reserveManagedAuthSend(
  request: ManagedAuthSendRequest,
): Promise<ManagedAuthSendAdmission> {
  if (isTeamNoticePurpose(request.purpose)) return reserveTeamNoticeSend(request);
  const recipients = Array.isArray(request.to) ? request.to : [request.to];
  const challengeId = request.correlationId;
  if (
    request.purpose !== MANAGED_AUTH_PURPOSE ||
    !senderMatchesMailbox(request.from, MANAGED_AUTH_MAILBOX) ||
    recipients.length !== 1 ||
    !extractMailbox(recipients[0]) ||
    recipients[0].trim().toLowerCase() !== extractMailbox(recipients[0]) ||
    !challengeId ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(challengeId) ||
    request.idempotencyKey !== `AUTH_CODE:${challengeId}`
  ) {
    return {
      admitted: false, kind: 'provider_config', code: SMTP_SCOPE_REFUSED_CODE,
      detail: 'Managed SMTP is restricted to one pending email-code challenge and the approved sender.',
    };
  }

  try {
    return await transaction<ManagedAuthSendAdmission>(async (client) => {
      // A fixed, distinct two-int namespace serializes only this sender budget.
      await client.query('SELECT pg_advisory_xact_lock(1179796564, 1)');
      const pending = await client.query<{ id: string }>(
        `SELECT id FROM auth_email_challenges
          WHERE id = $1 AND email = $2 AND purpose = 'authenticate'
            AND status = 'pending' AND smtp_reserved_at IS NULL
            AND expires_at > clock_timestamp()
          FOR UPDATE`,
        [challengeId, recipients[0].trim().toLowerCase()],
      );
      if (pending.rows.length !== 1) {
        return {
          admitted: false, kind: 'provider_error', code: 'smtp_challenge_not_sendable',
          detail: 'The email-code challenge is not eligible for a new SMTP attempt.',
        };
      }

      const usage = await client.query<{ minute_count: string; day_count: string }>(
        `SELECT
           COUNT(*) FILTER (WHERE smtp_reserved_at > clock_timestamp() - INTERVAL '1 minute')::text AS minute_count,
           COUNT(*)::text AS day_count
         FROM auth_email_challenges
         WHERE smtp_reserved_at > clock_timestamp() - INTERVAL '24 hours'`,
      );
      const minuteCount = Number(usage.rows[0]?.minute_count);
      const dayCount = Number(usage.rows[0]?.day_count);
      if (!Number.isSafeInteger(minuteCount) || minuteCount < 0 ||
          !Number.isSafeInteger(dayCount) || dayCount < 0) {
        throw new Error('Managed SMTP capacity could not be determined');
      }
      if (minuteCount >= MANAGED_AUTH_CAPACITY.perMinute || dayCount >= MANAGED_AUTH_CAPACITY.perDay) {
        return {
          admitted: false, kind: 'rate_limited', code: 'smtp_sender_capacity',
          detail: 'The managed authentication sender has reached its bounded send capacity.',
        };
      }

      const reserved = await client.query<{ id: string }>(
        `UPDATE auth_email_challenges SET smtp_reserved_at = clock_timestamp()
          WHERE id = $1 AND smtp_reserved_at IS NULL RETURNING id`,
        [challengeId],
      );
      if (reserved.rows.length !== 1) throw new Error('Managed SMTP reservation failed');
      return { admitted: true };
    });
  } catch {
    return {
      admitted: false, kind: 'provider_config', code: 'smtp_capacity_unavailable',
      detail: 'Managed SMTP capacity could not be reserved. No provider call was made.',
    };
  }
}


const TEAM_NOTICE_REFUSED: ManagedAuthSendAdmission = {
  admitted: false, kind: 'provider_config', code: SMTP_SCOPE_REFUSED_CODE,
  detail: 'Managed SMTP is restricted to one pending email-code challenge and the approved sender.',
};

/**
 * Admit one team notice. Order, all under one transaction and a lock that is distinct from
 * the sign-in lock (so the two budgets never wait on or draw from each other):
 *   1. scope: the recipient is the verified member, belongs to the team, and can see the
 *      conversation (DM participant / channel they may read);
 *   2. debounce: no notice for this (recipient, conversation) since the recipient last read it;
 *   3. budget: 10 a minute, 100 a day, counted from team_notice_reservations only;
 *   4. one durable reservation row, written before any provider call.
 * Any failure to decide or to write refuses. The delivery ledger is not consulted.
 */
async function reserveTeamNoticeSend(request: ManagedAuthSendRequest): Promise<ManagedAuthSendAdmission> {
  const purpose = request.purpose as TeamNoticePurpose;
  const recipients = Array.isArray(request.to) ? request.to : [request.to];
  const memberId = request.memberId;
  const conversationKey = request.correlationId;
  const keyMatch = typeof conversationKey === 'string'
    ? conversationKey.match(/^(dm|channel):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/)
    : null;
  if (
    !senderMatchesMailbox(request.from, MANAGED_AUTH_MAILBOX) ||
    recipients.length !== 1 ||
    typeof recipients[0] !== 'string' ||
    !extractMailbox(recipients[0]) ||
    recipients[0].trim().toLowerCase() !== extractMailbox(recipients[0]) ||
    !memberId || !UUID_RE.test(memberId) ||
    !keyMatch ||
    keyMatch[1] !== (purpose === 'notify:dm' ? 'dm' : 'channel') ||
    request.idempotencyKey !== teamNoticeIdempotencyKey(purpose, memberId, conversationKey as string)
  ) {
    return TEAM_NOTICE_REFUSED;
  }
  const kind = keyMatch[1] as 'dm' | 'channel';
  const conversationId = keyMatch[2];
  const email = recipients[0].trim().toLowerCase();

  try {
    return await transaction<ManagedAuthSendAdmission>(async (client) => {
      // Distinct two-int namespace from the sign-in budget lock (1179796564, 1).
      await client.query('SELECT pg_advisory_xact_lock(1179796564, 2)');

      const scope = kind === 'dm'
        ? await client.query<{ last_read_at: string | null }>(
            `/* team-notice:scope-dm */
             SELECT tdm.last_read_at
               FROM team_dm_members tdm
               JOIN members m ON m.id = tdm.member_id
              WHERE tdm.dm_thread_id = $1 AND tdm.member_id = $2 AND lower(m.email) = $3
                AND EXISTS (SELECT 1 FROM studio_team_members stm WHERE stm.member_id = tdm.member_id)`,
            [conversationId, memberId, email],
          )
        : await client.query<{ last_read_at: string | null; has_marker: boolean }>(
            `/* team-notice:scope-channel */
             SELECT tcr.last_read_at, (tcr.member_id IS NOT NULL) AS has_marker
               FROM team_channels tc
               JOIN members m ON m.id = $2 AND lower(m.email) = $3
               JOIN studio_team_members stm ON stm.team_id = tc.team_id AND stm.member_id = m.id
               LEFT JOIN team_channel_reads tcr ON tcr.channel_id = tc.id AND tcr.member_id = m.id
              WHERE tc.id = $1 AND tc.archived_at IS NULL
                AND (tc.is_private = FALSE OR EXISTS (
                      SELECT 1 FROM team_channel_members tcm
                       WHERE tcm.channel_id = tc.id AND tcm.member_id = m.id))`,
            [conversationId, memberId, email],
          );
      if (scope.rows.length !== 1) {
        return {
          // Not 'provider_config': that kind aborts a whole mention fan-out as transport-wide.
          admitted: false, kind: 'provider_error', code: 'team_notice_recipient_not_eligible',
          detail: 'The notice recipient is not a team member who can see this conversation.',
        };
      }

      // Debounce: a notice already sent that the recipient has not read since.
      // DM: read marker is team_dm_members.last_read_at. Channel: team_channel_reads when the
      // recipient has a row, otherwise at most one per TEAM_NOTICE_MENTION_FALLBACK_HOURS.
      const hasChannelMarker = kind === 'channel' && (scope.rows[0] as { has_marker?: boolean }).has_marker === true;
      const unread = kind === 'dm' || hasChannelMarker
        ? await client.query<{ suppressed: boolean }>(
            `/* team-notice:debounce-read */
             SELECT EXISTS (
               SELECT 1 FROM team_notice_reservations r
                WHERE r.recipient_member_id = $1 AND r.conversation_key = $2
                  AND ($3::timestamptz IS NULL OR $3::timestamptz <= r.reserved_at)
             ) AS suppressed`,
            [memberId, conversationKey, scope.rows[0].last_read_at],
          )
        : await client.query<{ suppressed: boolean }>(
            `/* team-notice:debounce-window */
             SELECT EXISTS (
               SELECT 1 FROM team_notice_reservations r
                WHERE r.recipient_member_id = $1 AND r.conversation_key = $2
                  AND r.reserved_at > clock_timestamp() - ($3::int * INTERVAL '1 hour')
             ) AS suppressed`,
            [memberId, conversationKey, TEAM_NOTICE_MENTION_FALLBACK_HOURS],
          );
      if (unread.rows[0]?.suppressed !== false) {
        // `!== false` so a malformed answer also suppresses rather than sends.
        return {
          admitted: false, kind: 'rate_limited', code: TEAM_NOTICE_SUPPRESSED_CODE,
          detail: 'A notice for this conversation is already waiting; none sent until it is read.',
        };
      }

      const usage = await client.query<{ minute_count: string; day_count: string }>(
        `/* team-notice:usage */
         SELECT
           COUNT(*) FILTER (WHERE reserved_at > clock_timestamp() - INTERVAL '1 minute')::text AS minute_count,
           COUNT(*)::text AS day_count
         FROM team_notice_reservations
         WHERE reserved_at > clock_timestamp() - INTERVAL '24 hours'`,
      );
      const minuteCount = Number(usage.rows[0]?.minute_count);
      const dayCount = Number(usage.rows[0]?.day_count);
      if (!Number.isSafeInteger(minuteCount) || minuteCount < 0 ||
          !Number.isSafeInteger(dayCount) || dayCount < 0) {
        throw new Error('Team notice capacity could not be determined');
      }
      if (minuteCount >= TEAM_NOTICE_CAPACITY.perMinute || dayCount >= TEAM_NOTICE_CAPACITY.perDay) {
        return {
          admitted: false, kind: 'rate_limited', code: TEAM_NOTICE_CAPACITY_CODE,
          detail: 'The team notice allowance is used up for now. No provider call was made.',
        };
      }

      const reserved = await client.query<{ id: string }>(
        `/* team-notice:reserve */
         INSERT INTO team_notice_reservations (recipient_member_id, purpose, conversation_key)
         VALUES ($1, $2, $3) RETURNING id`,
        [memberId, purpose, conversationKey],
      );
      if (reserved.rows.length !== 1) throw new Error('Team notice reservation failed');
      return { admitted: true };
    });
  } catch {
    return {
      // provider_error, not provider_config: a notice that cannot be reserved is not a mail
      // outage, so it must not abort a mention fan-out or page the transport-down alert.
      admitted: false, kind: 'provider_error', code: 'team_notice_capacity_unavailable',
      detail: 'Team notice capacity could not be reserved. No provider call was made.',
    };
  }
}
