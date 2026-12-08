export const dynamic = 'force-dynamic';
/**
 * DELETE MY MEMORY API
 *
 * REST endpoint for a member to delete their own consciousness data.
 *
 * Authority: the member id comes ONLY from the authenticated session
 * (requireMemberId). A `userId` in the request body is never used as authority;
 * if one is present and differs from the session member the request is refused
 * (403) before the deletion service is touched.
 *
 * Honesty: `success: true` is returned only when the deletion service actually
 * reports that it completed the deletes. If the service is unavailable, throws,
 * or reports failure, the route returns a non-2xx and says nothing was removed.
 */

import { NextRequest, NextResponse } from 'next/server';
import { requireMemberId } from '@/lib/auth/session';

export const revalidate = false;

const CONFIRMATION_PHRASE = 'DELETE ALL MY CONSCIOUSNESS DATA';
// Every answer is about one member's own data: never cache it anywhere.
const NO_STORE = { 'Cache-Control': 'private, no-store' };
// Honest by construction: on failure we cannot always know whether some rows were
// removed (e.g. a failure after commit), so we say only that deletion was not confirmed.
const NOT_DELETED_MESSAGE =
  'We could not confirm that your memory was deleted. Please try again, or contact us so we can check for you.';

function notDeleted(status: number) {
  return NextResponse.json(
    {
      success: false,
      error: NOT_DELETED_MESSAGE,
      timestamp: new Date().toISOString(),
    },
    { status, headers: NO_STORE }
  );
}

export async function POST(request: NextRequest) {
  // 1. Identity comes from the session, never from the body.
  let memberId: string;
  try {
    memberId = await requireMemberId();
  } catch (error) {
    if (error instanceof Error && error.message === 'AUTH_REQUIRED') {
      return NextResponse.json(
        { success: false, error: 'Authentication required.', code: 'AUTH_REQUIRED' },
        { status: 401, headers: NO_STORE }
      );
    }
    return NextResponse.json(
      { success: false, error: 'Your session could not be verified. Nothing was removed.' },
      { status: 503, headers: NO_STORE }
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new Error('body must be an object');
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { success: false, error: 'Request body must be valid JSON. Nothing was removed.' },
      { status: 400, headers: NO_STORE }
    );
  }

  // 2. A body userId is not authority. If present and different, refuse.
  if (body.userId !== undefined && body.userId !== null && body.userId !== memberId) {
    return NextResponse.json(
      {
        success: false,
        error: 'You can only delete your own memory. Nothing was removed.',
      },
      { status: 403, headers: NO_STORE }
    );
  }

  // 3. Confirmation phrase.
  const { confirmationPhrase, deleteReason } = body;
  if (confirmationPhrase !== CONFIRMATION_PHRASE) {
    return NextResponse.json(
      {
        success: false,
        error: `Invalid confirmation phrase. Must type exactly: "${CONFIRMATION_PHRASE}"`,
        required_phrase: CONFIRMATION_PHRASE,
        timestamp: new Date().toISOString(),
      },
      { status: 400, headers: NO_STORE }
    );
  }

  // 4. Call the deletion service with the session member only, capturing the
  // real outcome (the service replies via res.json and does not return it).
  try {
    const { UserDataSovereignty } = require('../../../../services/user-sovereignty/delete-memory-api.js');

    let capturedStatus = 200;
    let capturedBody: any;
    let replied = false;

    const res = {
      status(code: number) {
        capturedStatus = code;
        return res;
      },
      json(data: any) {
        replied = true;
        capturedBody = data;
        return res;
      },
    };

    await UserDataSovereignty.deleteUserMemory(
      {
        body: {
          userId: memberId,
          confirmationPhrase,
          deleteReason: typeof deleteReason === 'string' ? deleteReason : undefined,
        },
      },
      res
    );

    const completed =
      replied &&
      capturedStatus >= 200 &&
      capturedStatus < 300 &&
      capturedBody?.success === true &&
      capturedBody?.deletion_complete === true &&
      typeof capturedBody?.records_deleted === 'object' &&
      capturedBody.records_deleted !== null &&
      !Array.isArray(capturedBody.records_deleted) &&
      Object.keys(capturedBody.records_deleted).length > 0;

    if (!completed) {
      console.error('Delete memory: service did not report completion (status ' + capturedStatus + ')');
      return notDeleted(capturedStatus >= 400 ? capturedStatus : 500);
    }

    return NextResponse.json({
      success: true,
      // Say exactly what this service removed; it covers a fixed set of stores,
      // not necessarily every place a member's data lives.
      message: 'The memory records listed here have been deleted.',
      records_deleted: capturedBody.records_deleted,
      timestamp: new Date().toISOString(),
    }, { headers: NO_STORE });
  } catch (error) {
    console.error('Delete memory: service unavailable or threw:', error instanceof Error ? error.message : 'unknown');
    return notDeleted(503);
  }
}
