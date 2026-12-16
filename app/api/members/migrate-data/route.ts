export const dynamic = 'force-dynamic'

/**
 * /api/members/migrate-data — retired.
 *
 * Moving data between accounts is not offered by any route. Both methods
 * answer 410 and touch no database.
 */

import { retiredRouteResponse } from '@/lib/auth/retiredRoute';

export async function POST() {
  return retiredRouteResponse();
}

export async function GET() {
  return retiredRouteResponse();
}
