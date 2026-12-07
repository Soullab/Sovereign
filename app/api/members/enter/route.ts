/**
 * POST /api/members/enter — retired.
 *
 * Accounts are created through the emailed-code sign-up
 * (email-code → verify → register-email), and returning members sign in
 * through /api/auth/signin or an emailed code. This route answers 410 and
 * does nothing else.
 */

export const dynamic = 'force-dynamic';

import { retiredRouteResponse } from '@/lib/auth/retiredRoute';

export async function POST() {
  return retiredRouteResponse();
}
