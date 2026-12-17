/**
 * Team Library search (pilot, MKA-10, step B3).
 *
 * Full-text (Postgres tsvector) and, when the local embedder answers, vector similarity over
 * the embeddings stored at import, fused by reciprocal rank. Every hit names its source and
 * passage. Nothing leaves the machine: the query is embedded by the same loopback/LAN-only
 * Ollama the import uses, or not at all.
 *
 * Scope is applied INSIDE the SQL, before ranking, so an out-of-scope passage can never
 * appear or influence the order (MKA-2 §1: permission before ranking).
 */
import { query } from '@/lib/db/postgres';

export interface SearchScope {
  /** Only passages from sources placed in one of these collections. Omit for the whole library. */
  collectionIds?: string[];
  /** Leave out sources with uncleared injection flags (always true for MAIA). */
  excludeFlagged?: boolean;
}

export interface SearchHit {
  source_id: string;
  title: string;
  kind: 'document' | 'image_review_copy';
  uploaded_by: string;
  contributor_name: string | null;
  /** Where the source came from (provenance), if its uploader said. */
  origin?: string | null;
  authority_state: string;
  chunk_index: number;
  anchor: string | null;
  content: string;
  score: number;
}

const RRF_K = 60;
/**
 * Vector search always has a nearest neighbour, however unrelated the question. A passage
 * enters by meaning only above this cosine similarity (local nomic-embed-text; measured on
 * the pilot witness: related questions 0.52–0.75, unrelated 0.40–0.45). Full-text matches
 * are unaffected. Without it, "nothing found" could never be the answer.
 */
export const MIN_VECTOR_SIMILARITY = 0.5;
const CANDIDATES = 40;
export const MAX_QUERY_CHARS = 500;

function scopeSql(scope: SearchScope, params: unknown[]): string {
  const clauses: string[] = [];
  if (scope.collectionIds) {
    params.push(scope.collectionIds);
    clauses.push(`EXISTS (SELECT 1 FROM team_library_collection_items ci
                           WHERE ci.source_id = s.id AND ci.collection_id = ANY($${params.length}::uuid[]))`);
  }
  if (scope.excludeFlagged) {
    clauses.push(`(cardinality(s.injection_flags) = 0 OR s.injection_cleared_at IS NOT NULL)`);
  }
  return clauses.length ? ` AND ${clauses.join(' AND ')}` : '';
}

const HIT_COLUMNS = `c.source_id, s.title, s.kind, s.uploaded_by, m.name AS contributor_name, s.origin, s.authority_state,
                     c.chunk_index, c.anchor, c.content`;
const HIT_FROM = `team_library_chunks c
                  JOIN team_library_sources s ON s.id = c.source_id
                  LEFT JOIN members m ON m.id = s.uploaded_by`;

type Row = Omit<SearchHit, 'score'>;

export async function searchPassages(params: {
  text: string;
  embedding?: number[] | null;
  scope?: SearchScope;
  limit?: number;
}): Promise<SearchHit[]> {
  const text = params.text.trim().slice(0, MAX_QUERY_CHARS);
  const scope = params.scope ?? {};
  // An explicit empty scope means "nothing is readable": answer nothing, never "everything".
  if (!text || (scope.collectionIds && scope.collectionIds.length === 0)) return [];
  const limit = Math.min(Math.max(params.limit ?? 10, 1), 30);

  const ftsParams: unknown[] = [text];
  const ftsScope = scopeSql(scope, ftsParams);
  const fts = await query<Row>(
    `SELECT ${HIT_COLUMNS}
       FROM ${HIT_FROM}
      WHERE c.content_tsv @@ websearch_to_tsquery('english', $1)${ftsScope}
      ORDER BY ts_rank_cd(c.content_tsv, websearch_to_tsquery('english', $1)) DESC, c.source_id, c.chunk_index
      LIMIT ${CANDIDATES}`,
    ftsParams,
  );

  let vec: Row[] = [];
  if (params.embedding && params.embedding.length === 768) {
    const vecParams: unknown[] = [JSON.stringify(params.embedding)];
    const vecScope = scopeSql(scope, vecParams);
    const r = await query<Row>(
      `SELECT ${HIT_COLUMNS}
         FROM ${HIT_FROM}
        WHERE c.embedding IS NOT NULL
          AND 1 - (c.embedding <=> $1::vector) >= ${MIN_VECTOR_SIMILARITY}${vecScope}
        ORDER BY c.embedding <=> $1::vector, c.source_id, c.chunk_index
        LIMIT ${CANDIDATES}`,
      vecParams,
    );
    vec = r.rows;
  }

  return fuse([fts.rows, vec]).slice(0, limit);
}

/** Reciprocal-rank fusion: a passage high in either list rises; ties keep a stable order. */
export function fuse(lists: Row[][]): SearchHit[] {
  const byKey = new Map<string, SearchHit>();
  for (const list of lists) {
    list.forEach((row, rank) => {
      const key = `${row.source_id}:${row.chunk_index}`;
      const existing = byKey.get(key);
      const add = 1 / (RRF_K + rank + 1);
      if (existing) existing.score += add;
      else byKey.set(key, { ...row, score: add });
    });
  }
  return [...byKey.values()].sort((a, b) =>
    b.score - a.score || a.source_id.localeCompare(b.source_id) || a.chunk_index - b.chunk_index);
}
