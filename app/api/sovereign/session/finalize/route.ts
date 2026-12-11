/**
 * POST /api/sovereign/session/finalize
 *
 * Called by the client when a session's closing ritual completes.
 * Triggers either Sanctuary purge or Continuity summary pipeline.
 *
 * Request body:
 *   sessionId: string   — maia_sessions.id
 *   isSanctuary: boolean
 *   endedAt?: string    — ISO timestamp (optional, defaults to now)
 *   memberId?: string   — optional claim; must equal the verified member if sent
 *
 * Ownership: the member is ONLY the server-verified session member. A body
 * memberId is a claim, never authority. Whether the session is the member's is
 * decided by the one ownership predicate (lib/recovery/sessionOwnership.ts).
 * A session that is not theirs is never finalized; in Sanctuary the member may
 * still erase their own words in it, restore-durably (R20, #1793).
 */

import { NextRequest, NextResponse } from 'next/server';
import { finalizeSession } from '@/lib/sovereign/sessionFinalizer';
import { requireMemberId } from '@/lib/auth/session';
import { query } from '@/lib/db/postgres';
import { TurnsStore } from '@/lib/memory/stores/TurnsStore';
import { SanctuaryPurgeRefused } from '@/lib/recovery/sanctuaryPurge';
import { FOREIGN_TURNS_IN_SESSION_SQL, SESSION_OWNED_BY_MEMBER_SQL } from '@/lib/recovery/sessionOwnership';

export async function POST(req: NextRequest) {
  let memberId: string;
  try {
    memberId = await requireMemberId();
  } catch {
    return NextResponse.json({ ok: false, error: 'Authentication required' }, { status: 401 });
  }

  try {
    const body = await req.json().catch(() => ({} as Record<string, unknown>));

    const claimedMemberId = body?.memberId;
    const sessionId = body?.sessionId;
    const isSanctuary = Boolean(body?.isSanctuary);
    const endedAt = body?.endedAt ?? null;

    if (!sessionId || typeof sessionId !== 'string' || sessionId.length > 100) {
      return NextResponse.json(
        { ok: false, error: 'sessionId required' },
        { status: 400 }
      );
    }
    // Checked before anything is purged: an unusable date must not fail the
    // close after a Sanctuary purge has already committed.
    if (endedAt !== null && (typeof endedAt !== 'string' || Number.isNaN(Date.parse(endedAt)))) {
      return NextResponse.json({ ok: false, error: 'endedAt invalid' }, { status: 400 });
    }

    if (claimedMemberId != null && claimedMemberId !== memberId) {
      return NextResponse.json(
        { ok: false, error: 'Member claim does not match authenticated session' },
        { status: 403 }
      );
    }

    const owned = await query(
      `SELECT ${SESSION_OWNED_BY_MEMBER_SQL} AS owned, ${FOREIGN_TURNS_IN_SESSION_SQL} AS foreign_turns`,
      [sessionId, memberId]
    );
    const ownsSession = owned.rows[0]?.owned === true;
    // A continuity close summarizes every turn in the session, so it is refused
    // when the session holds another member's turns, even for the owner.
    const mayContinue = ownsSession && owned.rows[0]?.foreign_turns !== true;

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

    if (!isSanctuary && !mayContinue) {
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
    if (err instanceof SanctuaryPurgeRefused && err.code === 'NOT_OWNER') {
      // Non-disclosing: absent and not-yours are indistinguishable.
      return NextResponse.json({ ok: false, error: 'Session not found' }, { status: 404 });
    }
    // Details stay in the server log; the client gets a generic message (#1793 F3).
    console.error('[session/finalize] Error:', (err as { code?: string })?.code ?? (err as Error)?.name ?? 'unknown');
    return NextResponse.json(
      { ok: false, error: 'Session could not be finalized' },
      { status: 500 }
    );
  }
}
