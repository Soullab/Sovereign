/**
 * Search the design record by key term, grouped by standing (WU-2, #2422).
 *
 * Returns cited passages, never generated answers: no model runs here (ruling 3,
 * 2026-12-05). Full-text only in WU-2. Every result names its document, the pinned
 * repository version, its standing and the reasons for that standing.
 *
 * Only sources in the current manifest are searched, so an older version of a document,
 * or anything imported outside the design record, never appears.
 */
import { query as dbQuery } from '@/lib/db/postgres';

import type { AuthorityState } from './authority';
import type { DesignRecordManifest, ManifestEntry } from './designRecord';
import { readCurrentManifest } from './manifest';
import { applyAuthority, classifyLogPassage, STANDING_LABELS, STANDINGS, type Standing } from './standing';

export const MIN_QUERY_CHARS = 2;
export const MAX_QUERY_CHARS = 200;
const MAX_ROWS = 80;
const PASSAGES_PER_DOCUMENT = 2;
/** Highlight markers: plain text, never HTML. A renderer must still escape the passage. */
export const HIGHLIGHT_START = '«';
export const HIGHLIGHT_END = '»';

export interface ChunkHit {
  source_id: string;
  chunk_index: number;
  anchor: string | null;
  authority_state: AuthorityState | null;
  rank: number;
  passage: string;
  content: string;
}

export interface SearchResult {
  path: string;
  /** Other paths with byte-identical content. */
  alsoAt: string[];
  sourceId: string;
  standing: Standing;
  reasons: string[];
  passages: Array<{ anchor: string | null; text: string; rank: number }>;
}

export interface SearchGroup {
  standing: Standing;
  label: string;
  results: SearchResult[];
}

export type SearchOutcome =
  | { ok: true; sha: string; query: string; groups: SearchGroup[]; documents: number; notice: string }
  | { ok: false; error: 'invalid_query' | 'not_imported' };

export interface SearchDeps {
  manifest: () => Promise<DesignRecordManifest | null>;
  /** Chunks matching the query, only from sources whose id AND checksum are in the manifest. */
  hits: (query: string, sources: Array<{ id: string; checksum: string }>, limit: number) => Promise<ChunkHit[]>;
}

async function chunkHits(q: string, sources: Array<{ id: string; checksum: string }>, limit: number): Promise<ChunkHit[]> {
  const r = await dbQuery<ChunkHit>(
    `SELECT source_id, chunk_index, anchor, authority_state, rank, passage, content FROM (
     SELECT c.source_id, c.chunk_index, c.anchor, s.authority_state,
            ts_rank(c.content_tsv, tq) AS rank,
            ts_headline('english', c.content, tq,
              'StartSel=${HIGHLIGHT_START},StopSel=${HIGHLIGHT_END},MaxWords=60,MinWords=20,MaxFragments=2,FragmentDelimiter= … ') AS passage,
            c.content,
            -- At most a few passages per document, so one long document (the log) cannot
            -- fill every row and hide the rest.
            row_number() OVER (PARTITION BY c.source_id ORDER BY ts_rank(c.content_tsv, tq) DESC, c.chunk_index) AS per_doc
       FROM team_library_chunks c
       JOIN team_library_sources s ON s.id = c.source_id
       -- Bound to the database: a manifest entry counts only if its id and checksum agree.
       JOIN unnest($2::uuid[], $4::text[]) AS m(id, checksum) ON m.id = s.id AND m.checksum = s.checksum,
            websearch_to_tsquery('english', $1) tq
      WHERE c.content_tsv @@ tq
     ) ranked
      WHERE per_doc <= $5
      ORDER BY rank DESC, source_id, chunk_index
      LIMIT $3`,
    [q, sources.map((s) => s.id), limit, sources.map((s) => s.checksum), PASSAGES_PER_DOCUMENT],
  );
  return r.rows;
}

export const defaultSearchDeps: SearchDeps = { manifest: readCurrentManifest, hits: chunkHits };

export function normalizeQuery(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const q = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return q.length >= MIN_QUERY_CHARS && q.length <= MAX_QUERY_CHARS ? q : null;
}

export async function searchDesignRecord(raw: unknown, deps: SearchDeps = defaultSearchDeps): Promise<SearchOutcome> {
  const q = normalizeQuery(raw);
  if (!q) return { ok: false, error: 'invalid_query' };
  const manifest = await deps.manifest();
  if (!manifest || manifest.entries.length === 0) return { ok: false, error: 'not_imported' };

  const bySource = new Map<string, ManifestEntry[]>();
  for (const e of manifest.entries) bySource.set(e.sourceId, [...(bySource.get(e.sourceId) ?? []), e]);

  const sources = [...bySource.entries()].map(([id, es]) => ({ id, checksum: es[0].checksum }));
  const rows = await deps.hits(q, sources, MAX_ROWS);

  // One result per (document, standing). Byte-identical copies at different paths are
  // classified path by path: copies that agree share a result (alsoAt), copies that differ
  // appear separately. A per-passage document (the priority log) can yield several.
  const results = new Map<string, SearchResult>();
  const byPath = (a: ManifestEntry, b: ManifestEntry) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  for (const row of rows) {
    const entries = bySource.get(row.source_id);
    if (!entries) continue; // defence in depth: the SQL already restricts to the manifest
    const passage = { anchor: row.anchor, text: row.passage, rank: Number(row.rank) };
    const classified = [...entries].sort(byPath).flatMap((entry) =>
      (entry.perPassage ? classifyLogPassage(row.content) : [entry.standing]).map((derived) => ({ entry, ...applyAuthority(derived, row.authority_state) })),
    );
    for (const { entry, standing, reasons } of classified) {
      const key = `${row.source_id}:${standing}`;
      const existing = results.get(key);
      if (!existing) {
        results.set(key, { path: entry.path, alsoAt: [], sourceId: row.source_id, standing, reasons, passages: [passage] });
        continue;
      }
      if (entry.path !== existing.path && !existing.alsoAt.includes(entry.path)) existing.alsoAt.push(entry.path);
      else if (!existing.passages.includes(passage) && existing.passages.length < PASSAGES_PER_DOCUMENT) existing.passages.push(passage);
      if (entry.perPassage) for (const r of reasons) if (!existing.reasons.includes(r)) existing.reasons.push(r);
    }
  }

  const groups: SearchGroup[] = STANDINGS.map((standing) => ({
    standing,
    label: STANDING_LABELS[standing],
    results: [...results.values()]
      .filter((r) => r.standing === standing)
      .sort((a, b) => b.passages[0].rank - a.passages[0].rank),
  })).filter((g) => g.results.length > 0);

  return {
    ok: true,
    sha: manifest.sha,
    query: q,
    groups,
    documents: new Set([...results.values()].map((r) => r.sourceId)).size,
    notice: 'Cited passages from the design record at the version shown. Standings are derived by fixed rules unless the founder set one; "code exists" is not a claim that anything is live.',
  };
}
