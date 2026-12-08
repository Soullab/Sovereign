import { NextRequest, NextResponse } from 'next/server';
import { query, transaction } from '@/lib/db/postgres';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { logAuthEvent } from '@/lib/security/authAudit';
import { doorwayById, doorwaysEnabled } from '@/lib/studios/doorways';
import { CLAIM_INVITATION_SQL, GRANT_FROM_INVITATION_SQL, hashInvitationCode, hashInvitedEmail } from '@/lib/studios/doorwayInvitations';
import { applyChange, writeAudit } from '@/lib/admin/memberPermissions';
import { doorwayReturnPath } from '@/lib/studios/doorwayReturnPath';
import { invitationRedeemIpRefusal } from '@/lib/auth/authRateLimits';

/**
 * POST /api/doorway/register — redeem a Studio doorway invitation as the signed-in member.
 *
 * This route does not create accounts. An account is created in one place only: the emailed-code flow
 * (email-code, then verify, then register-email). Here the invitation is redeemed for the member who is
 * already signed in. With no session the answer is 401 SIGN_IN_REQUIRED and the client sends the person to
 * /signin?method=code.
 *
 * The invitation is the gate, enforced here: the use is claimed atomically INSIDE the same transaction as the
 * redemption record, so a failed redemption gives it back and two people cannot both take the last use. Each
 * invitation is bound to the email it was sent to (hash only); it redeems only for a signed-in member whose
 * own email matches. By itself the invitation admits no one INTO a Studio; that Studio's own gate still decides.
 * A Writer's Studio invitation may carry a dated beta grant chosen by its issuer; it is written in the same
 * transaction, and admission + Pro then follow from it for this member at every entrance.
 *
 * 404 unless STUDIO_DOORWAYS_ENABLED === 'true'.
 */
export const dynamic = 'force-dynamic';

const REFUSED = 'This door opens with an invitation code. Ask the person who invited you to send it again.';
/** The code AND the signed-in member's email must match one open invitation (an invitation is bound to its address). */
const REFUSED_AT_REGISTER =
  'This code and email don’t match an open invitation. Use the email address your invitation was sent to, or ask the person who invited you.';

class InvitationRefused extends Error {}

const SIGN_IN_REQUIRED = {
  success: false,
  error: 'Sign in with your email to continue.',
  code: 'SIGN_IN_REQUIRED',
};

