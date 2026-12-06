/** Worker sends a rendered review copy after custody; production seals it with its own key (D2). */
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

import { MAX_REVIEW_BYTES } from '@/lib/creativeCollections/server/config';
import { answer, bodyBytes, json, leaseOf, workerActor } from '@/lib/creativeCollections/server/http';
import { storeReviewCopy } from '@/lib/creativeCollections/server/store';

type Params = { params: Promise<{ id: string }> };

export async function PUT(req: NextRequest, { params }: Params): Promise<NextResponse> {
  const w = await workerActor(req);
  if (w instanceof NextResponse) return w;
  const { id } = await params;
  return answer(async () => {
    const kind = req.nextUrl.searchParams.get('kind') ?? '';
    await storeReviewCopy(id, leaseOf(req), w.tokenId, kind, await bodyBytes(req, MAX_REVIEW_BYTES));
    return json({ ok: true }, 201);
  });
}
