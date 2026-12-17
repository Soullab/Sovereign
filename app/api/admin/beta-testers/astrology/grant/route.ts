/**
 * POST /api/admin/beta-testers/astrology/grant   { memberId, action: 'grant' | 'revoke', reason }
 *
 * Founder only. Opens or closes one member's Astrology Studio tester access by
 * appending to the audited astro_pro_tester_grant_events log, attributed to the
 * session-verified founder. A reason is required. The founder's own id is
 * refused. If the member's latest event already says the same thing, nothing is
 * written. Any failure refuses the write.
 */
import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db/postgres';
import { hasActiveProTesterGrant, recordProTesterGrantEvent } from '@/lib/astrology/proTesterGrants';
import { PRO_UUID, requireProFounder } from '@/lib/astrology/proTesterAdminAuth';

export const dynamic = 'force-dynamic';

const MAX_REASON = 500;

export async function POST(req: NextRequest) {
  const gate = await requireProFounder(req);
  if (!gate.ok) return gate.response;
  if (!(req.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) {
    // JSON only: a cross-site form or text/plain post cannot reach this route without a CORS preflight.
    return NextResponse.json({ error: 'JSON required' }, { status: 415 });
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }
  const memberId = typeof body?.memberId === 'string' ? body.memberId.trim().toLowerCase() : '';
  const action = body?.action;
  const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';

  if (!PRO_UUID.test(memberId)) return NextResponse.json({ error: 'Invalid member' }, { status: 400 });
  if (action !== 'grant' && action !== 'revoke') {
    return NextResponse.json({ error: 'Action must be grant or revoke' }, { status: 400 });
  }
  if (reason.length === 0) return NextResponse.json({ error: 'A reason is required' }, { status: 400 });
  if (reason.length > MAX_REASON) {
    return NextResponse.json({ error: `Reason must be ${MAX_REASON} characters or fewer` }, { status: 400 });
  }
  if (memberId === gate.founderMemberId) {
    return NextResponse.json({ error: 'The founder needs no grant' }, { status: 400 });
  }

  try {
    const member = await query<{ username: string | null }>('SELECT username FROM members WHERE id = $1', [memberId]);
    if (member.rows.length !== 1) return NextResponse.json({ error: 'Member not found' }, { status: 404 });

    const open = await hasActiveProTesterGrant(memberId);
    if (action === 'grant' && open) {
      return NextResponse.json({ ok: true, changed: false, message: 'Already open', state: 'open' });
    }
    if (action === 'revoke' && !open) {
      return NextResponse.json({ ok: true, changed: false, message: 'Already closed', state: 'closed' });
    }

    await recordProTesterGrantEvent({ memberId, action, actorMemberId: gate.founderMemberId, reason });
    return NextResponse.json({
      ok: true,
      changed: true,
      message: action === 'grant' ? 'Opened' : 'Closed',
      state: action === 'grant' ? 'open' : 'closed',
      username: member.rows[0].username,
    });
  } catch (err) {
    console.error('[admin/beta-testers/astrology/grant] DB error:', err);
    return NextResponse.json({ error: 'Database error' }, { status: 500 });
  }
}