export async function POST(request: NextRequest) {
  if (!doorwaysEnabled()) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  try {
    const body = await request.json().catch(() => ({}));
    const doorway = doorwayById(typeof body.studio === 'string' ? body.studio : null);
    const code = typeof body.code === 'string' ? body.code : '';
    const selectedPath = typeof body.path === 'string' ? body.path : null;

    if (!doorway || code.trim().length < 6 || code.length > 64) {
      return NextResponse.json({ error: REFUSED }, { status: 403 });
    }
    const returnPath = doorwayReturnPath(doorway.id, doorway.studioPath, selectedPath);

    const memberId = await getMemberIdFromRequest(request);
    const signedIn = memberId
      ? (await query<{ id: string; email: string | null; onboarded: boolean | null }>(
          `SELECT id, email, onboarded FROM members WHERE id = $1`,
          [memberId],
        )).rows[0]
      : undefined;
    if (!signedIn) {
      return NextResponse.json(SIGN_IN_REQUIRED, { status: 401, headers: { 'Cache-Control': 'private, no-store' } });
    }
    const memberEmail = (signedIn.email ?? '').trim().toLowerCase();
    if (!memberEmail) {
      return NextResponse.json(
        { success: false, error: REFUSED_AT_REGISTER, code: 'MEMBER_EMAIL_REQUIRED' },
        { status: 403 },
      );
    }

    const limited = await invitationRedeemIpRefusal(request);
    if (limited) return limited;

    const codeHash = hashInvitationCode(code);

    let betaGrantUntil: string | null = null;
    try {
      betaGrantUntil = await transaction(async (tx) => {
        const claimed = await tx.query(CLAIM_INVITATION_SQL, [codeHash, doorway.id, hashInvitedEmail(memberEmail)]);
        if (claimed.rows.length !== 1) throw new InvitationRefused();
        const invitationId = claimed.rows[0].id;
        // Invitation-carried Writer privileges require current issuer authority
        // at redemption, including when the invitation carries only a dated beta grant.
        // Lock the issuer until transaction commit so demotion cannot race admission.
        if (doorway.id === 'writer' &&
            (claimed.rows[0].grants_writers_studio === true || claimed.rows[0].beta_grant_until != null)) {
          const issuer: string | null = claimed.rows[0].issuer_member_id ?? null;
          if (!issuer) throw new InvitationRefused();
          const authority = await tx.query<{ admin_role: string | null }>(
            `SELECT admin_role FROM members WHERE id = $1 FOR UPDATE`,
            [issuer],
          );
          const role = authority.rows[0]?.admin_role;
          if (role !== 'founder' && role !== 'cto') throw new InvitationRefused();
        }
        const carried: { until: Date; cohort: string | null; issuer: string } | null =
          claimed.rows[0].beta_grant_until && doorway.id === 'writer'
            ? { until: claimed.rows[0].beta_grant_until, cohort: claimed.rows[0].beta_grant_cohort ?? null, issuer: claimed.rows[0].issuer_member_id }
            : null;

        // Provenance only; a member records the door they came through once.
        await tx.query(
          `INSERT INTO studio_doorway_redemptions (invitation_id, member_id, studio) VALUES ($1, $2, $3)
             ON CONFLICT (member_id) DO NOTHING`,
          [invitationId, signedIn.id, doorway.id],
        );
        // The invitation's dated beta grant, if the issuer attached one: same transaction, so either the member gets
        // the grant or nothing changes. Admission and Pro then follow from this grant at every entrance.
        if (carried) {
          await tx.query(GRANT_FROM_INVITATION_SQL, [
            signedIn.id, carried.until, carried.cohort, carried.issuer, `Studio doorway invitation #${invitationId}`,
          ]);
        }
        // Writer's Studio access the invitation itself carries: exactly the owner act an owner would make at
        // /studio/settings, the legacy roster row plus its audit record, with the invitation's founder/CTO issuer as
        // the actor, in this same transaction. A refusal aborts the redemption and gives the use back.
        if (claimed.rows[0].grants_writers_studio === true && doorway.id === 'writer') {
          const issuer: string | null = claimed.rows[0].issuer_member_id ?? null;
          if (!issuer) throw new InvitationRefused();

          const change = { permission: 'writers_studio' as const, grant: true };
          const applied = await applyChange(tx, issuer, signedIn.id, change);
          if (applied.status !== 200) throw new Error(`studio access not applied: ${applied.error}`);
          await writeAudit(tx, request, issuer, signedIn.id, change, applied.before, applied.after);
        }
        return carried ? new Date(carried.until).toISOString() : null;
      });
    } catch (e) {
      if (e instanceof InvitationRefused) {
        await logAuthEvent(
          { action: 'register_failed', memberId: signedIn.id, result: 'failure', metadata: { door: 'studio_doorway', studio: doorway.id, reason: 'invitation' } },
          request,
        );
        return NextResponse.json({ error: REFUSED_AT_REGISTER }, { status: 403 });
      }
      throw e;
    }

    await logAuthEvent(
      {
        action: 'register_success', memberId: signedIn.id, result: 'success',
        metadata: { door: 'studio_doorway', studio: doorway.id },
      },
      request,
    );

    return NextResponse.json({
      success: true,
      signedIn: true,
      betaGrantUntil,
      member: { id: signedIn.id, onboarded: signedIn.onboarded === true },
      next: returnPath,
    });
  } catch {
    console.error('[DoorwayRegister] error');
    return NextResponse.json({ error: 'Something went wrong on our side. Please try again.' }, { status: 500 });
  }
}
