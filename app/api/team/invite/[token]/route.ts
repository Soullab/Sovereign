import { NextRequest, NextResponse } from 'next/server';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { query, transaction } from '@/lib/db/postgres';
import { resolveTeamIdForInviter, canInviteToTeam } from '@/lib/team/teamMembership';
import { maskEmail } from '@/lib/team/inviteAccess';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store' };

interface InviteRow {
  id: string;
  email: string;
  message: string | null;
  accepted_at: string | null;
  expires_at: string;
  created_at: string;
  invited_by_name: string | null;
  invited_by_username: string;
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params;

  const result = await query<InviteRow>(
    `SELECT ti.id, ti.email, ti.message, ti.accepted_at, ti.expires_at, ti.created_at,
            m.name AS invited_by_name, m.username AS invited_by_username
     FROM team_invites ti
     JOIN members m ON m.id = ti.invited_by
     WHERE ti.token = $1`,
    [token]
  );

  if (!result.rows[0]) {
    return NextResponse.json({ error: 'Invite not found' }, { status: 404, headers: NO_STORE });
  }

  const invite = result.rows[0];
  const expired = new Date(invite.expires_at) < new Date();

  // This route is public (the link is the credential). It never returns the full invited address:
  // only a masked hint, and never from a cache.
  return NextResponse.json({
    id: invite.id,
    maskedEmail: maskEmail(invite.email),
    message: invite.message,
    inviterName: invite.invited_by_name || invite.invited_by_username,
    acceptedAt: invite.accepted_at,
    expiresAt: invite.expires_at,
    expired,
  }, { headers: NO_STORE });
}

// DELETE /api/team/invite/[token] — revoke by id or token.
// Allowed for a global admin / team_admin, or for an owner/admin of the Co-Lab the invite is for.
// Revoking deletes the row, so the link stops working everywhere (view, accept, register).
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params;
  const memberId = await getMemberIdFromRequest(request);
  if (!memberId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const adminCheck = await query(
    `SELECT 1 FROM members WHERE id = $1 AND ('team_admin' = ANY(roles) OR 'admin' = ANY(roles))`,
    [memberId]
  );
  const isGlobalAdmin = Boolean(adminCheck.rows[0]);

  if (!isGlobalAdmin) {
    // A Co-Lab owner/admin may revoke invites FOR THEIR CO-LAB only. A legacy invite with no
    // team_id belongs to no Co-Lab, so only a global admin may revoke it.
    // token param may be a UUID id or a hex token — match either (still pending only).
    const target = await query<{ team_id: string | null }>(
      `SELECT team_id FROM team_invites WHERE (id::text = $1 OR token = $1) AND accepted_at IS NULL`,
      [token]
    );
    const teamId = target.rows[0]?.team_id ?? null;
    // Do not reveal whether an invite exists to someone who may not manage it.
    if (!teamId || !(await canInviteToTeam(teamId, memberId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
  }

  // token param may be a UUID id or a hex token — match either
  const result = await query(
    `DELETE FROM team_invites WHERE (id::text = $1 OR token = $1) AND accepted_at IS NULL RETURNING id`,
    [token]
  );

  if (!result.rows[0]) return NextResponse.json({ error: 'Invite not found or already accepted' }, { status: 404 });
  return NextResponse.json({ ok: true });
}

/** Raised inside the accept transaction to roll it back and answer with a specific refusal. */
class AcceptRefusal extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = 'AcceptRefusal';
  }
}

/**
 * Accepting an invitation is how a person JOINS a Co-Lab, so it is one atomic operation: the invite
 * row is locked, everything is re-checked under that lock, membership is added, and the invite is
 * consumed — or none of it happens. Two concurrent accepts serialize on the row lock and the second
 * sees `accepted_at` set (409); a revoke is a deleted row (404).
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params;

  const memberId = await getMemberIdFromRequest(request);
  if (!memberId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const joined = await transaction(async (client) => {
      const invite = await client.query<{
        id: string; email: string | null; accepted_at: string | null; live: boolean;
        team_id: string | null; role: string | null; invited_by: string | null;
      }>(
        `SELECT id, email, accepted_at, (expires_at > clock_timestamp()) AS live,
                team_id, role, invited_by
           FROM team_invites WHERE token = $1 FOR UPDATE`,
        [token]
      );
      const row = invite.rows[0];
      if (!row) throw new AcceptRefusal(404, 'Invite not found');
      if (row.accepted_at) throw new AcceptRefusal(409, 'This invite has already been used');
      if (!row.live) throw new AcceptRefusal(410, 'This invite has expired');

      /* The token is not the only credential. Possession of a link plus ANY signed-in account must
         not consume the invite: the signed-in member's email must be the invite's. */
      const claimant = await client.query<{ email: string | null }>(
        `SELECT email FROM members WHERE id = $1`,
        [memberId]
      );
      const claimantEmail = (claimant.rows[0]?.email ?? '').trim().toLowerCase();
      if (!claimantEmail || claimantEmail !== (row.email ?? '').trim().toLowerCase()) {
        throw new AcceptRefusal(403, 'This invitation was sent to a different email address');
      }

      // Legacy invites (team_id NULL) fall back to the inviter's team so old links do not dead-end.
      const destination = row.team_id ?? (await resolveTeamIdForInviter(row.invited_by));
      if (!destination) {
        throw new AcceptRefusal(409, 'This invitation names no Co-Lab — ask for a new invite');
      }

      /* The invitation carries the inviter's authority. If they have since left or lost owner/admin
         rights in that Co-Lab, the link no longer speaks for anyone. */
      // Read on this transaction's own connection: a consistent read, and no second
      // pool connection held while the invite row is locked.
      const inviterRole = row.invited_by
        ? (await client.query<{ role: string }>(
            `SELECT role FROM studio_team_members WHERE team_id = $1 AND member_id = $2`,
            [destination, row.invited_by]
          )).rows[0]?.role
        : undefined;
      if (inviterRole !== 'owner' && inviterRole !== 'admin') {
        throw new AcceptRefusal(
          403,
          'The person who invited you can no longer invite people to this Co-Lab — ask for a new invite'
        );
      }

      const role = (['owner', 'admin', 'member', 'viewer'] as const).find((r) => r === row.role) ?? 'member';
      await client.query(
        `INSERT INTO studio_team_members (team_id, member_id, role)
         VALUES ($1, $2, $3)
         ON CONFLICT (team_id, member_id) DO NOTHING`,
        [destination, memberId, role]
      );
      // Membership is OBSERVED, not inferred from the insert (which also reports 0 rows for
      // "already a member").
      const observed = await client.query(
        `SELECT 1 FROM studio_team_members WHERE team_id = $1 AND member_id = $2`,
        [destination, memberId]
      );
      if (observed.rows.length === 0) throw new Error('membership not observed');

      const consumed = await client.query(
        `UPDATE team_invites SET accepted_at = NOW(), accepted_by = $1
          WHERE id = $2 AND accepted_at IS NULL RETURNING id`,
        [memberId, row.id]
      );
      if (consumed.rows.length !== 1) throw new AcceptRefusal(409, 'This invite has already been used');

      return destination;
    });

    return NextResponse.json({ ok: true, teamId: joined, joined: true });
  } catch (error) {
    if (error instanceof AcceptRefusal) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('[team/invite/accept] failed; nothing was changed');
    return NextResponse.json(
      { error: 'Could not add you to the Co-Lab — your invite is still valid, please try again' },
      { status: 500 }
    );
  }
}
