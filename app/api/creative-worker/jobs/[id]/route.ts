/** Worker reports on a claimed job: a step, custody (with fingerprints), a failure, or a release. */
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

import { answer, bodyJson, json, leaseOf, workerActor } from '@/lib/creativeCollections/server/http';
import { confirmCustody, CreativeError, recordStep, releaseJob, reportFailure, type CustodyProof } from '@/lib/creativeCollections/server/store';

type Params = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, { params }: Params): Promise<NextResponse> {
  const w = await workerActor(req);
  if (w instanceof NextResponse) return w;
  const { id } = await params;
  return answer(async () => {
    const b = await bodyJson<{ action?: string; step?: string; bytes?: number; proof?: CustodyProof; where?: string; reason?: string }>(req);
    const lease = leaseOf(req);
    if (b.action === 'step') await recordStep(id, lease, w.tokenId, b.step ?? '', b.bytes);
    else if (b.action === 'custody') return json(await confirmCustody(id, lease, w.tokenId, b.proof as CustodyProof));
    else if (b.action === 'fail') await reportFailure(id, lease, w.tokenId, b.where ?? '');
    else if (b.action === 'release') await releaseJob(id, lease, w.tokenId, b.reason ?? '');
    else throw new CreativeError(400, 'action', 'Unknown action');
    return json({ ok: true });
  });
}
