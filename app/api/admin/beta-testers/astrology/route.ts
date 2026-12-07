/**
 * GET /api/admin/beta-testers/astrology
 *
 * Astrology Studio tester standings (ASTRO-PRO-04, #1893): each member's latest
 * grant or revoke. Readable by the same admins who can read the beta roster.
 * `canManage` tells the page whether the verified caller is the founder; the
 * write endpoints re-check that themselves. A grant admits no one until
 * ASTRO_PRO_ACCESS_PHASE = 'tester-grant' (a deploy setting, not read here).
 */
import { NextRequest, NextResponse } from 'next/server';
import { listProTesterStandings } from '@/lib/astrology/proTesterGrants';
import { requireProAdmin } from '@/lib/astrology/proTesterAdminAuth';
import { proPreviewEnabled } from '@/lib/astrology/proAccess';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const gate = await requireProAdmin(req);
  if (!gate.ok) return gate.response;
  try {
    const standings = await listProTesterStandings();
    const canManage = gate.founderMemberId !== null;
    // Whether a grant takes effect now: the same deploy settings proAccess reads.
    const testerAccessOn =
      proPreviewEnabled(process.env) && process.env.ASTRO_PRO_ACCESS_PHASE === 'tester-grant';
    return NextResponse.json({
      canManage,
      testerAccessOn,
      // Member ids go only to the founder, who needs them to close access.
      standings: standings.map((s) => ({
        ...(canManage ? { memberId: s.memberId } : {}),
        username: s.username,
        action: s.action,
        occurredAt: s.occurredAt,
      })),
    });
  } catch (err) {
    console.error('[admin/beta-testers/astrology] DB error:', err);
    return NextResponse.json({ error: 'Database error' }, { status: 500 });
  }
}
