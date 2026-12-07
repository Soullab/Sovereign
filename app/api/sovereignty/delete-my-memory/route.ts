export const dynamic = 'force-dynamic';
/**
 * 🗑️ DELETE MY MEMORY API
 *
 * Deletes the signed-in member's own consciousness data through the user
 * sovereignty service.
 *
 * Identity: the member is the verified SESSION member, and nothing else
 * (`requireSessionMember`). A `userId` in the body is never the acting identity:
 * if one is sent and it names anyone other than the session member, the request
 * is refused and nothing is deleted.
 *
 * Honesty: success is reported only when the service confirms the deletion
 * completed. A service that cannot load, throws, or answers without confirming
 * produces an error, never a success.
 */

import { NextRequest, NextResponse } from 'next/server';
import { requireSessionMember } from '@/lib/auth/requireSessionMember';

export const revalidate = false;

const NO_STORE = { 'Cache-Control': 'private, no-store' };

function failure(status: number, error: string, extra: Record<string, unknown> = {}) {
  return NextResponse.json(
    { success: false, error, ...extra, timestamp: new Date().toISOString() },
    { status, headers: NO_STORE },
  );
}

export async function POST(request: NextRequest) {
  const actor = await requireSessionMember(request);
  if ('error' in actor) return actor.error;
  const { memberId } = actor;

  let body: { userId?: unknown; confirmationPhrase?: unknown; deleteReason?: unknown };
  try {
    body = (await request.json()) ?? {};
  } catch {
    return failure(400, 'Request body must be JSON.');
  }

  if (body.userId !== undefined && body.userId !== null && body.userId !== memberId) {
    return failure(403, 'You can delete only your own memory.');
  }

  let service: { deleteUserMemory: (req: unknown, res: unknown) => unknown };
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    service = require('../../../../services/user-sovereignty/delete-memory-api.js').UserDataSovereignty;
  } catch (error) {
    console.error('❌ Memory deletion service could not load:', error instanceof Error ? error.message : error);
    return failure(503, 'Memory deletion is unavailable right now. Nothing was deleted.');
  }

  // The service writes its answer through an Express-style response object and
  // does not return it, so capture what it writes.
  const captured: { status: number; body: any } = { status: 200, body: undefined };
  const res = {
    json: (data: unknown) => {
      captured.body = data;
      return data;
    },
    status: (code: number) => {
      captured.status = code;
      return { json: res.json };
    },
  };

  try {
    await service.deleteUserMemory(
      { body: { userId: memberId, confirmationPhrase: body.confirmationPhrase, deleteReason: body.deleteReason } },
      res,
    );
  } catch (error) {
    console.error('❌ Memory deletion service threw:', error instanceof Error ? error.message : error);
    return failure(500, 'Memory deletion did not complete. Nothing is confirmed as deleted.');
  }

  const confirmed =
    captured.status === 200 && captured.body?.success === true && captured.body?.deletion_complete === true;
  if (confirmed) {
    return NextResponse.json(captured.body, { status: 200, headers: NO_STORE });
  }

  if (captured.status === 400) {
    return failure(400, String(captured.body?.error ?? 'Invalid request.'), {
      ...(captured.body?.required_phrase ? { required_phrase: captured.body.required_phrase } : {}),
    });
  }

  return failure(
    captured.status >= 400 ? captured.status : 500,
    'Memory deletion did not complete. Nothing is confirmed as deleted.',
  );
}
