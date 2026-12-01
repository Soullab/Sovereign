export const dynamic = 'force-dynamic';

/**
 * USAGE RECONCILE CRON (USAGE-ACCOUNTING-01, Soullab/Sovereign#2422)
 *
 * 1. Raises the usage_daily cache to the saved-turn truth for the last few UTC
 *    days (recovers turns whose at-save count failed). Never lowers a count.
 * 2. Writes the anonymous day-close aggregate for closed days not yet written.
 *
 * Returns aggregate numbers only. Protected by CRON_SECRET (Bearer), with no
 * development bypass. Scheduling it is a deploy-time act and is not done here.
 */

import { NextRequest, NextResponse } from 'next/server';
import { reconcileUsageCache, snapshotClosedDays } from '@/lib/limits/usageAccounting';

function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return request.headers.get('authorization') === `Bearer ${secret}`;
}

export async function GET(request: NextRequest) {
  if (!authorized(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  try {
    const reconcile = await reconcileUsageCache(2);
    const daysWritten = await snapshotClosedDays(2);
    if (reconcile.turnsRecovered > 0) {
      console.warn('[usage-reconcile] at-save count missed turns; cache raised', reconcile);
    }
    return NextResponse.json({ ok: true, reconcile, aggregateDaysWritten: daysWritten });
  } catch (error) {
    console.error('[usage-reconcile] failed', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
