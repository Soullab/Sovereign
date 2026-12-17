/**
 * Team Library — view an image review copy (pilot, MKA-10, F-B). GET, founder and admin support.
 *
 * Only review copies are served: re-encoded locally, metadata already removed. Documents are
 * read as text through the source route; their stored originals are not served here. Every
 * view is recorded as a read under the viewer's own name.
 */
import { NextRequest, NextResponse } from 'next/server';

import { NO_STORE, notFound, teamLibraryAccess, UUID } from '@/lib/teamLibrary/routeAuth';
import { getSource, logEvent, readOriginal } from '@/lib/teamLibrary/store';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type Ctx = { params: Promise<{ sourceId: string }> };
const IMAGE_MIME = new Set(['image/png', 'image/jpeg']);

export async function GET(req: NextRequest, { params }: Ctx) {
  const who = await teamLibraryAccess(req, 'read');
  if (who instanceof NextResponse) return who;
  const { sourceId } = await params;
  if (!UUID.test(sourceId)) return notFound();

  try {
    const source = await getSource(sourceId);
    if (!source || source.kind !== 'image_review_copy' || !source.mime || !IMAGE_MIME.has(source.mime)) return notFound();
    const bytes = await readOriginal(source.storage_key);
    await logEvent(who.memberId, 'read', sourceId, { view: 'image' });
    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        ...NO_STORE,
        'Content-Type': source.mime,
        'Content-Disposition': 'inline',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    });
  } catch (error) {
    console.error('[team-library] image view failed', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Could not open the image' }, { status: 500, headers: NO_STORE });
  }
}
