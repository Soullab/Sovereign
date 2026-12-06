/**
 * Pull-only worker: claim one custody job under a lease (#2417 slice 2C). The Mac Studio worker
 * calls in; production never calls out. Scoped token only. Not exempted from the LAN-only rule.
 */
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

import { answer, json, workerActor } from '@/lib/creativeCollections/server/http';
import { claimJob } from '@/lib/creativeCollections/server/store';

export async function POST(req: NextRequest): Promise<NextResponse> {
  const w = await workerActor(req);
  if (w instanceof NextResponse) return w;
  return answer(async () => json({ job: await claimJob(w.tokenId) }));
}
