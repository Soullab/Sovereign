export const dynamic = 'force-dynamic';

/**
 * TEAM-INVITE-MAIL-01 — founder control for automatic Co-Lab invitation email.
 *
 * The founder approves each Co-Lab once (and may revoke at any time). Until then the Co-Lab's
 * invitations are still created and its admins share the link by hand; no automatic email is sent.
 * This route returns COUNTS ONLY — no recipients, subjects, bodies or invite links.
 */

import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db/postgres';
import { requireFounder } from '@/lib/founder/founderAuth';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_STORE = { 'Cache-Control': 'private, no-store' };

export async function GET() {
  const auth = await requireFounder();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const result = await query(
      `SELECT t.id AS team_id, t.name,
              (SELECT COUNT(*)::int FROM studio_team_members m WHERE m.team_id = t.id) AS member_count,
              (SELECT COUNT(*)::int FROM team_invite_mail_reservations r
                WHERE r.team_id = t.id AND r.reserved_at > now() - interval '30 days') AS invites_emailed_30d,
              CASE WHEN g.team_id IS NULL THEN 'not_approved'
                   WHEN g.approved_at IS NOT NULL AND g.revoked_at IS NULL THEN 'approved'
                   WHEN g.revoked_at IS NOT NULL THEN 'revoked'
                   ELSE 'not_approved' END AS approval
         FROM studio_teams t
         LEFT JOIN colab_invite_mail_grants g ON g.team_id = t.id
        ORDER BY t.name ASC
        LIMIT 200`,
    );
    return NextResponse.json(
      {
        colabs: result.rows.map((r) => ({
          teamId: r.team_id,
          name: r.name,
          memberCount: r.member_count,
          invitesEmailedLast30Days: r.invites_emailed_30d,
          approval: r.approval,
        })),
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    console.error('[founder/colab-invite-mail] GET error:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Could not load Co-Lab invitation email status' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireFounder();
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const body = await request.json().catch(() => null);
  const teamId = typeof body?.teamId === 'string' ? body.teamId : '';
  const action = body?.action;
  if (!UUID.test(teamId) || (action !== 'approve' && action !== 'revoke')) {
    return NextResponse.json({ error: 'teamId and action (approve|revoke) are required' }, { status: 400 });
  }

  try {
    const exists = await query(`SELECT 1 FROM studio_teams WHERE id = $1`, [teamId]);
    if (exists.rows.length === 0) {
      return NextResponse.json({ error: 'Co-Lab not found' }, { status: 404 });
    }
    if (action === 'approve') {
      await query(
        `INSERT INTO colab_invite_mail_grants (team_id, approved_by, approved_at, revoked_at, revoked_by, updated_at)
         VALUES ($1, $2, now(), NULL, NULL, now())
         ON CONFLICT (team_id) DO UPDATE
           SET approved_by = EXCLUDED.approved_by, approved_at = now(),
               revoked_at = NULL, revoked_by = NULL, updated_at = now()`,
        [teamId, auth.memberId],
      );
    } else {
      await query(
        `UPDATE colab_invite_mail_grants SET revoked_at = now(), revoked_by = $2, updated_at = now()
          WHERE team_id = $1`,
        [teamId, auth.memberId],
      );
    }
    // One audit line: ids and action only, never content.
    console.log(`[MAIA/colab-invite-mail] grant ${action} team=${teamId} actor=${auth.memberId}`);
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (error) {
    console.error('[founder/colab-invite-mail] POST error:', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Could not update Co-Lab invitation email approval' }, { status: 500 });
  }
}
