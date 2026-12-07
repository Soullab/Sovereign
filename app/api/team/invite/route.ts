import { NextRequest, NextResponse } from 'next/server';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { query } from '@/lib/db/postgres';
import { sendEmail } from '@/lib/email/sendEmail';
import { addMemberToTeam, canInviteToTeam, isTeamMember } from '@/lib/team/teamMembership';
import { buildExistingMemberEmail, buildNewInviteEmail, MAX_INVITE_NOTE_CHARS } from '@/lib/team/inviteEmail';
import { deliveryFromSend, rateLimitScopeFromSend } from '@/lib/team/inviteDelivery';

export const dynamic = 'force-dynamic';

const FROM = 'Soullab <noreply@soullab.life>';
// Responses that carry an invite link are never cached by a browser or a shared cache.
const NO_STORE = { 'Cache-Control': 'private, no-store' };

export async function POST(request: NextRequest) {
  const memberId = await getMemberIdFromRequest(request);
  if (!memberId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = await request.json();
  const { email } = body as { email?: string };
  // Member-supplied free text. Anything that is not a string is dropped, not coerced.
  const message = typeof (body as { message?: unknown })?.message === 'string'
    ? ((body as { message: string }).message)
    : undefined;

  if (!email || typeof email !== 'string') {
    return NextResponse.json({ error: 'email is required' }, { status: 400 });
  }
  if (message !== undefined && Array.from(message).length > MAX_INVITE_NOTE_CHARS) {
    return NextResponse.json(
      { error: `The personal note must be ${MAX_INVITE_NOTE_CHARS} characters or fewer` },
      { status: 400 }
    );
  }

  // Basic email validation
  const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRe.test(email)) {
    return NextResponse.json({ error: 'Invalid email address' }, { status: 400 });
  }

  const normalizedEmail = email.trim().toLowerCase();

  /* COLAB-BETA-01 — the invitation names its Co-Lab, or says it is inferring.
     `resolveTeamIdForInviter()` falls back to the OLDEST studio_team, so an
     invite meant for a new cohort could quietly land someone in the original
     shared workspace. An explicit teamId removes the guess.

     AUTHORIZATION: naming a team is not permission to add people to it. The
     inviter must already be a member of the team they are inviting into,
     otherwise any signed-in member could inject people into any Co-Lab. */
  const requestedTeamId = typeof (body as { teamId?: unknown })?.teamId === 'string'
    ? ((body as { teamId: string }).teamId).trim()
    : null;

  /* B · A NEW invitation must name its destination. Inference survives only for
     pre-migration rows already in the table, never for anything created here:
     resolveTeamIdForInviter() falls back to the OLDEST studio_team, so silently
     inferring is how a Beta Co-Lab invite becomes a Team Soullab membership. */
  if (!requestedTeamId) {
    return NextResponse.json(
      { error: 'teamId is required — an invitation must name the Co-Lab it is for' },
      { status: 400 }
    );
  }

  /* C · Membership is not permission. The caller chooses the invited role, so a
     plain member — or a viewer — could otherwise invite someone in as an admin.
     The team-management contract already requires admin+ to invite; enforce it
     where invitations are actually created. */
  if (!(await canInviteToTeam(requestedTeamId, memberId))) {
    return NextResponse.json(
      { error: 'Only a Co-Lab owner or admin can invite people' },
      { status: 403 }
    );
  }

  const invitedRole: 'owner' | 'admin' | 'member' | 'viewer' =
    (body as { role?: unknown })?.role === 'admin' ? 'admin'
    : (body as { role?: unknown })?.role === 'viewer' ? 'viewer'
    : 'member';

  // Inviter display name — used in both the new-invite and existing-member emails.
  const inviterRes = await query<{ name: string | null; username: string }>(
    `SELECT name, username FROM members WHERE id = $1`,
    [memberId]
  );
  const inviter = inviterRes.rows[0];
  const inviterName = inviter?.name || inviter?.username || 'A Soullab member';

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'https://soullab.life';

  // ── Existing member ────────────────────────────────────────────────
  // They already have a Soullab account. Don't dead-end: add them to the
  // inviter's workspace and point them at sign-in (no invite token needed).
  const existing = await query<{ id: string }>(
    `SELECT id FROM members WHERE LOWER(email) = $1`,
    [normalizedEmail]
  );
  if (existing.rows.length > 0) {
    const existingMemberId = existing.rows[0].id;
    /* F · membership is OBSERVED, not inferred from the insert's return value:
       addMemberToTeam() returns false for both a swallowed failure and an
       already-existing membership. */
    await addMemberToTeam(requestedTeamId, existingMemberId, invitedRole);
    const addedToTeam = await isTeamMember(requestedTeamId, existingMemberId);
    if (!addedToTeam) {
      return NextResponse.json(
        { error: 'Could not add that member to the Co-Lab — nothing was sent' },
        { status: 500 }
      );
    }

    const signinUrl = `${appUrl}/signin`;
    const existingMail = buildExistingMemberEmail({ inviterName, message, signinUrl });
    const existingSend = await sendEmail({
      purpose: 'invite:team',
      from: FROM,
      to: normalizedEmail,
      subject: existingMail.subject,
      idempotencyKey: `invite:team:existing:${existingMemberId}`,
      // Admission re-checks all of this against the database; it is not trusted from here.
      teamInvite: {
        kind: 'existing_member', teamId: requestedTeamId, inviterId: memberId,
        recipientMemberId: existingMemberId,
      },
      html: existingMail.html,
      text: existingMail.text,
    });
    // Non-fatal — the member was still added to the workspace — but the
    // refusal is REPORTED. `sendEmail` resolves on a provider refusal, so the
    // try/catch this replaces could never have observed one.
    if (!existingSend.success) {
      console.error(
        `[team/invite] existing-member email NOT SENT delivery=${deliveryFromSend(existingSend)} failureKind=${existingSend.failureKind ?? 'unclassified'} providerCode=${existingSend.providerCode ?? 'unnamed'}`
      );
    }

    // `delivery: 'accepted'` means the mail provider accepted the message for sending — not that it
    // arrived. `emailSent` is kept for older callers and means exactly the same thing.
    return NextResponse.json({
      ok: true,
      alreadyMember: true,
      addedToTeam,
      inviteCreated: false,
      delivery: deliveryFromSend(existingSend),
      ...(rateLimitScopeFromSend(existingSend) ? { rateLimit: rateLimitScopeFromSend(existingSend) } : {}),
      emailSent: existingSend.success,
    }, { headers: NO_STORE });
  }

  // ── New person ─────────────────────────────────────────────────────
  // Check for an existing pending invite for this email.
  /* D · A pending invite is identified by (email, destination), not email alone.
     Matching on email alone recycled ANY live token for that person — including
     a legacy row with no team_id, or one for a different Co-Lab — and refreshed
     only its expiry, so the returned link still pointed at the old destination.
     A pending invite to a DIFFERENT team is left untouched and a new one is
     created for this team. */
  const pendingInvite = await query<{ id: string; token: string }>(
    `SELECT id, token FROM team_invites
     WHERE LOWER(email) = $1 AND accepted_at IS NULL AND expires_at > NOW()
       AND team_id = $2
     LIMIT 1`,
    [normalizedEmail, requestedTeamId]
  );

  let inviteId: string;
  let token: string;
  let expiresAtRaw: string | Date | null | undefined;

  if (pendingInvite.rows.length > 0) {
    // Refresh expiry on existing pending invite
    const row = pendingInvite.rows[0];
    const refreshed = await query<{ expires_at: string | Date }>(
      `UPDATE team_invites
          SET expires_at = NOW() + INTERVAL '7 days', role = $2
        WHERE id = $1
        RETURNING expires_at`,
      [row.id, invitedRole]
    );
    inviteId = row.id;
    token = row.token;
    expiresAtRaw = refreshed.rows[0]?.expires_at;
  } else {
    // Create new invite
    const insert = await query<{ id: string; token: string; expires_at: string | Date }>(
      `INSERT INTO team_invites (email, invited_by, message, team_id, role)
       VALUES ($1, $2, $3, $4, $5) RETURNING id, token, expires_at`,
      [normalizedEmail, memberId, message ?? null, requestedTeamId, invitedRole]
    );
    inviteId = insert.rows[0].id;
    token = insert.rows[0].token;
    expiresAtRaw = insert.rows[0].expires_at;
  }

  const acceptUrl = `${appUrl}/team/invite/${token}`;

  const inviteMail = buildNewInviteEmail({ inviterName, message, acceptUrl });
  const inviteSend = await sendEmail({
    purpose: 'invite:team',
    from: FROM,
    to: normalizedEmail,
    subject: inviteMail.subject,
    idempotencyKey: `invite:team:${inviteId}`,
    // Admission re-checks the invite (pending, unexpired, this Co-Lab, this address), the inviter's
    // authority and the sending limits. Re-inviting inside the per-invite window is suppressed there.
    teamInvite: { kind: 'invite', teamId: requestedTeamId, inviterId: memberId, inviteId },
    html: inviteMail.html,
    text: inviteMail.text,
  });
  // The invite row exists regardless — but the caller is TOLD what happened to the email, so an
  // admin is not left believing someone was emailed when it was not.
  const delivery = deliveryFromSend(inviteSend);
  if (!inviteSend.success) {
    console.error(
      `[team/invite] invite email NOT SENT delivery=${delivery} failureKind=${inviteSend.failureKind ?? 'unclassified'} providerCode=${inviteSend.providerCode ?? 'unnamed'}`
    );
  }

  const expiresAt = expiresAtRaw ? new Date(expiresAtRaw).toISOString() : undefined;

  // `inviteUrl` goes only to this authorized inviter (a Co-Lab owner/admin), so they can hand the
  // link over themselves when the email did not go. `delivery: 'accepted'` means the mail provider
  // accepted the message for sending, not that it arrived; `emailSent` is kept for older callers.
  return NextResponse.json({
    ok: true,
    inviteCreated: true,
    inviteId,
    delivery,
    ...(rateLimitScopeFromSend(inviteSend) ? { rateLimit: rateLimitScopeFromSend(inviteSend) } : {}),
    inviteUrl: acceptUrl,
    expiresAt,
    emailSent: inviteSend.success,
  }, { headers: NO_STORE });
}
