/**
 * GET /api/sovereign/session/summaries?limit=5
 *
 * Returns the signed-in member's recent session summaries.
 * Used by CORE/DEEP context priming. FAST path should NOT call this.
 *
 * Returns only continuity sessions with non-null summaries.
 * Sanctuary sessions are excluded (they have summary = NULL by design).
 *
 * AUTHORIZATION (R20 #1793): the member comes from the verified server session.
 * A `memberId` query parameter, if a legacy caller still sends one, must equal
 * the signed-in member; it never selects whose summaries are returned.
 */

import { NextResponse, type NextRequest } from 'next/server';
import { SessionSummaryStore } from '@/lib/memory/stores/SessionSummaryStore';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';

export async function GET(req: NextRequest) {
  const actorId = await getMemberIdFromRequest(req);
  if (!actorId) {
    return NextResponse.json({ ok: false, error: 'Authentication required' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const claimed = searchParams.get('memberId');
  const limit = Number(searchParams.get('limit') ?? '5');

  if (claimed && claimed !== actorId) {
    return NextResponse.json({ ok: false, error: 'You may only read your own summaries' }, { status: 403 });
  }

  try {
    const summaries = await SessionSummaryStore.getRecentSummaries(
      actorId,
      Math.min(Math.max(Number.isFinite(limit) ? limit : 5, 1), 10)
    );

    return NextResponse.json({ ok: true, summaries });
  } catch (err: any) {
    console.error('[session/summaries] Error:', err?.code ?? err?.name ?? 'unknown');
    return NextResponse.json(
      { ok: false, error: 'Could not load summaries' },
      { status: 500 }
    );
  }
}
