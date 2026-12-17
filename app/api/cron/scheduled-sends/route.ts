export const dynamic = 'force-dynamic';

/**
 * SCHEDULED SENDS — due-send worker (Linux cron / systemd-timer compatible).
 *
 * Poll consent-confirmed, due, pending rows and send each via EmailRouter (Soullab SMTP,
 * founder-approved practitioners only), then record the delivery audit. Rows of a practitioner
 * the founder has not approved are not selected at all: they stay pending, attempts untouched. Security: CRON_SECRET bearer (mirrors session-reminders).
 *
 * Constitutional guardrails (also enforced in the SQL):
 *   - sends ONLY what a human authored and explicitly permitted (consent_confirmed = true)
 *   - sends ONLY when due (scheduled_for <= now())
 *   - email-only (the table's channel CHECK forbids anything else)
 *   - no autonomous selection: every row was authored + confirmed by a human
 *
 * Deploy: a Linux cron entry / systemd timer on minisforum hits this endpoint,
 *   e.g. every minute:  curl -H "Authorization: Bearer $CRON_SECRET" https://soullab.life/api/cron/scheduled-sends
 */

import { NextRequest, NextResponse } from 'next/server';
import db from '@/lib/db/postgres';
import { EmailRouter } from '@/lib/comms/emailRouter';
import { PRACTITIONER_MAIL_GLOBAL_CAPACITY } from '@/lib/email/practitionerMailCapacity';
import { redactEmails } from '@/lib/privacy/redactEmails';

// Never claim more rows than the global per-minute practitioner ceiling admits.
const BATCH = Math.min(25, PRACTITIONER_MAIL_GLOBAL_CAPACITY.perMinute);
// Claim lease: a claimed row's updated_at is bumped, and a row is claimable only when its
// updated_at is older than this. Uses the existing column (no schema change); it also gives
// deferred rows a natural back-off before the next try.
const LEASE_SECONDS = 180;
const MAX_ATTEMPTS = 3;

function verifyCronSecret(request: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    // No secret configured: permit only in development; fail closed in production.
    if (process.env.NODE_ENV === 'development') return true;
    console.warn('[scheduled-send] CRON_SECRET not configured');
    return false;
  }
  return request.headers.get('authorization') === `Bearer ${cronSecret}`;
}

async function processDue() {
  // The consent gate + due gate live in the query: only consent_confirmed, pending, due rows.
  // ATOMIC CLAIM: concurrent cron runs cannot select the same row (FOR UPDATE SKIP LOCKED +
  // lease on updated_at). status is untouched, so deferred/awaiting rows are simply still
  // 'pending' and become claimable again when the lease lapses.
  const due = await db.query(
    `WITH claim AS (
       SELECT s.id
         FROM scheduled_sends s
         JOIN practitioner_mail_grants g ON g.practitioner_id = s.practitioner_id AND g.status = 'approved'
        WHERE s.status = 'pending' AND s.consent_confirmed = true AND s.scheduled_for <= now()
          AND s.updated_at < now() - ($2 * interval '1 second')
        ORDER BY s.scheduled_for ASC
        LIMIT $1
        FOR UPDATE OF s SKIP LOCKED
     ), claimed AS (
       UPDATE scheduled_sends u SET updated_at = now()
         FROM claim WHERE u.id = claim.id
       RETURNING u.id, u.practitioner_id, u.recipient_email, u.recipient_name, u.subject, u.body, u.attempts, u.scheduled_for
     )
     SELECT c.id, c.practitioner_id, c.recipient_email, c.recipient_name, c.subject, c.body, c.attempts,
            p.name AS practitioner_name, p.email AS practitioner_email
       FROM claimed c JOIN practitioners p ON p.id = c.practitioner_id
      ORDER BY c.scheduled_for ASC`,
    [BATCH, LEASE_SECONDS],
  );

  let sent = 0;
  let failed = 0;
  let awaiting = 0;
  let deferred = 0;
  const limitedPractitioners = new Set<string>();

  for (const row of due.rows) {
    if (limitedPractitioners.has(row.practitioner_id)) { deferred++; continue; }
    try {
      const router = new EmailRouter(row.practitioner_id);
      const result = await router.send(
        {
          to: row.recipient_email,
          toName: row.recipient_name || undefined,
          subject: row.subject,
          bodyText: row.body, // plain text, human-authored — no HTML injection surface
          replyTo: row.practitioner_email || 'support@soullab.life',
          purpose: 'practitioner:scheduled-send',
          sourceRef: String(row.id),
          triggerType: 'cron',
          triggerRef: 'scheduled-sends',
        },
        { fromName: row.practitioner_name },
      );

      if (result.status === 'awaiting_approval') {
        // Approval was revoked between the SELECT and the send. Not a failure: leave the row
        // pending, do not count an attempt, record nothing as failed.
        awaiting++;
        continue;
      }

      if (result.status === 'deferred') {
        // A capacity refusal is "not yet", not a failure: row stays pending, attempts unchanged.
        deferred++;
        if (result.code === 'practitioner_daily_limit') {
          limitedPractitioners.add(row.practitioner_id); // skip this practitioner's remaining rows
          continue;
        }
        break; // global ceiling or capacity unavailable: stop the run, no head-of-line spin
      }

      if (result.success) {
        await db.query(
          `UPDATE scheduled_sends
              SET status = 'sent', sent_at = now(), attempts = attempts + 1,
                  provider = $2, provider_message_id = $3, last_error = NULL, updated_at = now()
            WHERE id = $1`,
          [row.id, result.provider, result.id ?? null],
        );
        sent++;
        console.log(`[MAIA/scheduled-send] sent { id: ${row.id}, practitionerPrefix: ${row.practitioner_id.slice(0, 8)}, provider: ${result.provider}, messageId: ${result.id ?? 'n/a'} }`);
      } else {
        const attempts = row.attempts + 1;
        const status = attempts >= MAX_ATTEMPTS ? 'failed' : 'pending';
        await db.query(
          `UPDATE scheduled_sends SET status = $2, attempts = $3, last_error = $4, updated_at = now() WHERE id = $1`,
          [row.id, status, attempts, redactEmails(result.error ?? 'send failed')],
        );
        failed++;
        console.warn(`[MAIA/scheduled-send] failed { id: ${row.id}, attempts: ${attempts}, status: ${status}, error: ${redactEmails(result.error ?? 'unknown')} }`);
      }
    } catch (err) {
      const attempts = row.attempts + 1;
      const status = attempts >= MAX_ATTEMPTS ? 'failed' : 'pending';
      const message = err instanceof Error ? err.message : 'unknown error';
      await db
        .query(`UPDATE scheduled_sends SET status = $2, attempts = $3, last_error = $4, updated_at = now() WHERE id = $1`, [row.id, status, attempts, redactEmails(message)])
        .catch(() => {});
      failed++;
      console.error(`[MAIA/scheduled-send] exception { id: ${row.id}, error: ${redactEmails(message)} }`);
    }
  }

  return { processed: due.rows.length, sent, failed, awaiting, deferred };
}

export async function GET(request: NextRequest) {
  if (!verifyCronSecret(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const summary = await processDue();
    return NextResponse.json({ success: true, timestamp: new Date().toISOString(), ...summary });
  } catch (error) {
    console.error('[scheduled-send] cron error:', error);
    return NextResponse.json({ success: false, error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 });
  }
}

// Allow POST triggers too (some schedulers POST).
export async function POST(request: NextRequest) {
  return GET(request);
}
