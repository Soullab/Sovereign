/** Creative Collections (#2417 slice 2C): list collections the caller may see; founder creates. Flag-gated. */
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

import { answer, bodyJson, json, memberActor } from '@/lib/creativeCollections/server/http';
import { createCollection, listCollections } from '@/lib/creativeCollections/server/store';

export async function GET(req: NextRequest): Promise<NextResponse> {
  const actor = await memberActor(req);
  if (actor instanceof NextResponse) return actor;
  return answer(async () => json({ collections: await listCollections(actor) }));
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const actor = await memberActor(req);
  if (actor instanceof NextResponse) return actor;
  return answer(async () => {
    const { title } = await bodyJson<{ title?: string }>(req);
    return json(await createCollection(actor, title ?? ''), 201);
  });
}
