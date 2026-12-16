/**
 * Team Library storage (WU-1, Soullab/Sovereign#2422).
 *
 * Originals live on local disk, content-addressed by SHA-256 and written once. Rows live
 * in the team_library_* tables of the self-hosted PostgreSQL (migration
 * 20261205000001_team_library_wu1.sql). Nothing here reads or writes library_sources,
 * member data, Co-Lab tables or any cloud service.
 */
import { createHash } from 'crypto';
import { randomBytes } from 'crypto';
import { access, link, mkdir, open, readFile, unlink } from 'fs/promises';
import path from 'path';

import { query, transaction } from '@/lib/db/postgres';
import type { AuthorityState } from './authority';

const SHA256_HEX = /^[0-9a-f]{64}$/;

export function sha256Hex(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

export function storageRoot(): string {
  return process.env.TEAM_LIBRARY_STORAGE_PATH || '/app/data/team-library';
}

/** Content-addressed key: never derived from a user-supplied name. */
export function storageKeyFor(checksum: string): string {
  if (!SHA256_HEX.test(checksum)) throw new Error('Invalid checksum for storage key');
  return `${checksum.slice(0, 2)}/${checksum}`;
}

function absolutePathFor(storageKey: string): string {
  const root = path.resolve(storageRoot());
  const full = path.resolve(root, storageKey);
  if (!full.startsWith(root + path.sep)) throw new Error('Storage key escapes the Team Library root');
  return full;
}

/**
 * Write an original once, atomically: the bytes go to a private temp file, are flushed to
 * disk, and are then hard-linked into place. A crash mid-write can leave only a stray temp
 * file, never a truncated original at the content address. If the address is already taken
 * (an earlier import, or a concurrent one of the same bytes), the existing file is kept only
 * if it hashes to the same checksum; it is never overwritten.
 */
export async function writeOriginal(checksum: string, buffer: Buffer): Promise<string> {
  if (sha256Hex(buffer) !== checksum) throw new Error('Checksum does not match the bytes being stored');
  const storageKey = storageKeyFor(checksum);
  const full = absolutePathFor(storageKey);
  await mkdir(path.dirname(full), { recursive: true, mode: 0o700 });

  const tmp = `${full}.tmp-${process.pid}-${randomBytes(6).toString('hex')}`;
  const handle = await open(tmp, 'wx', 0o600);
  try {
    await handle.writeFile(buffer);
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    await link(tmp, full);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    const existing = await readFile(full);
    if (sha256Hex(existing) !== checksum) {
      throw new Error('A different file already occupies this content address; refusing to overwrite');
    }
  } finally {
    await unlink(tmp).catch(() => undefined);
  }
  return storageKey;
}

export async function readOriginal(storageKey: string): Promise<Buffer> {
  return readFile(absolutePathFor(storageKey));
}

// ── Rows ────────────────────────────────────────────────────────────────────

export interface SourceRow {
  id: string;
  title: string;
  original_filename: string;
  mime: string | null;
  byte_size: number;
  checksum: string;
  storage_key: string;
  extraction_status: 'pending' | 'extracted' | 'failed' | 'unsupported';
  extraction_notice: string | null;
  authority_state: AuthorityState;
  superseded_by_id: string | null;
  authority_set_by: string | null;
  authority_set_at: string | null;
  uploaded_by: string;
  created_at: string;
  kind: 'document' | 'image_review_copy';
  description: string | null;
  /** Where the source came from, in the uploader's words (provenance). */
  origin: string | null;
  text_fingerprint: string | null;
  injection_flags: string[];
  injection_cleared_by: string | null;
  injection_cleared_at: string | null;
  chunk_count?: number;
  /** Collections the source belongs to (pilot). */
  collection_ids?: string[];
}

const SOURCE_COLUMNS = `id, title, original_filename, mime, byte_size, checksum, storage_key,
  extraction_status, extraction_notice, authority_state, superseded_by_id,
  authority_set_by, authority_set_at, uploaded_by, created_at,
  kind, description, origin, text_fingerprint, injection_flags, injection_cleared_by, injection_cleared_at`;

const SOURCE_SELECT = `${SOURCE_COLUMNS.split(',').map((c) => 's.' + c.trim()).join(', ')},
            (SELECT COUNT(*)::int FROM team_library_chunks c WHERE c.source_id = s.id) AS chunk_count,
            COALESCE((SELECT array_agg(ci.collection_id::text ORDER BY ci.collection_id)
                        FROM team_library_collection_items ci WHERE ci.source_id = s.id), '{}') AS collection_ids`;

export type EventAction =
  | 'import' | 'duplicate_refused' | 'authority_set' | 'read'
  | 'contribute' | 'refused' | 'withdraw' | 'search'
  | 'collection_create' | 'contributor_added' | 'contributor_removed' | 'maia_readable_set' | 'reader_scope_set'
  | 'injection_cleared';

export async function logEvent(
  memberId: string,
  action: EventAction,
  sourceId: string | null,
  detail: Record<string, unknown> = {},
): Promise<void> {
  await query(
    `INSERT INTO team_library_events (source_id, member_id, action, detail) VALUES ($1, $2, $3, $4)`,
    [sourceId, memberId, action, JSON.stringify(detail)],
  );
}

export async function findSourceByChecksum(checksum: string): Promise<Pick<SourceRow, 'id' | 'title'> | null> {
  const r = await query<Pick<SourceRow, 'id' | 'title'>>(
    `SELECT id, title FROM team_library_sources WHERE checksum = $1`,
    [checksum],
  );
  return r.rows[0] ?? null;
}

export interface NewSource {
  title: string;
  originalFilename: string;
  mime: string | null;
  byteSize: number;
  checksum: string;
  storageKey: string;
  uploadedBy: string;
  /** Pilot: 'image_review_copy' for an illustration stored as its review copy (F-B). */
  kind?: SourceRow['kind'];
  /** The contributor's own words about an image. Required for a review copy. */
  description?: string | null;
  /** Where it came from, one line (provenance). */
  origin?: string | null;
  /** Place the source in this collection in the same transaction (F-A). */
  collectionId?: string | null;
  /** 'import' for the founder, 'contribute' for a named contributor. */
  eventAction?: 'import' | 'contribute';
}

/** Insert the row, its collection placement and its event together. Returns null on a duplicate checksum. */
export async function insertSource(source: NewSource): Promise<string | null> {
  return transaction(async (tx) => {
    const r = await tx.query<{ id: string }>(
      `INSERT INTO team_library_sources
         (title, original_filename, mime, byte_size, checksum, storage_key, uploaded_by, kind, description, origin)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (checksum) DO NOTHING
       RETURNING id`,
      [
        source.title, source.originalFilename, source.mime, source.byteSize, source.checksum, source.storageKey,
        source.uploadedBy, source.kind ?? 'document', source.description ?? null, source.origin ?? null,
      ],
    );
    const id = r.rows[0]?.id ?? null;
    if (id) {
      if (source.collectionId) {
        await tx.query(
          `INSERT INTO team_library_collection_items (collection_id, source_id, added_by) VALUES ($1, $2, $3)`,
          [source.collectionId, id, source.uploadedBy],
        );
      }
      await tx.query(
        `INSERT INTO team_library_events (source_id, member_id, action, detail) VALUES ($1, $2, $3, $4)`,
        [id, source.uploadedBy, source.eventAction ?? 'import', JSON.stringify({
          filename: source.originalFilename,
          byte_size: source.byteSize,
          kind: source.kind ?? 'document',
          collection_id: source.collectionId ?? null,
        })],
      );
    }
    return id;
  });
}

export interface ChunkInput {
  content: string;
  anchor: string | null;
  embedding: number[] | null;
}

export async function saveExtraction(
  sourceId: string,
  status: SourceRow['extraction_status'],
  notice: string | null,
  chunks: ChunkInput[],
  checks: { textFingerprint?: string | null; injectionFlags?: string[] } = {},
): Promise<void> {
  await transaction(async (tx) => {
    for (const [index, chunk] of chunks.entries()) {
      await tx.query(
        `INSERT INTO team_library_chunks (source_id, chunk_index, content, anchor, embedding)
         VALUES ($1, $2, $3, $4, $5::vector)
         ON CONFLICT (source_id, chunk_index) DO NOTHING`,
        [sourceId, index, chunk.content, chunk.anchor, chunk.embedding ? JSON.stringify(chunk.embedding) : null],
      );
    }
    await tx.query(
      `UPDATE team_library_sources
          SET extraction_status = $2, extraction_notice = $3, text_fingerprint = $4, injection_flags = $5
        WHERE id = $1`,
      [sourceId, status, notice, checks.textFingerprint ?? null, checks.injectionFlags ?? []],
    );
  });
}

export async function listSources(): Promise<SourceRow[]> {
  const r = await query<SourceRow>(
    `SELECT ${SOURCE_SELECT}
       FROM team_library_sources s
      ORDER BY s.created_at DESC`,
  );
  return r.rows;
}

export async function getSource(id: string): Promise<SourceRow | null> {
  const r = await query<SourceRow>(
    `SELECT ${SOURCE_SELECT}
       FROM team_library_sources s
      WHERE s.id = $1`,
    [id],
  );
  return r.rows[0] ?? null;
}

export interface Passage {
  index: number;
  anchor: string | null;
  content: string;
}

/** The extracted text of one source, in reading order. Embeddings are never returned. */
export async function getSourcePassages(id: string): Promise<Passage[]> {
  const r = await query<{ chunk_index: number; anchor: string | null; content: string }>(
    `SELECT chunk_index, anchor, content FROM team_library_chunks WHERE source_id = $1 ORDER BY chunk_index`,
    [id],
  );
  return r.rows.map((row) => ({ index: row.chunk_index, anchor: row.anchor, content: row.content }));
}

/** What a reader who is not the founder sees of a row: no storage location. */
export function forReader(row: SourceRow): Omit<SourceRow, 'storage_key'> {
  const { storage_key: _omit, ...rest } = row;
  void _omit;
  return rest;
}

/**
 * Apply an authority change that checkAuthorityChange() already allowed. Locks the row,
 * re-reads the successor inside the same transaction, and records the change.
 */
export async function applyAuthorityChange(params: {
  sourceId: string;
  state: AuthorityState;
  supersededById: string | null;
  memberId: string;
}): Promise<'applied' | 'not_found' | 'successor_changed'> {
  return transaction(async (tx) => {
    // Lock the source and its named successor together, in id order, so two crossing
    // requests cannot deadlock.
    const ids = params.supersededById ? [params.sourceId, params.supersededById] : [params.sourceId];
    const locked = await tx.query<{ id: string; authority_state: string }>(
      `SELECT id, authority_state FROM team_library_sources WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`,
      [ids],
    );
    const byId = new Map(locked.rows.map((r) => [r.id, r.authority_state]));
    const currentState = byId.get(params.sourceId);
    if (!currentState) return 'not_found';

    if (params.supersededById) {
      const successorState = byId.get(params.supersededById);
      if (!successorState || successorState === 'superseded') return 'successor_changed';
    }

    await tx.query(
      `UPDATE team_library_sources
          SET authority_state = $2, superseded_by_id = $3, authority_set_by = $4, authority_set_at = NOW()
        WHERE id = $1`,
      [params.sourceId, params.state, params.supersededById, params.memberId],
    );
    await tx.query(
      `INSERT INTO team_library_events (source_id, member_id, action, detail) VALUES ($1, $2, 'authority_set', $3)`,
      [params.sourceId, params.memberId, JSON.stringify({
        from: currentState,
        to: params.state,
        superseded_by_id: params.supersededById,
      })],
    );
    return 'applied';
  });
}

export async function getSourceSummary(id: string): Promise<{ id: string; authority_state: string } | null> {
  const r = await query<{ id: string; authority_state: string }>(
    `SELECT id, authority_state FROM team_library_sources WHERE id = $1`,
    [id],
  );
  return r.rows[0] ?? null;
}

// ── Pilot: withdrawal, derivative ledger, injection clearance (MKA-10) ──────

export type WithdrawOutcome =
  | { status: 'withdrawn'; storageKey: string; checksum: string }
  | { status: 'not_found' }
  | { status: 'not_owner' }
  | { status: 'is_successor'; supersedes: string[] };

/**
 * Withdraw a source: its event is recorded first, then the row goes and with it every
 * database derivative (passages and their embeddings, collection placement), in one
 * transaction. The stored file is removed by the caller after commit (removeOriginal).
 * A contributor may withdraw only what they uploaded; the founder may withdraw anything.
 * A source that is the named successor of another stays until the founder untangles it.
 */
export async function withdrawSource(params: {
  sourceId: string;
  memberId: string;
  isFounder: boolean;
}): Promise<WithdrawOutcome> {
  return transaction(async (tx) => {
    const r = await tx.query<{ id: string; uploaded_by: string; storage_key: string; checksum: string; title: string; original_filename: string; kind: string }>(
      `SELECT id, uploaded_by, storage_key, checksum, title, original_filename, kind
         FROM team_library_sources WHERE id = $1 FOR UPDATE`,
      [params.sourceId],
    );
    const row = r.rows[0];
    if (!row) return { status: 'not_found' as const };
    if (!params.isFounder && row.uploaded_by !== params.memberId) return { status: 'not_owner' as const };

    const successors = await tx.query<{ id: string }>(
      `SELECT id FROM team_library_sources WHERE superseded_by_id = $1`,
      [params.sourceId],
    );
    if (successors.rows.length > 0) {
      return { status: 'is_successor' as const, supersedes: successors.rows.map((s) => s.id) };
    }

    await tx.query(
      `INSERT INTO team_library_events (source_id, member_id, action, detail) VALUES ($1, $2, 'withdraw', $3)`,
      [params.sourceId, params.memberId, JSON.stringify({
        checksum: row.checksum,
        filename: row.original_filename,
        kind: row.kind,
        by: params.memberId === row.uploaded_by ? 'contributor' : 'founder',
      })],
    );
    await tx.query(`DELETE FROM team_library_sources WHERE id = $1`, [params.sourceId]);
    return { status: 'withdrawn' as const, storageKey: row.storage_key, checksum: row.checksum };
  });
}

/** Remove a withdrawn original from disk. A file that is already gone counts as removed. */
export async function removeOriginal(storageKey: string): Promise<void> {
  try {
    await unlink(absolutePathFor(storageKey));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

export interface DerivativeCount {
  source_rows: number;
  passages: number;
  embeddings: number;
  collection_placements: number;
  stored_file: number;
}

/** The derivations ledger for one source: everything that would let it be read or cited. */
export async function liveDerivatives(sourceId: string, storageKey: string | null): Promise<DerivativeCount> {
  const r = await query<{ source_rows: number; passages: number; embeddings: number; collection_placements: number }>(
    `SELECT (SELECT COUNT(*)::int FROM team_library_sources WHERE id = $1) AS source_rows,
            (SELECT COUNT(*)::int FROM team_library_chunks WHERE source_id = $1) AS passages,
            (SELECT COUNT(*)::int FROM team_library_chunks WHERE source_id = $1 AND embedding IS NOT NULL) AS embeddings,
            (SELECT COUNT(*)::int FROM team_library_collection_items WHERE source_id = $1) AS collection_placements`,
    [sourceId],
  );
  let storedFile = 0;
  if (storageKey) {
    try {
      await access(absolutePathFor(storageKey));
      storedFile = 1;
    } catch {
      storedFile = 0;
    }
  }
  return { ...r.rows[0], stored_file: storedFile };
}

/** The founder has looked at a flagged source and allows MAIA to read it. */
export async function clearInjection(sourceId: string, memberId: string): Promise<boolean> {
  return transaction(async (tx) => {
    const r = await tx.query(
      `UPDATE team_library_sources SET injection_cleared_by = $2, injection_cleared_at = NOW()
        WHERE id = $1 AND cardinality(injection_flags) > 0`,
      [sourceId, memberId],
    );
    if (!r.rowCount) return false;
    await tx.query(
      `INSERT INTO team_library_events (source_id, member_id, action, detail) VALUES ($1, $2, 'injection_cleared', '{}')`,
      [sourceId, memberId],
    );
    return true;
  });
}
