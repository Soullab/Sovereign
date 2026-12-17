import { NextRequest, NextResponse } from 'next/server';
import { checkAdminAuth, adminUnauthorized } from '@/lib/admin/adminAuth';
import {
  CREATIVE_FIELD_ROLES,
  CREATIVE_FIELD_STANDING,
  CREATIVE_TOOLS,
  OBLIGATION_TEXT,
  type CreativeFieldPayload,
} from '@/lib/creative/toolRegistry';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Creative Field, stage 1 (Soullab/Sovereign#2417). Internal team only.
 * Read-only: no write path, no generation, no member data.
 *
 * Reachable from the public internet (Caddy exempts it from the LAN/Tailscale-only
 * admin rule, founder ruling 2026-12-05, #2422). So, like the other marketing
 * routes, it accepts personal member sessions only: the shared admin password
 * identifies no one and must not be guessable from outside.
 */
export async function GET(req: NextRequest) {
  const auth = await checkAdminAuth(req, CREATIVE_FIELD_ROLES);
  if (!auth.authed) return adminUnauthorized();
  if (auth.via !== 'member' || !auth.memberId) {
    return NextResponse.json(
      { error: 'Sign in with your own account. The shared admin password is not accepted here.' },
      { status: 403, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const body: CreativeFieldPayload = {
    standing: CREATIVE_FIELD_STANDING,
    tools: CREATIVE_TOOLS,
    obligationText: OBLIGATION_TEXT,
    role: auth.role,
  };
  return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
}
