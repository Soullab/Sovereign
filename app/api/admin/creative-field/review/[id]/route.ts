/** A protected review copy (D2): authenticated, uncached, refused once closed, expired or revoked. */
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

import { answer, json, memberActor, NO_STORE } from '@/lib/creativeCollections/server/http';
import { openReview, revokeReview } from '@/lib/creativeCollections/server/store';

type Params = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Params): Promise<NextResponse> {
  const actor = await memberActor(req);
  if (actor instanceof NextResponse) return actor;
  const { id } = await params;
  return answer(async () => {
    const r = await openReview(actor, id);
    return new NextResponse(Buffer.from(r.bytes), { status: 200, headers: { ...NO_STORE, 'Content-Type': r.type, 'Content-Disposition': 'inline' } });
  });
}

export async function DELETE(req: NextRequest, { params }: Params): Promise<NextResponse> {
  const actor = await memberActor(req);
  if (actor instanceof NextResponse) return actor;
  const { id } = await params;
  return answer(async () => {
    await revokeReview(actor, id);
    return json({ ok: true });
  });
}
