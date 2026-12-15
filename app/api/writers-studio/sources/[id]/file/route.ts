import { NextRequest, NextResponse } from 'next/server';
import { promises as fs } from 'node:fs';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { query } from '@/lib/db/postgres';
import { extFromName, originalPath } from '@/lib/workbench/storage';
import { openStudioSource } from '@/lib/writersStudio/sources/intake';
import type { StudioSourceEnvelope } from '@/lib/writersStudio/sources/studioSourceEnvelope';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Ctx) {
  const memberId = await getMemberIdFromRequest(request);
  if (!memberId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { id } = await params;
  const rows = await query<{
    id: string; arranger_id: string; original_name: string; mime_type: string;
    storage_path: string; source_envelope: StudioSourceEnvelope | null;
  }>(
    `SELECT id, arranger_id, original_name, mime_type, storage_path, source_envelope FROM workbench_uploads
      WHERE id = $1 AND arranger_id = $2 AND sanctuary = FALSE`,
    [id, memberId],
  );
  const row = rows.rows[0];
  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  try {
    // An encrypted Source opens in memory for its owner only; a legacy row reads the workbench file as before.
    const buf = row.source_envelope
      ? await openStudioSource({ ...row, source_envelope: row.source_envelope })
      : await fs.readFile(originalPath(memberId, id, extFromName(row.original_name)));
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        'Content-Type': row.mime_type || 'application/octet-stream',
        // Images and plain text open in place; documents download. Nothing served here may run script or load anything.
        'Content-Disposition': `${/^(image\/|text\/plain)/.test(row.mime_type) ? 'inline' : 'attachment'}; filename="${encodeURIComponent(row.original_name)}"`,
        'Content-Security-Policy': "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'",
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Source file is missing' }, { status: 500 });
  }
}
