export const dynamic = 'force-dynamic';

/**
 * GET /api/soul-portrait/generate/:jobId — the outcome of a background draft
 * started by POST /api/soul-portrait/generate with `background: true`.
 *
 *   200 { state: 'pending' }
 *   200 { state: 'done', status, ...body }   body is what the POST would have sent
 *   404 { state: 'unknown' }                 no such job for this member (or the
 *                                            server restarted and lost it)
 *
 * Only the member who started the job can read it.
 */
import { NextRequest, NextResponse } from 'next/server';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { readGenerateJob } from '@/lib/soulPortrait/generateJobs';

export async function GET(request: NextRequest, { params }: { params: Promise<{ jobId: string }> }) {
  const memberId = await getMemberIdFromRequest(request);
  if (!memberId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { jobId } = await params;
  const view = readGenerateJob(String(jobId || ''), memberId);
  if (view.state === 'unknown') return NextResponse.json({ state: 'unknown' }, { status: 404 });
  if (view.state === 'pending') return NextResponse.json({ state: 'pending' });
  return NextResponse.json({ state: 'done', status: view.outcome.status, ...view.outcome.body });
}
