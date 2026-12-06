/** Start (or resume) a sealed upload (#2417 slice 2C, D1). Body: the public seal header only. */
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

import { answer, bodyJson, json, memberActor } from '@/lib/creativeCollections/server/http';
import { startUpload } from '@/lib/creativeCollections/server/store';

export async function POST(req: NextRequest): Promise<NextResponse> {
  const actor = await memberActor(req);
  if (actor instanceof NextResponse) return actor;
  return answer(async () => {
    const b = await bodyJson<{ collectionId?: string; header?: unknown; people?: string }>(req);
    return json(await startUpload(actor, b.collectionId ?? '', JSON.stringify(b.header ?? null), b.people ?? ''), 201);
  });
}
