/**
 * POST /api/sovereign/session/finalize
 *
 * Called by the client when a session's closing ritual completes.
 * Triggers either Sanctuary purge or Continuity summary pipeline.
 *
 * Request body:
 *   memberId?: string   — optional claim; must equal the verified member if sent
 *   sessionId: string   — maia_sessions.id
 *   isSanctuary: boolean
 *   endedAt?: string    — ISO timestamp (optional, defaults to now)
 *
 * Ownership: the member is ONLY the server-verified session member. A body
 * memberId is a claim, never authority. A session owned by another member is
 * refused before anything is written or purged.
 */

import { NextResponse } from 'next/server';
import { finalizeSession } from '@/lib/sovereign/sessionFinalizer';
import { requireMemberId } from '@/lib/auth/session';
import { query } from '@/lib/db/postgres';
import { TurnsStore } from '@/lib/memory/stores/TurnsStore';

export async function POST(req: Request) {
  let memberId: string;
  try {
    memberId = await requireMemberId();
  } catch {
    return NextResponse.json({ ok: false, error: 'Authentication required' }, { status: 401 });
  }

  try {
    const body = await req.json();

    const claimedMemberId = body?.memberId;
    const sessionId = body?.sessionId;
    const isSanctuary = Boolean(body?.isSanctuary);
    const endedAt = body?.endedAt ?? null;

    if (!sessionId || typeof sessionId !== 'string') {
      return NextResponse.json(
        { ok: false, error: 'sessionId required' },
        { status: 400 }
      );
    }

    if (claimedMemberId != null && claimedMemberId !== memberId) {
      return NextResponse.json(
        { ok: false, error: 'Member claim does not match authenticated session' },
        { status: 403 }
      );
    }

    // The session is the caller's only if its row is theirs, or it has no owner
    // yet AND holds no other member's turns. Anything else is foreign.
    const owner = await query(
      `SELECT
         (SELECT member_id::text FROM maia_sessions WHERE id = $1) AS owner,
         EXISTS (SELECT 1 FROM conversation_turns
                  WHERE session_id = $1 AND user_id::text IS DISTINCT FROM $2) AS foreign_turns`,
      [sessionId, memberId]
    );
    const existingOwner: string | null = owner.rows[0]?.owner ?? null;
    const foreignTurns = owner.rows[0]?.foreign_turns === true;
    const ownsSession =
      existingOwner !== null
        ? existingOwner.toLowerCase() === memberId.toLowerCase()
        : !foreignTurns;

    if (!ownsSession) {
      if (isSanctuary) {
        // A member may always erase their own words, even inside a session id
        // that is not theirs. Nothing else is written or touched.
        const turnsDeleted = await TurnsStore.deleteBySessionIdForMember(sessionId, memberId);
        return NextResponse.json({ ok: true, sanctuary: true, turnsDeleted });
      }
      return NextResponse.json(
        { ok: false, error: 'Session not found' },
        { status: 404 }
      );
    }

    const result = await finalizeSession({
      memberId,
      sessionId,
      isSanctuary,
      endedAt,
    });

    return NextResponse.json(result);
  } catch (err: any) {
    console.error('[session/finalize] Error:', err);
    return NextResponse.json(
      { ok: false, error: 'Session could not be finalized' },
      { status: 500 }
    );
  }
}
