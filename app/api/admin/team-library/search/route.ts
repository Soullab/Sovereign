/**
 * Team Library: search the design record (WU-2, Soullab/Sovereign#2422).
 *
 * POST { "q": "<key term>" } → cited passages grouped by standing, from the current manifest.
 * POST, not GET, so the search term never lands in a URL, and so never in proxy or access logs.
 *
 * Access is the same as the WU-1 routes, copied rather than shared so WU-1's files stay
 * unchanged. Only an individually signed-in founder may use it; the shared admin password
 * is refused. The route answers 404 unless TEAM_LIBRARY_ENABLED=1. Team access is WU-3.
 *
 * The audit event records that a search happened, the version and how many documents
 * matched, never the query text: when the team gets access, what people look for is
 * not something this system keeps.
 */
import { NextRequest, NextResponse } from 'next/server';

import { ALL_ADMIN_ROLES, adminUnauthorized, checkAdminAuth } from '@/lib/admin/adminAuth';
import { teamLibraryEnabled } from '@/lib/teamLibrary/flag';
import { searchDesignRecord } from '@/lib/teamLibrary/search';
import { logEvent } from '@/lib/teamLibrary/store';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE = { 'Cache-Control': 'no-store' };

async function authorize(req: NextRequest): Promise<{ memberId: string } | NextResponse> {
  const auth = await checkAdminAuth(req, ALL_ADMIN_ROLES);
  if (!auth.authed) {
    const res = adminUnauthorized();
    res.headers.set('Cache-Control', 'no-store');
    return res;
  }
  if (auth.via !== 'member' || !auth.memberId) {
    return NextResponse.json(
      { error: 'The Team Library requires an individual sign-in; the shared admin password is not accepted.' },
      { status: 403, headers: NO_STORE },
    );
  }
  if (auth.role !== 'founder') return NextResponse.json({ error: 'The Team Library is founder-only.' }, { status: 403, headers: NO_STORE });
  return { memberId: auth.memberId };
}

export async function POST(req: NextRequest) {
  if (!teamLibraryEnabled()) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE });
  const who = await authorize(req);
  if (who instanceof NextResponse) return who;

  try {
    let body: unknown = null;
    try {
      body = await req.json();
    } catch {
      body = null;
    }
    const term = body && typeof body === 'object' ? (body as { q?: unknown }).q : undefined;
    const outcome = await searchDesignRecord(term);
    if (!outcome.ok) {
      const status = outcome.error === 'invalid_query' ? 400 : 409;
      const error = outcome.error === 'invalid_query'
        ? 'Give a search term of 2 to 200 characters.'
        : 'The design record has not been imported yet.';
      return NextResponse.json({ error }, { status, headers: NO_STORE });
    }
    await logEvent(who.memberId, 'read', null, { kind: 'design_record_search', sha: outcome.sha, documents: outcome.documents });
    return NextResponse.json(outcome, { headers: NO_STORE });
  } catch (error) {
    console.error('[team-library] design-record search failed', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Could not search the design record' }, { status: 500, headers: NO_STORE });
  }
}
