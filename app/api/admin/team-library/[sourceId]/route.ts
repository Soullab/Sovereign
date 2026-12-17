/**
 * Team Library — one source (WU-1, Soullab/Sovereign#2422).
 *
 * GET   → source detail with chunk count and its text in reading order; records a 'read'
 *         event. Founder and admin support (lib/teamLibrary/readers.ts).
 * PATCH → set authority state { authority_state, superseded_by_id? }, or { clear_injection: true }
 *         to let MAIA read a flagged source the founder has looked at. Founder only.
 * DELETE → withdraw (pilot, MKA-10): a contributor their own source, the founder any. The
 *         row, its passages and embeddings, its collection placement and the stored file
 *         all go; the answer carries the derivative ledger, which must read zero.
 *
 * Individual sign-in only, 404 unless TEAM_LIBRARY_ENABLED=1.
 * See ../route.ts for the access-matrix note.
 */
import { NextRequest, NextResponse } from 'next/server';

import { adminUnauthorized, checkAdminAuth } from '@/lib/admin/adminAuth';
import { checkAuthorityChange } from '@/lib/teamLibrary/authority';
import { teamLibraryEnabled } from '@/lib/teamLibrary/flag';
import { TEAM_LIBRARY_AUDIENCE } from '@/lib/teamLibrary/audience';
import { canReadTeamLibrary } from '@/lib/teamLibrary/readers';
import { teamLibraryAccess } from '@/lib/teamLibrary/routeAuth';
import {
  applyAuthorityChange, clearInjection, forReader, getSource, getSourcePassages, getSourceSummary,
  liveDerivatives, logEvent, removeOriginal, withdrawSource,
} from '@/lib/teamLibrary/store';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE = { 'Cache-Control': 'no-store' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Ctx = { params: Promise<{ sourceId: string }> };

function notFound() {
  return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE });
}

function unauthorized() {
  const res = adminUnauthorized();
  res.headers.set('Cache-Control', 'no-store');
  return res;
}

function notReader() {
  return NextResponse.json({ error: 'The Team Library is open to the founder and admin support.' }, { status: 403, headers: NO_STORE });
}

function notFounder() {
  return NextResponse.json({ error: 'Only the founder sets authority in the Team Library.' }, { status: 403, headers: NO_STORE });
}

function sharedPasswordRefused() {
  return NextResponse.json(
    { error: 'The Team Library requires an individual sign-in; the shared admin password is not accepted.' },
    { status: 403, headers: NO_STORE },
  );
}

async function authorize(req: NextRequest, need: 'read' | 'founder'): Promise<{ memberId: string; role: string } | NextResponse> {
  // Authenticate against every admin role and the readers, then decide here: a signed-in
  // admin who may not act is told 403 (known, not permitted) rather than 401.
  const auth = await checkAdminAuth(req, TEAM_LIBRARY_AUDIENCE);
  if (!auth.authed) return unauthorized();
  if (auth.via !== 'member' || !auth.memberId) return sharedPasswordRefused();
  if (!canReadTeamLibrary(auth.role)) return notReader();
  if (need === 'founder' && auth.role !== 'founder') return notFounder();
  return { memberId: auth.memberId, role: auth.role };
}

