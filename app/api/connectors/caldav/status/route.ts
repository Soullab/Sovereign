/**
 * CALDAV STATUS
 *
 * Check if a member has configured their CalDAV connection.
 */

export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { getConnector } from '@/lib/connectors/connectorDb';

export async function GET(request: NextRequest) {
  if (process.env.CAPACITOR_BUILD) {
    return NextResponse.json({ connected: false });
  }

  // The account is the verified session's; any userId the caller sends is ignored.
  const userId = await getMemberIdFromRequest(request);
  if (!userId) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });

  try {
    const connector = await getConnector(userId, 'caldav');

    if (!connector || connector.status !== 'connected') {
      return NextResponse.json({ connected: false, config: null });
    }

    return NextResponse.json({
      connected: true,
      config: {
        provider: (connector.config as any).provider,
        serverUrl: (connector.config as any).serverUrl,
        username: (connector.config as any).username,
        defaultCalendarUrl: (connector.config as any).defaultCalendarUrl,
      },
      metadata: connector.metadata,
      lastUsedAt: connector.lastUsedAt,
    });
  } catch (err: any) {
    console.error('[CalDAV] status error:', err.message);
    return NextResponse.json({ error: 'Failed to check status' }, { status: 500 });
  }
}
