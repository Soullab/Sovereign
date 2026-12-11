/**
 * Team Library — listing and founder import (WU-1, WU-2 reading; Soullab/Sovereign#2422).
 *
 * GET  → list sources (no content). Founder and admin support (lib/teamLibrary/readers.ts).
 * POST → multipart import of one file (field "file"), up to 50 MB. Founder only.
 *
 * Access: an individually signed-in person only. The shared admin password is refused
 * even though it carries the founder role, because every Team Library act must be
 * attributable to a person. The route answers 404 unless TEAM_LIBRARY_ENABLED=1.
 *
 * Access-matrix note (founder ruling 2026-12-05, "follow sibling precedent"): this path
 * is not mapped in config/accessMatrix.ts, as with /api/admin/marketing-roadmap. The
 * route-level founder check below and Caddy's LAN-only rule for /api/admin are the
 * controls; the matrix gap is recorded for its owner.
 */
import { NextRequest, NextResponse } from 'next/server';

import { adminUnauthorized, checkAdminAuth } from '@/lib/admin/adminAuth';
import { teamLibraryEnabled } from '@/lib/teamLibrary/flag';
import { ingestDocument, MAX_IMPORT_BYTES } from '@/lib/teamLibrary/ingest';
import { TEAM_LIBRARY_AUDIENCE } from '@/lib/teamLibrary/audience';
import { canReadTeamLibrary, TEAM_LIBRARY_READERS } from '@/lib/teamLibrary/readers';
import { forReader, listSources } from '@/lib/teamLibrary/store';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE = { 'Cache-Control': 'no-store' };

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
  return NextResponse.json({ error: 'Only the founder imports into the Team Library.' }, { status: 403, headers: NO_STORE });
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

export async function GET(req: NextRequest) {
  if (!teamLibraryEnabled()) return notFound();
  const who = await authorize(req, 'read');
  if (who instanceof NextResponse) return who;

  try {
    const rows = await listSources();
    const isFounder = who.role === 'founder';
    const sources = isFounder ? rows : rows.map(forReader);
    return NextResponse.json({ sources, canImport: isFounder, readers: TEAM_LIBRARY_READERS }, { headers: NO_STORE });
  } catch (error) {
    console.error('[team-library] list failed', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Could not list the Team Library' }, { status: 500, headers: NO_STORE });
  }
}

export async function POST(req: NextRequest) {
  if (!teamLibraryEnabled()) return notFound();
  const who = await authorize(req, 'founder');
  if (who instanceof NextResponse) return who;

  const declared = Number(req.headers.get('content-length') || 0);
  if (declared > MAX_IMPORT_BYTES + 1024 * 1024) {
    return NextResponse.json({ error: 'File is larger than 50 MB' }, { status: 413, headers: NO_STORE });
  }

  let file: File | null = null;
  try {
    const form = await req.formData();
    const value = form.get('file');
    file = value instanceof File ? value : null;
  } catch {
    return NextResponse.json({ error: 'Expected multipart form data with a "file" field' }, { status: 400, headers: NO_STORE });
  }
  if (!file) {
    return NextResponse.json({ error: 'Expected multipart form data with a "file" field' }, { status: 400, headers: NO_STORE });
  }
  if (file.size > MAX_IMPORT_BYTES) {
    return NextResponse.json({ error: 'File is larger than 50 MB' }, { status: 413, headers: NO_STORE });
  }

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await ingestDocument({ buffer, filename: file.name, mime: file.type || null, memberId: who.memberId });

    if (result.status === 'rejected') {
      const status = result.reason === 'too_large' ? 413 : 400;
      return NextResponse.json({ error: result.reason === 'too_large' ? 'File is larger than 50 MB' : 'File is empty' }, { status, headers: NO_STORE });
    }
    if (result.status === 'duplicate') {
      return NextResponse.json(
        { status: 'duplicate', sourceId: result.sourceId, existingTitle: result.existingTitle, message: 'This exact file is already in the Team Library.' },
        { status: 409, headers: NO_STORE },
      );
    }
    return NextResponse.json(result, { status: 201, headers: NO_STORE });
  } catch (error) {
    console.error('[team-library] import failed', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Import failed' }, { status: 500, headers: NO_STORE });
  }
}
