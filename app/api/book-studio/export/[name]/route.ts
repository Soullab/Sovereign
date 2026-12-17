/**
 * GET /api/book-studio/export/:name — founder-only download of a protected book export.
 *
 * BOOK-AUTH-01 (founder ruling 2026-12-13): full-book PDF and EPUB exports live in
 * private storage (lib/book/elementalAlchemyEdition.ts bookExportsDir), never in public/.
 */
import { NextResponse } from 'next/server';
import fs from 'node:fs/promises';
import path from 'node:path';
import { requireFounder } from '@/lib/founder/founderAuth';
import { bookExportsDir } from '@/lib/book/elementalAlchemyEdition';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const EXPORTS: Record<string, string> = {
  'elemental-alchemy-print.pdf': 'application/pdf',
  'elemental-alchemy.epub': 'application/epub+zip',
};
const NO_STORE = { 'Cache-Control': 'private, no-store' };

export async function GET(_req: Request, ctx: { params: Promise<{ name: string }> }) {
  const founder = await requireFounder();
  if (!founder.ok) return NextResponse.json({ error: founder.error }, { status: founder.status, headers: NO_STORE });

  const { name } = await ctx.params;
  const type = Object.prototype.hasOwnProperty.call(EXPORTS, name) ? EXPORTS[name] : undefined;
  if (!type) return NextResponse.json({ error: 'Not found' }, { status: 404, headers: NO_STORE });

  try {
    const data = await fs.readFile(path.join(bookExportsDir(), name));
    return new NextResponse(new Uint8Array(data), {
      status: 200,
      headers: { ...NO_STORE, 'Content-Type': type, 'Content-Disposition': `attachment; filename="${name}"` },
    });
  } catch {
    return NextResponse.json({ error: 'Not generated yet' }, { status: 404, headers: NO_STORE });
  }
}
