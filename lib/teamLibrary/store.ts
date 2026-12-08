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
import { link, mkdir, open, readFile, unlink } from 'fs/promises';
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
  chunk_count?: number;
}

const SOURCE_COLUMNS = `id, title, original_filename, mime, byte_size, checksum, storage_key,
  extraction_status, extraction_notice, authority_state, superseded_by_id,
  authority_set_by, authority_set_at, uploaded_by, created_at`;

export type EventAction = 'import' | 'duplicate_refused' | 'authority_set' | 'read';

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
}

/** Insert the row and its import event together. Returns null on a duplicate checksum. */
export async function insertSource(source: NewSource): Promise<string | null> {
  return transaction(async (tx) => {
    const r = await tx.query<{ id: string }>(
      `INSERT INTO team_library_sources
         (title, original_filename, mime, byte_size, checksum, storage_key, uploaded_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (checksum) DO NOTHING
       RETURNING id`,
      [source.title, source.originalFilename, source.mime, source.byteSize, source.checksum, source.storageKey, source.uploadedBy],
    );
    const id = r.rows[0]?.id ?? null;
    if (id) {
      await tx.query(
        `INSERT INTO team_library_events (source_id, member_id, action, detail) VALUES ($1, $2, 'import', $3)`,
        [id, source.uploadedBy, JSON.stringify({ filename: source.originalFilename, byte_size: source.byteSize })],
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
      `UPDATE team_library_sources SET extraction_status = $2, extraction_notice = $3 WHERE id = $1`,
      [sourceId, status, notice],
    );
  });
}

export async function listSources(): Promise<SourceRow[]> {
  const r = await query<SourceRow>(
    `SELECT ${SOURCE_COLUMNS.split(',').map((c) => 's.' + c.trim()).join(', ')},
            (SELECT COUNT(*)::int FROM team_library_chunks c WHERE c.source_id = s.id) AS chunk_count
       FROM team_library_sources s
      ORDER BY s.created_at DESC`,
  );
  return r.rows;
}

export async function getSource(id: string): Promise<SourceRow | null> {
  const r = await query<SourceRow>(
    `SELECT ${SOURCE_COLUMNS.split(',').map((c) => 's.' + c.trim()).join(', ')},
            (SELECT COUNT(*)::int FROM team_library_chunks c WHERE c.source_id = s.id) AS chunk_count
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
