import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db/postgres';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { logAuthEvent } from '@/lib/security/authAudit';
import { invitedFieldContext } from '@/lib/nowWhat/invitation';

/**
 * POST /api/now-what/register — arrive through an invitation as the signed-in member.
 *
 * This route does not create accounts. An account is created in one place only:
 * the emailed-code flow (email-code, then verify, then register-email). Here the
 * invitation is checked and the SIGNED-IN member is admitted to the arrival; no
 * member row, email or session is written. With no session the answer is 401
 * SIGN_IN_REQUIRED and the client sends the person to /signin?method=code.
 *
 * The invitation rule lives in `lib/nowWhat/invitation.ts` so the arrival page
 * and this route apply the SAME eligibility test. The page gate governs what is
 * rendered; THIS check remains the authority.
 */

export const dynamic = 'force-dynamic';

const SIGN_IN_REQUIRED = {
  success: false,
  error: 'Sign in with your email to continue.',
  code: 'SIGN_IN_REQUIRED',
};

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const next = typeof body?.next === 'string' ? body.next : '';

    // The invitation is the gate — enforced, not narrated.
    if (!invitedFieldContext(next)) {
      return NextResponse.json(
        { error: 'This door opens with an invitation link. Ask the person who invited you to send theirs again.' },
        { status: 403 }
      );
    }

    const memberId = await getMemberIdFromRequest(request);
    if (!memberId) {
      return NextResponse.json(SIGN_IN_REQUIRED, { status: 401, headers: { 'Cache-Control': 'private, no-store' } });
    }

    const result = await query(`SELECT id, username, name, onboarded FROM members WHERE id = $1`, [memberId]);
    const member = result.rows[0];
    if (!member) {
      return NextResponse.json(SIGN_IN_REQUIRED, { status: 401, headers: { 'Cache-Control': 'private, no-store' } });
    }

    await logAuthEvent({ action: 'now_what_register', memberId: member.id, result: 'success' }, request);

    return NextResponse.json({
      success: true,
      memberId: member.id,
      member: { id: member.id, username: member.username, name: member.name, onboarded: member.onboarded === true },
    });
  } catch (error) {
    console.error('[NowWhatRegister] error:', error);
    return NextResponse.json({ error: 'Something went wrong on our side. Please try again.' }, { status: 500 });
  }
}
