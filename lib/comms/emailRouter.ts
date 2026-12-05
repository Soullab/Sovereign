/**
 * EMAIL ROUTER
 * ============
 * Practitioner email through Soullab's own mail design (PRACTITIONER-MAIL-01,
 * founder ruling D3, 2026-12-05).
 *
 * Every practitioner send goes through `sendEmail` — Proton SMTP from
 * `<Practitioner> via Soullab <noreply@soullab.life>`, replies going to the
 * practitioner's own address — and is admitted only for a practitioner the
 * founder has approved (lib/email/practitionerMailCapacity.ts). No vendor API,
 * no bring-your-own key. Until approved, a send reports `awaiting_approval`
 * and nothing leaves.
 *
 * Usage:
 *   const result = await new EmailRouter(practitionerId).send(
 *     { to, subject, bodyText, purpose: 'practitioner:scheduled-send', sourceRef },
 *     { fromName, replyTo },
 *   );
 */

import { sendEmail } from '@/lib/email/sendEmail';
import { MANAGED_AUTH_MAILBOX } from '@/lib/email/senderCapacity';

export interface EmailPayload {
  to: string;
  toName?: string;
  subject: string;
  bodyHtml?: string;
  bodyText: string;
  replyTo?: string;
  tags?: Array<{ name: string; value: string }>;
  /** Registered `practitioner:*` purpose. Required: it selects the admission lane. */
  purpose: string;
  /** Opaque origin reference (scheduled_sends id, portrait slug). Never content. */
  sourceRef?: string;
  triggerType?: 'route' | 'cron' | 'script' | 'worker';
  triggerRef?: string;
}

export interface EmailResult {
  success: boolean;
  id?: string;
  error?: string;
  /** 'deferred' = a capacity refusal (daily limit / shared ceiling): not sent, not failed, retry later. */
  status: 'sent' | 'awaiting_approval' | 'deferred' | 'failed';
  /** Admission/provider code when the send was refused (e.g. 'practitioner_daily_limit'). */
  code?: string;
  provider: 'soullab';
}

export interface EmailDefaults {
  /** Practitioner display name; shown as "<name> via Soullab". */
  fromName: string;
  replyTo?: string;
  /** Ignored. Kept so older call sites type-check; the sender is always the managed mailbox. */
  fromEmail?: string;
}

const MAX_NAME_LENGTH = 60;

/** Display-name safe for an RFC 5322 phrase: no CR/LF, angle brackets, quotes or `@`. */
export function sanitizeDisplayName(name: string): string {
  const cleaned = String(name ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[<>"'`@\\;,:()\[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME_LENGTH)
    .trim();
  return cleaned || 'Your practitioner';
}

export function buildPractitionerFrom(displayName: string): string {
  return `${sanitizeDisplayName(displayName)} via Soullab <${MANAGED_AUTH_MAILBOX}>`;
}

export class EmailRouter {
  private practitionerId: string;

  constructor(practitionerId: string) {
    this.practitionerId = practitionerId;
  }

  async send(payload: EmailPayload, defaults: EmailDefaults): Promise<EmailResult> {
    try {
      const result = await sendEmail({
        purpose: payload.purpose,
        from: buildPractitionerFrom(defaults.fromName),
        to: payload.to,
        subject: payload.subject,
        html: payload.bodyHtml,
        text: payload.bodyText,
        replyTo: payload.replyTo || defaults.replyTo,
        tags: payload.tags,
        practitionerId: this.practitionerId,
        sourceRef: payload.sourceRef,
        triggerType: payload.triggerType,
        triggerRef: payload.triggerRef,
      });

      if (result.success) {
        return { success: true, id: result.id, status: 'sent', provider: 'soullab' };
      }
      if (result.awaitingApproval) {
        return {
          success: false,
          error: 'Your email sending is awaiting Soullab approval.',
          status: 'awaiting_approval',
          provider: 'soullab',
        };
      }
      if (
        result.providerCode === 'practitioner_daily_limit' ||
        result.providerCode === 'practitioner_capacity' ||
        result.providerCode === 'practitioner_capacity_unavailable'
      ) {
        return { success: false, error: result.error, status: 'deferred', code: result.providerCode, provider: 'soullab' };
      }
      return { success: false, error: result.error ?? 'send failed', status: 'failed', provider: 'soullab' };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error';
      console.error('[EmailRouter] send failed:', message);
      return { success: false, error: message, status: 'failed', provider: 'soullab' };
    }
  }
}

export async function sendPractitionerEmail(
  practitionerId: string,
  payload: EmailPayload,
  defaults: EmailDefaults,
): Promise<EmailResult> {
  return new EmailRouter(practitionerId).send(payload, defaults);
}
