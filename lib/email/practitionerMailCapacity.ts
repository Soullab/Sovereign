/**
 * PRACTITIONER-MAIL-01 — admission for practitioner mail through Soullab's own SMTP identity.
 *
 * Founder ruling D3 (2026-12-05, Soullab/Sovereign#1908): the founder approves each practitioner
 * once; until then their sends wait. Each approved practitioner has a daily limit. Practitioner
 * mail NEVER consumes the sign-in-code budget (senderCapacity.ts): this module counts only its
 * own reservation table and uses a different advisory lock.
 *
 * Privacy: a reservation records practitioner, purpose and an opaque source reference. It never
 * holds a recipient, subject or body — the founder sees counts, not correspondence.
 *
 * Fails closed: any database error means no provider call.
 */

import { transaction } from '@/lib/db/postgres';
import { isRegisteredPurpose } from './purpose';
import { MANAGED_AUTH_MAILBOX, extractMailbox, senderMatchesMailbox } from './senderCapacity';

// Global practitioner ceiling across ALL practitioners. Conservative: with the 500/day auth budget
// the managed mailbox stays inside a modest daily envelope. Local limits, not a claim about the
// provider's account quota.
export const PRACTITIONER_MAIL_GLOBAL_CAPACITY = { perMinute: 10, perDay: 100 } as const;
export const PRACTITIONER_MAIL_DEFAULT_DAILY_LIMIT = 20;
export const PRACTITIONER_MAIL_PURPOSE_PREFIX = 'practitioner:' as const;

// Distinct from the auth budget's (1179796564, 1).
const LOCK_NAMESPACE = 1179796564;
const LOCK_KEY = 2;

export function isPractitionerPurpose(purpose: string): boolean {
  return typeof purpose === 'string' && purpose.startsWith(PRACTITIONER_MAIL_PURPOSE_PREFIX);
}

export interface PractitionerSendRequest {
  practitionerId?: string;
  purpose: string;
  from: string;
  to: string | string[];
  /** Opaque reference (scheduled_sends id, portrait slug). Never a recipient or content. */
  sourceRef?: string;
}

export type PractitionerSendAdmission =
  | { admitted: true }
  | {
      admitted: false;
      kind: 'provider_config' | 'rate_limited' | 'provider_error';
      code:
        | 'practitioner_scope_refused'
        | 'practitioner_not_approved'
        | 'practitioner_daily_limit'
        | 'practitioner_capacity'
        | 'practitioner_capacity_unavailable';
      detail: string;
      /** True only when the refusal is "waiting for founder approval". */
      awaitingApproval?: boolean;
    };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function reservePractitionerSend(
  request: PractitionerSendRequest,
): Promise<PractitionerSendAdmission> {
  const recipients = Array.isArray(request.to) ? request.to : [request.to];
  if (
    !request.practitionerId || !UUID.test(request.practitionerId) ||
    !isPractitionerPurpose(request.purpose) || !isRegisteredPurpose(request.purpose) ||
    !senderMatchesMailbox(request.from, MANAGED_AUTH_MAILBOX) ||
    recipients.length !== 1 || typeof recipients[0] !== 'string' ||
    !extractMailbox(recipients[0])
  ) {
    return {
      admitted: false, kind: 'provider_config', code: 'practitioner_scope_refused',
      detail: 'Practitioner mail requires a practitioner, a registered practitioner purpose, one recipient and the Soullab sender.',
    };
  }
  const practitionerId = request.practitionerId;
  const sourceRef = request.sourceRef ? request.sourceRef.slice(0, 200) : null;

  try {
    return await transaction<PractitionerSendAdmission>(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock($1, $2)', [LOCK_NAMESPACE, LOCK_KEY]);

      const grant = await client.query<{ status: string; daily_limit: number }>(
        `SELECT status, daily_limit FROM practitioner_mail_grants WHERE practitioner_id = $1`,
        [practitionerId],
      );
      const g = grant.rows[0];
      if (!g || g.status !== 'approved') {
        return {
          admitted: false, kind: 'provider_config', code: 'practitioner_not_approved',
          detail: 'Practitioner email is awaiting Soullab approval.', awaitingApproval: true,
        };
      }
      const dailyLimit = Number(g.daily_limit);
      if (!Number.isSafeInteger(dailyLimit) || dailyLimit < 1) {
        throw new Error('Practitioner daily limit is invalid');
      }

      const usage = await client.query<{ own_day: string; all_minute: string; all_day: string }>(
        `SELECT
           COUNT(*) FILTER (WHERE practitioner_id = $1)::text AS own_day,
           COUNT(*) FILTER (WHERE reserved_at > clock_timestamp() - INTERVAL '1 minute')::text AS all_minute,
           COUNT(*)::text AS all_day
         FROM practitioner_mail_reservations
         WHERE reserved_at > clock_timestamp() - INTERVAL '24 hours'`,
        [practitionerId],
      );
      const ownDay = Number(usage.rows[0]?.own_day);
      const allMinute = Number(usage.rows[0]?.all_minute);
      const allDay = Number(usage.rows[0]?.all_day);
      if (![ownDay, allMinute, allDay].every((n) => Number.isSafeInteger(n) && n >= 0)) {
        throw new Error('Practitioner mail capacity could not be determined');
      }
      if (ownDay >= dailyLimit) {
        return {
          admitted: false, kind: 'rate_limited', code: 'practitioner_daily_limit',
          detail: 'This practitioner has reached their daily email limit.',
        };
      }
      if (
        allMinute >= PRACTITIONER_MAIL_GLOBAL_CAPACITY.perMinute ||
        allDay >= PRACTITIONER_MAIL_GLOBAL_CAPACITY.perDay
      ) {
        return {
          admitted: false, kind: 'rate_limited', code: 'practitioner_capacity',
          detail: 'The shared practitioner sender has reached its bounded send capacity.',
        };
      }

      await client.query(
        `INSERT INTO practitioner_mail_reservations (practitioner_id, purpose, source_ref)
         VALUES ($1, $2, $3)`,
        [practitionerId, request.purpose, sourceRef],
      );
      return { admitted: true };
    });
  } catch (err) {
    // Class/code only: no recipient, no content.
    const e = err as { name?: unknown; code?: unknown } | null;
    console.error('[MAIA/practitioner-mail] capacity unavailable', {
      errorClass: typeof e?.name === 'string' ? e.name : 'unknown',
      code: typeof e?.code === 'string' ? e.code : undefined,
    });
    return {
      admitted: false, kind: 'provider_config', code: 'practitioner_capacity_unavailable',
      detail: 'Practitioner mail capacity could not be reserved. No provider call was made.',
    };
  }
}
