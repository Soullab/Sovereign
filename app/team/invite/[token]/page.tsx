import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { getMemberIdFromSessionToken } from '@/lib/auth/getMemberFromRequest';
import { maskEmail } from '@/lib/team/inviteAccess';
import { query } from '@/lib/db/postgres';
import { InviteAcceptClient } from '@/components/team/InviteAcceptClient';

interface InviteRow {
  id: string;
  email: string;
  message: string | null;
  accepted_at: string | null;
  expires_at: string;
  invited_by_name: string | null;
  invited_by_username: string;
}

/**
 * The signed-in member, by the SAME verified-session authority the API routes use. A bare
 * maia_member_id cookie is an identity claim, not a credential, and is never consulted here.
 */
async function getSessionMemberId(): Promise<string | null> {
  const cookieStore = await cookies();
  return getMemberIdFromSessionToken(cookieStore.get('maia_session')?.value);
}

// The invite token is in this page's URL: do not leak it to other sites through the Referer header.
export const metadata: Metadata = { referrer: 'no-referrer' };

export default async function InviteAcceptPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  const result = await query<InviteRow>(
    `SELECT ti.id, ti.email, ti.message, ti.accepted_at, ti.expires_at,
            m.name AS invited_by_name, m.username AS invited_by_username
     FROM team_invites ti
     JOIN members m ON m.id = ti.invited_by
     WHERE ti.token = $1`,
    [token]
  );

  const invite = result.rows[0];

  if (!invite) {
    return (
      <div className="min-h-screen bg-zinc-950 flex items-center justify-center px-4">
        <div className="max-w-md w-full text-center space-y-4">
          <h1 className="text-xl font-semibold text-white/70">Invite not found</h1>
          <p className="text-white/40 text-sm">This invite link is invalid or has already been removed.</p>
        </div>
      </div>
    );
  }

  if (invite.accepted_at) {
    return (
      <div className="min-h-screen bg-zinc-950 flex items-center justify-center px-4">
        <div className="max-w-md w-full text-center space-y-4">
          <h1 className="text-xl font-semibold text-white/70">Already accepted</h1>
          <p className="text-white/40 text-sm">This invite has already been used.</p>
        </div>
      </div>
    );
  }

  const expired = new Date(invite.expires_at) < new Date();
  if (expired) {
    return (
      <div className="min-h-screen bg-zinc-950 flex items-center justify-center px-4">
        <div className="max-w-md w-full text-center space-y-4">
          <h1 className="text-xl font-semibold text-white/70">Invite expired</h1>
          <p className="text-white/40 text-sm">This invite link has expired. Ask the sender to send a new one.</p>
        </div>
      </div>
    );
  }

  const currentMemberId = await getSessionMemberId();
  // Whether the signed-in member holds the invited address. Only the yes/no reaches the browser.
  let signedInMatchesInvite = false;
  if (currentMemberId) {
    const me = await query<{ email: string | null }>('SELECT email FROM members WHERE id = $1', [currentMemberId]);
    const mine = (me.rows[0]?.email ?? '').trim().toLowerCase();
    signedInMatchesInvite = mine !== '' && mine === invite.email.trim().toLowerCase();
  }
  const inviterName = invite.invited_by_name || invite.invited_by_username;

  return (
    <InviteAcceptClient
      token={token}
      maskedEmail={maskEmail(invite.email)}
      inviterName={inviterName}
      message={invite.message}
      currentMemberId={currentMemberId}
      signedInMatchesInvite={signedInMatchesInvite}
    />
  );
}
