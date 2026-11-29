/**
 * UNAUTH-ROUTE-HOLD (founder ruling 2026-11-29).
 *
 * A small set of routes is held pending security-owner review (#1983).
 * The hold is unconditional: no flag, env var or role lifts it. Lifting it
 * is a reviewed code change with independent Class A review.
 */
import { NextResponse } from 'next/server';

export const UNAUTH_ROUTE_HOLD = true as const;

export function unauthenticatedRouteHoldResponse(): NextResponse {
  return NextResponse.json(
    { success: false, error: 'route_on_hold', message: 'This feature is temporarily unavailable.' },
    { status: 403, headers: { 'Cache-Control': 'private, no-store' } },
  );
}
