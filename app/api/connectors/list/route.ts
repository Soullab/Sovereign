/**
 * LIST ALL CONNECTORS
 *
 * Returns all service_connectors rows for a member,
 * merged with static definitions from the registry.
 */

export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { getConnectors } from '@/lib/connectors/connectorDb';
import { CONNECTOR_DEFINITIONS } from '@/lib/connectors/registry';

export async function GET(request: NextRequest) {
  if (process.env.CAPACITOR_BUILD) {
    return NextResponse.json({ connectors: [], definitions: [] });
  }

  // The account is the verified session's; any userId the caller sends is ignored.
  const userId = await getMemberIdFromRequest(request);
  if (!userId) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });

  try {
    const connectors = await getConnectors(userId);
    return NextResponse.json({
      connectors,
      definitions: CONNECTOR_DEFINITIONS,
    });
  } catch (err: any) {
    console.error('[Connectors] list error:', err.message);
    return NextResponse.json({ error: 'Failed to load connectors' }, { status: 500 });
  }
}
