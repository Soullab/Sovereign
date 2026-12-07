import { NextResponse } from 'next/server';

/**
 * The single answer for an account route that has been retired. It touches no
 * database, sets no cookie and creates no session; it only says where to go.
 * New accounts are made through the emailed-code sign-up.
 */
export function retiredRouteResponse(): NextResponse {
  return NextResponse.json(
    {
      error: 'This sign-up route is no longer available.',
      code: 'ROUTE_RETIRED',
      signIn: '/signin',
    },
    { status: 410, headers: { 'Cache-Control': 'no-store' } },
  );
}
