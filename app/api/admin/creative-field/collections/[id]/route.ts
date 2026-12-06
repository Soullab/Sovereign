/** One collection (#2417 slice 2C). Assigning, revoking and closing are founder-only acts. */
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

import { answer, bodyJson, json, memberActor } from '@/lib/creativeCollections/server/http';
import { assignMember, closeCollection, collectionDetail, CreativeError, revokeMember } from '@/lib/creativeCollections/server/store';

type Params = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Params): Promise<NextResponse> {
  const actor = await memberActor(req);
  if (actor instanceof NextResponse) return actor;
  const { id } = await params;
  return answer(async () => json(await collectionDetail(actor, id)));
}

export async function POST(req: NextRequest, { params }: Params): Promise<NextResponse> {
  const actor = await memberActor(req);
  if (actor instanceof NextResponse) return actor;
  const { id } = await params;
  return answer(async () => {
    const b = await bodyJson<{ action?: string; memberId?: string }>(req);
    if (b.action === 'close') await closeCollection(actor, id);
    else if (b.action === 'assign') await assignMember(actor, id, b.memberId ?? '');
    else if (b.action === 'revoke') await revokeMember(actor, id, b.memberId ?? '');
    else throw new CreativeError(400, 'action', 'Unknown action');
    return json({ ok: true });
  });
}
