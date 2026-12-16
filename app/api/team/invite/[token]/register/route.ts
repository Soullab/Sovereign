import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * CLOSED. This route used to create an account for the invite's email address from the invite token
 * alone, which proves nothing about who holds that mailbox (and the inviter now holds the link).
 *
 * New invitees sign up the normal way instead: verify the address with an email code, create the
 * account through /api/members/register-email, then return to the invite and accept it
 * (POST /api/team/invite/[token], which requires a signed-in member whose email matches the invite).
 *
 * This handler creates nothing and reads nothing: it does not look at the token, the body, or the
 * database, so it cannot be used to probe invites.
 */
export async function POST() {
  return NextResponse.json(
    {
      error:
        'Creating an account from an invite link is no longer available. ' +
        'Sign in or create your account with the invited email address, then return to the invite to accept it.',
      reason: 'invite_register_closed',
      signup: '/signin',
    },
    { status: 410, headers: { 'Cache-Control': 'private, no-store' } },
  );
}
