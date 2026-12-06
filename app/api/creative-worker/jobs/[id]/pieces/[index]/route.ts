/** Worker fetches a sealed piece (or "manifest") of a job it holds the lease for. Ciphertext only. */
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

import { answer, leaseOf, NO_STORE, workerActor } from '@/lib/creativeCollections/server/http';
import { readSealed } from '@/lib/creativeCollections/server/store';

type Params = { params: Promise<{ id: string; index: string }> };

export async function GET(req: NextRequest, { params }: Params): Promise<NextResponse> {
  const w = await workerActor(req);
  if (w instanceof NextResponse) return w;
  const { id, index } = await params;
  return answer(async () => {
    const part = index === 'manifest' ? 'manifest' : /^\d{1,6}$/.test(index) ? Number(index) : -1;
    const b = await readSealed(id, leaseOf(req), part);
    return new NextResponse(new Uint8Array(b), { status: 200, headers: { ...NO_STORE, 'Content-Type': 'application/octet-stream' } });
  });
}
