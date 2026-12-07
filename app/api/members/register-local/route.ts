export const dynamic = 'force-dynamic'

/**
 * POST /api/members/register-local — retired.
 *
 * Accounts are created through the emailed-code sign-up
 * (email-code → verify → register-email). This route answers 410 and does
 * nothing else: no account, no session, no verification email, no data move.
 */

import { retiredRouteResponse } from '@/lib/auth/retiredRoute';

export async function POST() {
  return retiredRouteResponse();
}
