/**
 * GET /api/book-studio/manuscript/raw
 *
 * Returns the raw markdown of the sealed Elemental Alchemy manuscript.
 * Used by the Book Studio canvas's "Pull manuscript" button so the
 * smart importer can fetch the source directly without copy-paste.
 *
 * Source of truth (per book studio canon):
 *   the sale edition in private book storage (lib/book/elementalAlchemyEdition.ts)
 */

import { NextRequest, NextResponse } from 'next/server';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { readSaleEditionMarkdown } from '@/lib/book/elementalAlchemyEdition';

export async function GET(request: NextRequest) {
  // BOOK-AUTH-01: the complete text is for signed-in members (founder ruling
  // 2026-12-13). Checked here as well as by the proxy.
  const memberId = await getMemberIdFromRequest(request).catch(() => null);
  if (!memberId) {
    return NextResponse.json(
      { error: 'Please sign in to read the book.' },
      { status: 401, headers: { 'Cache-Control': 'private, no-store' } }
    );
  }

  try {
    const content = await readSaleEditionMarkdown(memberId);
    if (content === null) throw new Error('missing');
    return new NextResponse(content, {
      status: 200,
      headers: {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: 'Manuscript source not found',
        details: 'The sale edition is not present in private book storage (BOOK_PRIVATE_DIR).',
      },
      { status: 404, headers: { 'Cache-Control': 'private, no-store' } },
    );
  }
}
