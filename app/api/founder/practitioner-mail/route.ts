export const dynamic = 'force-dynamic';

/**
 * PRACTITIONER-MAIL-01 — founder control for practitioner email approval.
 *
 * The founder approves each practitioner once (and may revoke at any time). The founder
 * never sees message content: this route returns COUNTS ONLY — no recipients, subjects
 * or bodies — because practitioner–client correspondence is private.
 */

import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db/postgres';
import { requireFounder } from '@/lib/founder/founderAuth';
import { PRACTITIONER_MAIL_DEFAULT_DAILY_LIMIT } from '@/lib/email/practitionerMailCapacity';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET() {
  const auth = await requireFounder();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const result = await query(
      `SELECT p.id AS practitioner_id, p.name,
              COALESCE(g.status, 'not_approved') AS grant_status,
              g.daily_limit,
              (SELECT COUNT(*)::int FROM practitioner_mail_reservations r
                WHERE r.practitioner_id = p.id AND r.reserved_at > now() - interval '24 hours') AS sent_24h,
              (SELECT COUNT(*)::int FROM scheduled_sends s
                WHERE s.practitioner_id = p.id AND s.status = 'pending' AND s.consent_confirmed = true) AS pending_scheduled
         FROM practitioners p
         LEFT JOIN practitioner_mail_grants g ON g.practitioner_id = p.id
        WHERE g.practitioner_id IS NOT NULL
           OR EXISTS (SELECT 1 FROM scheduled_sends s WHERE s.practitioner_id = p.id)
           OR EXISTS (SELECT 1 FROM soul_portraits sp WHERE sp.owner_member_id = p.member_id)
        ORDER BY p.name ASC
        LIMIT 200`,
    );
    return NextResponse.json({
      practitioners: result.rows.map((r) => ({
        practitionerId: r.practitioner_id,
        name: r.name,
        grantStatus: r.grant_status,
        dailyLimit: r.daily_limit ?? null,
        sentLast24h: r.sent_24h,
        pendingScheduled: r.pending_scheduled,
      })),
      defaultDailyLimit: PRACTITIONER_MAIL_DEFAULT_DAILY_LIMIT,
    });
  } catch (error) {
    console.error('[founder/practitioner-mail] GET error:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Could not load practitioner mail status' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireFounder();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await request.json().catch(() => null);
  const practitionerId = typeof body?.practitionerId === 'string' ? body.practitionerId : '';
  const action = body?.action;
  if (!UUID.test(practitionerId) || (action !== 'approve' && action !== 'revoke')) {
    return NextResponse.json({ error: 'practitionerId and action (approve|revoke) are required' }, { status: 400 });
  }

  try {
    const exists = await query(`SELECT 1 FROM practitioners WHERE id = $1`, [practitionerId]);
    if (exists.rows.length === 0) {
      return NextResponse.json({ error: 'Practitioner not found' }, { status: 404 });
    }
    let loggedLimit: number | null = null;
    if (action === 'approve') {
      const limit = body?.dailyLimit === undefined ? PRACTITIONER_MAIL_DEFAULT_DAILY_LIMIT : Number(body.dailyLimit);
      if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
        return NextResponse.json({ error: 'dailyLimit must be an integer from 1 to 500' }, { status: 400 });
      }
      await query(
        `INSERT INTO practitioner_mail_grants (practitioner_id, status, daily_limit, approved_by, approved_at, revoked_at, updated_at)
         VALUES ($1, 'approved', $2, $3, now(), NULL, now())
         ON CONFLICT (practitioner_id) DO UPDATE
           SET status = 'approved', daily_limit = EXCLUDED.daily_limit, approved_by = EXCLUDED.approved_by,
               approved_at = now(), revoked_at = NULL, revoked_by = NULL, updated_at = now()`,
        [practitionerId, limit, auth.memberId],
      );
      loggedLimit = limit;
    } else {
      await query(
        `UPDATE practitioner_mail_grants SET status = 'revoked', revoked_at = now(), revoked_by = $2, updated_at = now()
          WHERE practitioner_id = $1`,
        [practitionerId, auth.memberId],
      );
    }
    // One audit line: ids and action only, never content.
    console.log(`[MAIA/practitioner-mail] grant ${action} practitioner=${practitionerId} limit=${loggedLimit ?? 'n/a'} actor=${auth.memberId}`);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('[founder/practitioner-mail] POST error:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Could not update practitioner mail grant' }, { status: 500 });
  }
}
