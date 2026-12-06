/** The vault's public key, for sealing in the browser (D1). Public by nature; served to members only. */
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

import { answer, json, memberActor } from '@/lib/creativeCollections/server/http';
import { vaultKeyForBrowser } from '@/lib/creativeCollections/server/store';

export async function GET(req: NextRequest): Promise<NextResponse> {
  const actor = await memberActor(req);
  if (actor instanceof NextResponse) return actor;
  return answer(async () => json(await vaultKeyForBrowser()));
}
