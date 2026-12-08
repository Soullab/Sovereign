/**
 * Jeeves duplicate and version suggestions (pilot, MKA-10; founder ruling D2, 2026-12-07).
 *
 * Deterministic and local. Nothing here calls a model, embeds anything, or reaches the
 * network: it compares what import already stored (normalized-text fingerprints, filenames,
 * and the embeddings computed at import, averaged per source with plain arithmetic). It
 * never changes a source. Each suggestion names the founder's existing act that would apply
 * it (withdraw a copy, or mark the older one superseded), and the founder decides.
 *
 * Shown to the founder only. "Jeeves" is an internal name and is never voiced to anyone
 * (one-voice ruling, 2026-12-07). This module stays outside the #1972 retrieval authority:
 * its import graph is pinned by __tests__/suggestionsBoundary.test.ts.
 */
import { query } from '@/lib/db/postgres';

export interface SuggestionSide {
  id: string;
  title: string;
  original_filename: string;
  uploaded_by: string;
  created_at: string;
  authority_state: string;
}

export interface Suggestion {
  type: 'same_text' | 'possible_version';
  older: SuggestionSide;
  newer: SuggestionSide;
  evidence: { same_text: boolean; same_title_stem: boolean; similarity: number | null };
  /** The founder's act that would apply this, if they agree. */
  proposal: 'withdraw_newer_copy' | 'mark_older_superseded';
}

/** Similarity above which two sources' average passages are "about the same thing". */
export const VERSION_SIMILARITY = 0.9;
const MAX_SOURCES_COMPARED = 2000;

const VERSION_TOKENS = /\b(v(er(sion)?)?\s*\d+(\.\d+)*|final|draft|copy|rev(ision)?\s*\d*|old|new|latest|updated?|edit(ed)?)\b/g;

/** A filename without its extension, dates, years, version words and numbering. */
export function titleStem(filename: string): string {
  return filename
    .toLowerCase()
    .replace(/\.[a-z0-9]+$/, '')
    .replace(/\b(19|20)\d{2}([-_.]?\d{1,2}){0,2}\b/g, ' ')
    .replace(/[_\-.()[\]]+/g, ' ')
    .replace(VERSION_TOKENS, ' ')
    .replace(/\b\d+\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

type SourceInfo = SuggestionSide & { text_fingerprint: string | null; superseded_by_id: string | null; kind: string };

function orderPair(a: SourceInfo, b: SourceInfo): [SourceInfo, SourceInfo] {
  return a.created_at <= b.created_at ? [a, b] : [b, a];
}

function side(s: SourceInfo): SuggestionSide {
  return {
    id: s.id, title: s.title, original_filename: s.original_filename,
    uploaded_by: s.uploaded_by, created_at: s.created_at, authority_state: s.authority_state,
  };
}

/** Pure: build suggestions from source facts and centroid similarities. */
export function buildSuggestions(sources: SourceInfo[], similarities: Map<string, number>): Suggestion[] {
  const out: Suggestion[] = [];
  const docs = sources.filter((s) => s.kind === 'document');
  for (let i = 0; i < docs.length; i++) {
    for (let j = i + 1; j < docs.length; j++) {
      const [older, newer] = orderPair(docs[i], docs[j]);
      // Already reconciled by the founder: nothing to suggest.
      if (older.superseded_by_id === newer.id || newer.superseded_by_id === older.id) continue;
      const sameText = !!older.text_fingerprint && older.text_fingerprint === newer.text_fingerprint;
      const stemA = titleStem(older.original_filename);
      const sameStem = stemA.length >= 3 && stemA === titleStem(newer.original_filename);
      const key = [older.id, newer.id].sort().join(':');
      const similarity = similarities.get(key) ?? null;

      if (sameText) {
        out.push({ type: 'same_text', older: side(older), newer: side(newer), evidence: { same_text: true, same_title_stem: sameStem, similarity }, proposal: 'withdraw_newer_copy' });
      } else if (sameStem && (similarity === null || similarity >= VERSION_SIMILARITY - 0.1)) {
        out.push({ type: 'possible_version', older: side(older), newer: side(newer), evidence: { same_text: false, same_title_stem: true, similarity }, proposal: 'mark_older_superseded' });
      } else if (similarity !== null && similarity >= VERSION_SIMILARITY && older.superseded_by_id === null) {
        out.push({ type: 'possible_version', older: side(older), newer: side(newer), evidence: { same_text: false, same_title_stem: sameStem, similarity }, proposal: 'mark_older_superseded' });
      }
    }
  }
  return out.sort((a, b) => (a.type === b.type ? b.newer.created_at.localeCompare(a.newer.created_at) : a.type === 'same_text' ? -1 : 1));
}

export async function listSuggestions(): Promise<Suggestion[]> {
  const sources = await query<SourceInfo>(
    `SELECT id, title, original_filename, uploaded_by, created_at::text AS created_at, authority_state,
            text_fingerprint, superseded_by_id, kind
       FROM team_library_sources
      WHERE authority_state <> 'superseded'
      ORDER BY created_at
      LIMIT ${MAX_SOURCES_COMPARED}`,
  );
  // Average of each source's stored passage embeddings; cosine similarity between averages.
  const sims = await query<{ a: string; b: string; similarity: number }>(
    `WITH centroids AS (
       SELECT c.source_id, AVG(c.embedding) AS v
         FROM team_library_chunks c
         JOIN team_library_sources s ON s.id = c.source_id
        WHERE c.embedding IS NOT NULL AND s.kind = 'document' AND s.authority_state <> 'superseded'
        GROUP BY c.source_id
     )
     SELECT a.source_id AS a, b.source_id AS b, (1 - (a.v <=> b.v))::float AS similarity
       FROM centroids a JOIN centroids b ON a.source_id < b.source_id
      WHERE 1 - (a.v <=> b.v) >= $1`,
    [VERSION_SIMILARITY - 0.1],
  );
  const map = new Map<string, number>();
  for (const row of sims.rows) map.set([row.a, row.b].sort().join(':'), Number(row.similarity));
  return buildSuggestions(sources.rows, map);
}
