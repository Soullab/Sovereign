/**
 * Helper Fund Contribution API
 *
 * POST /api/pricing/helper-fund/contribute
 *
 * POST: contributions wait for payment (see below).
 * GET: the signed-in member's own contribution status.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getMemberContribution } from '@/lib/pricing';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { unauthenticatedResponse } from '@/lib/auth/authFailure';

/**
 * Contributions wait for payment (#1819).
 *
 * A contribution is recorded only once it has been paid. No payment step is
 * wired to this route yet, so it records nothing and says contributions open
 * once payments are ready. When payment is wired, the record must be created
 * from the payment provider's confirmation, never from this request alone.
 */
export async function POST(request: NextRequest) {
  const memberId = await getMemberIdFromRequest(request);
  if (!memberId) {
    return unauthenticatedResponse();
  }

  return NextResponse.json(
    {
      available: false,
      error: 'Helper Fund contributions open once payments are ready.',
    },
    { status: 503 }
  );
}

export async function GET(request: NextRequest) {
  try {
    const memberId = await getMemberIdFromRequest(request);
    if (!memberId) {
      return unauthenticatedResponse();
    }

    const contribution = await getMemberContribution(memberId);

    if (!contribution) {
      return NextResponse.json({ contribution: null });
    }

    return NextResponse.json({
      contribution: {
        id: contribution.id,
        amountCents: contribution.amountCents,
        isRecurring: contribution.isRecurring,
        status: contribution.status,
        pausedUntil: contribution.pausedUntil,
        createdAt: contribution.createdAt,
      },
    });
  } catch (error) {
    console.error('[helper-fund/contribute GET] Error:', error);
    return NextResponse.json(
      { error: 'Failed to fetch contribution status' },
      { status: 500 }
    );
  }
}