export async function GET(req: NextRequest, { params }: Ctx) {
  if (!teamLibraryEnabled()) return notFound();
  const who = await authorize(req, 'read');
  if (who instanceof NextResponse) return who;

  const { sourceId } = await params;
  if (!UUID.test(sourceId)) return notFound();

  try {
    const source = await getSource(sourceId);
    if (!source) return notFound();
    const passages = await getSourcePassages(sourceId);
    await logEvent(who.memberId, 'read', sourceId);
    return NextResponse.json(
      { source: who.role === 'founder' ? source : forReader(source), passages },
      { headers: NO_STORE },
    );
  } catch (error) {
    console.error('[team-library] detail failed', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Could not read the source' }, { status: 500, headers: NO_STORE });
  }
}

const REFUSAL_MESSAGES: Record<string, string> = {
  invalid_state: 'Unknown authority state.',
  not_permitted: 'Only a founder may set this authority state.',
  successor_required: 'Marking a source superseded requires naming the source that replaces it.',
  successor_not_allowed: 'A successor may only be named when marking a source superseded.',
  successor_is_self: 'A source cannot supersede itself.',
  successor_missing: 'The named successor does not exist.',
  successor_superseded: 'The named successor is itself superseded.',
  successor_changed: 'The named successor changed while this request was being applied; please retry.',
};

export async function PATCH(req: NextRequest, { params }: Ctx) {
  if (!teamLibraryEnabled()) return notFound();
  const who = await authorize(req, 'founder');
  if (who instanceof NextResponse) return who;

  const { sourceId } = await params;
  if (!UUID.test(sourceId)) return notFound();

  let body: { authority_state?: unknown; superseded_by_id?: unknown; clear_injection?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Expected a JSON body' }, { status: 400, headers: NO_STORE });
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Expected a JSON object' }, { status: 400, headers: NO_STORE });
  }

  if (body.clear_injection === true) {
    try {
      const cleared = await clearInjection(sourceId, who.memberId);
      if (!cleared) return NextResponse.json({ error: 'This source has no flags to clear.' }, { status: 422, headers: NO_STORE });
      return NextResponse.json({ source: await getSource(sourceId) }, { headers: NO_STORE });
    } catch (error) {
      console.error('[team-library] clear flags failed', error instanceof Error ? error.message : error);
      return NextResponse.json({ error: 'Could not clear the flags' }, { status: 500, headers: NO_STORE });
    }
  }

  const named = typeof body.superseded_by_id === 'string' && body.superseded_by_id ? body.superseded_by_id : null;
  if (named && !UUID.test(named)) {
    return NextResponse.json({ error: REFUSAL_MESSAGES.successor_missing, reason: 'successor_missing' }, { status: 422, headers: NO_STORE });
  }

  try {
    const current = await getSourceSummary(sourceId);
    if (!current) return notFound();
    const successor = named && named !== sourceId ? await getSourceSummary(named) : null;

    const decision = checkAuthorityChange({
      actorRole: who.role,
      sourceId,
      currentState: current.authority_state,
      nextState: body.authority_state,
      supersededById: named,
      successor,
    });
    if (!decision.ok) {
      const status = decision.reason === 'not_permitted' ? 403 : 422;
      return NextResponse.json({ error: REFUSAL_MESSAGES[decision.reason], reason: decision.reason }, { status, headers: NO_STORE });
    }

    const outcome = await applyAuthorityChange({
      sourceId,
      state: decision.state,
      supersededById: decision.supersededById,
      memberId: who.memberId,
    });
    if (outcome === 'not_found') return notFound();
    if (outcome === 'successor_changed') {
      return NextResponse.json({ error: REFUSAL_MESSAGES.successor_changed, reason: outcome }, { status: 409, headers: NO_STORE });
    }

    const source = await getSource(sourceId);
    return NextResponse.json({ source }, { headers: NO_STORE });
  } catch (error) {
    console.error('[team-library] authority change failed', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Could not change authority' }, { status: 500, headers: NO_STORE });
  }
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const who = await teamLibraryAccess(req, 'read');
  if (who instanceof NextResponse) return who;

  const { sourceId } = await params;
  if (!UUID.test(sourceId)) return notFound();

  try {
    const outcome = await withdrawSource({ sourceId, memberId: who.memberId, isFounder: who.isFounder });
    if (outcome.status === 'not_found') return notFound();
    if (outcome.status === 'not_owner') {
      return NextResponse.json({ error: 'Only the person who added this, or the founder, can withdraw it.' }, { status: 403, headers: NO_STORE });
    }
    if (outcome.status === 'is_successor') {
      return NextResponse.json(
        { error: 'This is recorded as the newer version of another document. Ask the founder to withdraw it.', reason: 'is_successor' },
        { status: 409, headers: NO_STORE },
      );
    }
    await removeOriginal(outcome.storageKey);
    const remaining = await liveDerivatives(sourceId, outcome.storageKey);
    const clean = Object.values(remaining).every((n) => n === 0);
    if (!clean) console.error('[team-library] withdrawal left derivatives', sourceId, remaining);
    return NextResponse.json({ status: clean ? 'withdrawn' : 'incomplete', remaining }, { status: clean ? 200 : 500, headers: NO_STORE });
  } catch (error) {
    console.error('[team-library] withdraw failed', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Could not withdraw the source' }, { status: 500, headers: NO_STORE });
  }
}
