/** Upload status (which pieces are missing, for resuming) and finishing. Uploader only. */
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

import { answer, json, memberActor } from '@/lib/creativeCollections/server/http';
import { finishUpload, uploadStatus } from '@/lib/creativeCollections/server/store';

type Params = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Params): Promise<NextResponse> {
  const actor = await memberActor(req);
  if (actor instanceof NextResponse) return actor;
  const { id } = await params;
  return answer(async () => json(await uploadStatus(actor, id)));
}

export async function POST(req: NextRequest, { params }: Params): Promise<NextResponse> {
  const actor = await memberActor(req);
  if (actor instanceof NextResponse) return actor;
  const { id } = await params;
  return answer(async () => json(await finishUpload(actor, id)));
}
