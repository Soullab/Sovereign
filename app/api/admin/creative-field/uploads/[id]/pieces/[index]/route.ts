/** PUT one sealed piece (or index "manifest" for the sealed manifest). Idempotent; ciphertext only. */
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

import { expectedPieceSize, GCM_TAG_BYTES, MAX_MANIFEST_BYTES } from '@/lib/creativeCollections/server/config';
import { answer, bodyBytes, json, memberActor } from '@/lib/creativeCollections/server/http';
import { putManifest, putPiece } from '@/lib/creativeCollections/server/store';

type Params = { params: Promise<{ id: string; index: string }> };

export async function PUT(req: NextRequest, { params }: Params): Promise<NextResponse> {
  const actor = await memberActor(req);
  if (actor instanceof NextResponse) return actor;
  const { id, index } = await params;
  return answer(async () => {
    if (index === 'manifest') return json(await putManifest(actor, id, await bodyBytes(req, MAX_MANIFEST_BYTES)));
    const i = /^\d{1,6}$/.test(index) ? Number(index) : -1;
    return json(await putPiece(actor, id, i, await bodyBytes(req, expectedPieceSize() + GCM_TAG_BYTES)));
  });
}
