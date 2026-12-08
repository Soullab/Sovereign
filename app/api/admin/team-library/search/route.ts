/**
 * Team Library search (pilot, MKA-10, B3). GET ?q= → passages with their source.
 *
 * Founder and admin support, who already read the whole Team Library (ruling 2026-12-05).
 * The query is embedded only by the local embedder, or not at all. The search is recorded as
 * an attributed event naming which sources it surfaced; the query text itself is not kept.
 */
import { NextRequest, NextResponse } from 'next/server';

import { localEmbed } from '@/lib/teamLibrary/ingest';
import { json, teamLibraryAccess } from '@/lib/teamLibrary/routeAuth';
import { MAX_QUERY_CHARS, searchPassages } from '@/lib/teamLibrary/search';
import { logEvent } from '@/lib/teamLibrary/store';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const SNIPPET_CHARS = 400;

export async function GET(req: NextRequest) {
  const who = await teamLibraryAccess(req, 'read');
  if (who instanceof NextResponse) return who;

  const q = (req.nextUrl.searchParams.get('q') ?? '').trim().slice(0, MAX_QUERY_CHARS);
  if (!q) return json({ hits: [] });

  try {
    let embedding: number[] | null = null;
    try {
      const v = await localEmbed(q);
      embedding = v.length === 768 ? v : null;
    } catch {
      embedding = null;
    }
    const hits = await searchPassages({ text: q, embedding, limit: 20 });
    await logEvent(who.memberId, 'search', null, {
      results: hits.length,
      source_ids: [...new Set(hits.map((h) => h.source_id))].slice(0, 20),
    });
    return json({
      hits: hits.map((h) => ({
        source_id: h.source_id,
        title: h.title,
        kind: h.kind,
        contributor_name: h.contributor_name,
        authority_state: h.authority_state,
        passage: h.chunk_index + 1,
        anchor: h.anchor,
        snippet: h.content.length > SNIPPET_CHARS ? `${h.content.slice(0, SNIPPET_CHARS)}…` : h.content,
      })),
      semantic: embedding !== null,
    });
  } catch (error) {
    console.error('[team-library] search failed', error instanceof Error ? error.message : error);
    return json({ error: 'Search failed' }, 500);
  }
}
