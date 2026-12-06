/**
 * Creative Collections store (#2417 slice 2C). Production side: rows in the creative_* tables
 * (migration 20261207000001_creative_collections_2c.sql) and sealed bytes on disk.
 *
 * What production holds: sealed headers, sealed pieces, a sealed manifest, review copies sealed
 * with the review key, and content-free events. Never an open original, a filename, a caption
 * or camera metadata. It holds no key that opens an original (D1).
 *
 * Access (D4, existing admin roles): a founder sees every collection; anyone else in the
 * Creative Field roles sees only collections they are assigned to, checked on every request,
 * so revoking an assignment ends access on the next request. Things a caller may not see
 * answer "not found", never "forbidden", so IDs cannot be probed.
 *
 * Custody (vault ruling): an original becomes 'preserved' only when the worker reports
 * matching fingerprints for the vault copy and its backup; only then is staging deleted.
 *
 * Separation: nothing here touches media_assets, the Team Library, member data or Sanctuary.
 */
import { createHash, randomBytes } from 'crypto';
import { promises as fs } from 'fs';
import path from 'path';

import { query, transaction } from '@/lib/db/postgres';
import type { AdminRole } from '@/lib/admin/adminAuth';

import { headSignature } from '../plaintextScan';
import { openReviewBuffer, ReviewRefused, sealReviewBuffer } from '../reviewCopy';
import { parseHeader, SealIntegrityError, type SealedHeader } from '../seal';
import {
  ABANDONED_UPLOAD_MS,
  expectedPieceSize,
  GCM_TAG_BYTES,
  LEASE_MS,
  MAX_MANIFEST_BYTES,
  MAX_PIECES,
  MAX_REVIEW_BYTES,
  NOTICE_AFTER_MS,
  REVIEW_TTL_MS,
  reviewKey,
  reviewRoot,
  stagingRoot,
  vaultPublicKey,
} from './config';

export class CreativeError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) {
    super(message);
    this.name = 'CreativeError';
  }
}
const notFound = () => new CreativeError(404, 'not_found', 'Not found');

export interface Actor {
  memberId: string;
  role: AdminRole;
}

const ID32 = /^[0-9a-f]{32}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX64 = /^[0-9a-f]{64}$/;
const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

// ── Events (append-only, content-free) ──────────────────────────────────────────

type EventDetail = Record<string, string | number | boolean | null>;
const ALLOWED_DETAIL = new Set(['pieceCount', 'bytes', 'sha256', 'where', 'reason', 'attempt', 'kind', 'count', 'step']);

type Queryable = { query: (sql: string, params?: unknown[]) => Promise<unknown> };

async function event(
  q: Queryable,
  e: { action: string; originalId?: string | null; collectionId?: string | null; actor: 'member' | 'worker' | 'system'; memberId?: string | null; workerTokenId?: string | null; detail?: EventDetail },
): Promise<void> {
  const detail = e.detail ?? {};
  for (const k of Object.keys(detail)) if (!ALLOWED_DETAIL.has(k)) throw new Error(`event detail "${k}" is not allowed`);
  for (const v of Object.values(detail)) if (typeof v === 'string' && v.length > 80) throw new Error('event detail too long');
  await q.query(
    `INSERT INTO creative_events (action, original_id, collection_id, actor, member_id, worker_token_id, detail)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [e.action, e.originalId ?? null, e.collectionId ?? null, e.actor, e.memberId ?? null, e.workerTokenId ?? null, JSON.stringify(detail)],
  );
}

// ── Files ──────────────────────────────────────────────────────────────────────

function stagingDir(id: string): string {
  if (!ID32.test(id)) throw notFound();
  return path.join(path.resolve(stagingRoot()), id);
}
const pieceName = (i: number) => `p-${String(i).padStart(6, '0')}.sealed`;

/** Write once: identical bytes already there is success; different bytes is a conflict. */
async function writeOnce(file: string, bytes: Uint8Array): Promise<'written' | 'same'> {
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  try {
    const existing = await fs.readFile(file);
    if (sha256(existing) === sha256(bytes)) return 'same';
    throw new CreativeError(409, 'conflict', 'A different piece is already stored here');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
  const tmp = `${file}.tmp-${process.pid}-${randomBytes(6).toString('hex')}`;
  const fh = await fs.open(tmp, 'wx', 0o600);
  try {
    await fh.write(bytes);
    await fh.sync();
  } finally {
    await fh.close();
  }
  try {
    await fs.link(tmp, file); // fails if another writer won the race; never overwrites
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    const existing = await fs.readFile(file);
    if (sha256(existing) !== sha256(bytes)) throw new CreativeError(409, 'conflict', 'A different piece is already stored here');
  } finally {
    await fs.unlink(tmp).catch(() => undefined);
  }
  return 'written';
}

// ── Access ─────────────────────────────────────────────────────────────────────

interface CollectionRow {
  id: string;
  title: string;
  closed_at: string | null;
}

/** The collection if the actor may see it; otherwise null (callers answer not-found). */
async function visibleCollection(actor: Actor, collectionId: string): Promise<CollectionRow | null> {
  if (!UUID.test(collectionId)) return null;
  const r = await query<CollectionRow>(
    actor.role === 'founder'
      ? `SELECT id, title, closed_at FROM creative_collections WHERE id = $1`
      : `SELECT c.id, c.title, c.closed_at FROM creative_collections c
           JOIN creative_collection_members m ON m.collection_id = c.id
          WHERE c.id = $1 AND m.member_id = $2 AND m.revoked_at IS NULL`,
    actor.role === 'founder' ? [collectionId] : [collectionId, actor.memberId],
  );
  return r.rows[0] ?? null;
}

function requireFounder(actor: Actor) {
  if (actor.role !== 'founder') throw notFound();
}

// ── Collections ────────────────────────────────────────────────────────────────

export async function createCollection(actor: Actor, title: string): Promise<{ id: string }> {
  requireFounder(actor);
  const t = (title ?? '').trim();
  if (!t || t.length > 120) throw new CreativeError(400, 'bad_title', 'A collection needs a title of up to 120 characters');
  return transaction(async (tx) => {
    const r = await tx.query<{ id: string }>(`INSERT INTO creative_collections (title, created_by) VALUES ($1, $2) RETURNING id`, [t, actor.memberId]);
    await event(tx, { action: 'collection_created', collectionId: r.rows[0].id, actor: 'member', memberId: actor.memberId });
    return { id: r.rows[0].id };
  });
}

export async function closeCollection(actor: Actor, collectionId: string): Promise<void> {
  requireFounder(actor);
  const r = await query(`UPDATE creative_collections SET closed_at = NOW() WHERE id = $1 AND closed_at IS NULL`, [collectionId]);
  if (r.rowCount) await event({ query }, { action: 'collection_closed', collectionId, actor: 'member', memberId: actor.memberId });
}

/** An owner-only act: assign a member of the Creative Field roles to one collection. */
export async function assignMember(actor: Actor, collectionId: string, memberId: string): Promise<void> {
  requireFounder(actor);
  if (!UUID.test(collectionId) || !UUID.test(memberId)) throw notFound();
  await transaction(async (tx) => {
    await tx.query(
      `INSERT INTO creative_collection_members (collection_id, member_id, added_by) VALUES ($1, $2, $3)
       ON CONFLICT (collection_id, member_id) DO UPDATE SET revoked_at = NULL, added_by = EXCLUDED.added_by, added_at = NOW()`,
      [collectionId, memberId, actor.memberId],
    );
    await event(tx, { action: 'member_assigned', collectionId, actor: 'member', memberId: actor.memberId });
  });
}

export async function revokeMember(actor: Actor, collectionId: string, memberId: string): Promise<void> {
  requireFounder(actor);
  const r = await query(
    `UPDATE creative_collection_members SET revoked_at = NOW() WHERE collection_id = $1 AND member_id = $2 AND revoked_at IS NULL`,
    [collectionId, memberId],
  );
  if (r.rowCount) await event({ query }, { action: 'member_revoked', collectionId, actor: 'member', memberId: actor.memberId });
}

export async function listCollections(actor: Actor) {
  const r = await query<{ id: string; title: string; closed_at: string | null; total: string; preserved: string; waiting: string }>(
    `SELECT c.id, c.title, c.closed_at,
            COUNT(o.id) AS total,
            COUNT(o.id) FILTER (WHERE o.status = 'preserved') AS preserved,
            COUNT(o.id) FILTER (WHERE o.status IN ('uploading','staged')) AS waiting
       FROM creative_collections c
       LEFT JOIN creative_originals o ON o.collection_id = c.id
      WHERE $1 = 'founder' OR EXISTS (
              SELECT 1 FROM creative_collection_members m
               WHERE m.collection_id = c.id AND m.member_id = $2 AND m.revoked_at IS NULL)
      GROUP BY c.id ORDER BY c.created_at DESC`,
    [actor.role, actor.memberId],
  );
  return r.rows.map((x) => ({
    id: x.id,
    title: x.title,
    closed: x.closed_at !== null,
    total: Number(x.total),
    preserved: Number(x.preserved),
    preserving: Number(x.waiting),
  }));
}

export async function collectionDetail(actor: Actor, collectionId: string, now = new Date()) {
  const c = await visibleCollection(actor, collectionId);
  if (!c) throw notFound();
  const r = await query<{ id: string; status: string; created_at: string; mine: boolean; review_kind: string | null; review_live: boolean | null }>(
    `SELECT o.id, o.status, o.created_at, (o.uploaded_by = $2) AS mine,
            rc.kind AS review_kind,
            (rc.original_id IS NOT NULL AND rc.revoked_at IS NULL AND rc.expires_at > $3) AS review_live
       FROM creative_originals o
       LEFT JOIN creative_review_copies rc ON rc.original_id = o.id
      WHERE o.collection_id = $1 AND o.status <> 'purged'
      ORDER BY o.created_at DESC`,
    [collectionId, actor.memberId, now],
  );
  let waitingNotice = 0;
  if (actor.role === 'founder') waitingNotice = await sendWaitingNotices(now);
  return {
    id: c.id,
    title: c.title,
    closed: c.closed_at !== null,
    waitingNotice,
    originals: r.rows.map((o) => ({
      id: o.id,
      // the member sees a state, never a log
      state: o.status === 'preserved' ? 'preserved' : o.status === 'failed' ? 'needs attention' : o.status === 'uploading' ? 'uploading' : 'preserving',
      mine: o.mine,
      review: o.review_kind && o.review_live && c.closed_at === null ? o.review_kind : null,
      createdAt: o.created_at,
    })),
  };
}

// ── Sealed uploads ─────────────────────────────────────────────────────────────

export async function vaultKeyForBrowser() {
  const k = await vaultPublicKey();
  return { publicKey: Buffer.from(k.raw).toString('base64'), keyId: k.keyId, pieceSize: expectedPieceSize() };
}

interface OriginalRow {
  id: string;
  collection_id: string;
  uploaded_by: string;
  sealed_header: SealedHeader;
  piece_size: number;
  piece_count: number;
  status: string;
  manifest_received: boolean;
}

async function originalRow(id: string): Promise<OriginalRow | null> {
  if (!ID32.test(id)) return null;
  const r = await query<OriginalRow>(
    `SELECT id, collection_id, uploaded_by, sealed_header, piece_size, piece_count, status, manifest_received
       FROM creative_originals WHERE id = $1`,
    [id],
  );
  return r.rows[0] ?? null;
}

/** The uploader's own upload, still in a collection they can add to. */
async function ownUpload(actor: Actor, id: string): Promise<OriginalRow> {
  const o = await originalRow(id);
  if (!o || o.uploaded_by !== actor.memberId) throw notFound();
  const c = await visibleCollection(actor, o.collection_id);
  if (!c || c.closed_at) throw notFound();
  return o;
}

export async function startUpload(actor: Actor, collectionId: string, headerJson: string, people: string, now = new Date()) {
  let h: SealedHeader;
  try {
    h = parseHeader(headerJson);
  } catch (e) {
    throw new CreativeError(400, 'bad_header', e instanceof SealIntegrityError ? e.message : 'malformed header');
  }
  const vault = await vaultPublicKey();
  if (h.vaultKeyId !== vault.keyId) throw new CreativeError(400, 'wrong_vault', 'Sealed to a different vault key');
  if (h.pieceSize !== expectedPieceSize()) throw new CreativeError(400, 'bad_layout', 'Unexpected piece size');
  if (h.pieceCount > MAX_PIECES) throw new CreativeError(413, 'too_large', 'This file is larger than Creative Collections accepts');
  if (people !== 'none' && people !== 'consented') throw new CreativeError(400, 'people', 'Say whether anyone identifiable appears');
  const c = await visibleCollection(actor, collectionId);
  if (!c || c.closed_at) throw notFound();
  await purgeAbandoned(now);

  const header = { v: h.v, alg: h.alg, id: h.id, vaultKeyId: h.vaultKeyId, eph: h.eph, salt: h.salt, pieceSize: h.pieceSize, pieceCount: h.pieceCount };
  const inserted = await query<{ id: string }>(
    `INSERT INTO creative_originals (id, collection_id, uploaded_by, sealed_header, vault_key_id, piece_size, piece_count, people)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8) ON CONFLICT (id) DO NOTHING RETURNING id`,
    [h.id, collectionId, actor.memberId, JSON.stringify(header), h.vaultKeyId, h.pieceSize, h.pieceCount, people],
  );
  if (!inserted.rowCount) {
    // A resumed upload may start again; anything else with this id is a conflict.
    const o = await originalRow(h.id);
    // jsonb reorders keys, so compare field by field.
    const stored = (o?.sealed_header ?? {}) as Record<string, unknown>;
    const sameHeader = (Object.keys(header) as (keyof typeof header)[]).every((k) => stored[k] === header[k]) && Object.keys(stored).length === Object.keys(header).length;
    const same = o && o.uploaded_by === actor.memberId && o.collection_id === collectionId && sameHeader;
    if (!same) throw new CreativeError(409, 'conflict', 'This upload already exists');
    return uploadStatus(actor, h.id);
  }
  await fs.mkdir(stagingDir(h.id), { recursive: true, mode: 0o700 });
  await event({ query }, { action: 'upload_started', originalId: h.id, collectionId, actor: 'member', memberId: actor.memberId, detail: { pieceCount: h.pieceCount } });
  return uploadStatus(actor, h.id);
}

export async function putPiece(actor: Actor, id: string, index: number, bytes: Uint8Array) {
  const o = await ownUpload(actor, id);
  if (o.status !== 'uploading') throw new CreativeError(409, 'not_uploading', 'This upload is already complete');
  if (!Number.isInteger(index) || index < 0 || index >= o.piece_count) throw notFound();
  const full = o.piece_size + GCM_TAG_BYTES;
  const last = index === o.piece_count - 1;
  if (last ? bytes.length < GCM_TAG_BYTES || bytes.length > full : bytes.length !== full) {
    throw new CreativeError(400, 'bad_piece', 'This piece has the wrong length');
  }
  // Defence in depth for D1: an open media file is refused even if a client skipped sealing.
  if (headSignature(Buffer.from(bytes.subarray(0, 16)))) throw new CreativeError(400, 'not_sealed', 'Pieces must be sealed before upload');
  await writeOnce(path.join(stagingDir(id), pieceName(index)), bytes);
  await query(
    `INSERT INTO creative_upload_pieces (original_id, piece_index, byte_size, sealed_sha256) VALUES ($1, $2, $3, $4)
     ON CONFLICT (original_id, piece_index) DO NOTHING`,
    [id, index, bytes.length, sha256(bytes)],
  );
  return { received: index };
}

export async function putManifest(actor: Actor, id: string, bytes: Uint8Array) {
  const o = await ownUpload(actor, id);
  if (o.status !== 'uploading') throw new CreativeError(409, 'not_uploading', 'This upload is already complete');
  if (bytes.length <= GCM_TAG_BYTES || bytes.length > MAX_MANIFEST_BYTES) throw new CreativeError(400, 'bad_manifest', 'Malformed manifest');
  if (bytes[0] === 0x7b /* "{" */ && Buffer.from(bytes).toString('utf8').includes('"sha256"')) {
    throw new CreativeError(400, 'not_sealed', 'The manifest must be sealed before upload');
  }
  await writeOnce(path.join(stagingDir(id), 'manifest.sealed'), bytes);
  await query(`UPDATE creative_originals SET manifest_received = TRUE WHERE id = $1`, [id]);
  return { manifest: true };
}

export async function uploadStatus(actor: Actor, id: string) {
  const o = await originalRow(id);
  if (!o || o.uploaded_by !== actor.memberId) throw notFound();
  const r = await query<{ piece_index: number }>(`SELECT piece_index FROM creative_upload_pieces WHERE original_id = $1`, [id]);
  const have = new Set(r.rows.map((x) => x.piece_index));
  const missing: number[] = [];
  for (let i = 0; i < o.piece_count; i++) if (!have.has(i)) missing.push(i);
  return { id, status: o.status, pieceCount: o.piece_count, missing, manifest: o.manifest_received };
}

export async function finishUpload(actor: Actor, id: string) {
  const o = await ownUpload(actor, id);
  if (o.status !== 'uploading') return uploadStatus(actor, id);
  const s = await uploadStatus(actor, id);
  if (s.missing.length || !s.manifest) throw new CreativeError(409, 'incomplete', 'Some pieces have not arrived yet');
  for (let i = 0; i < o.piece_count; i++) await fs.access(path.join(stagingDir(id), pieceName(i)));
  await transaction(async (tx) => {
    const u = await tx.query(`UPDATE creative_originals SET status = 'staged', staged_at = NOW() WHERE id = $1 AND status = 'uploading'`, [id]);
    if (!u.rowCount) return;
    await tx.query(`INSERT INTO creative_custody_jobs (original_id) VALUES ($1) ON CONFLICT DO NOTHING`, [id]);
    await event(tx, { action: 'upload_staged', originalId: id, collectionId: o.collection_id, actor: 'member', memberId: actor.memberId, detail: { pieceCount: o.piece_count } });
  });
  return uploadStatus(actor, id);
}

/** Uploads left unfinished for 24 hours: their pieces are deleted and the row says so. */
export async function purgeAbandoned(now = new Date()): Promise<string[]> {
  const r = await query<{ id: string }>(
    `UPDATE creative_originals SET status = 'purged'
      WHERE status = 'uploading' AND created_at < $1 RETURNING id`,
    [new Date(now.getTime() - ABANDONED_UPLOAD_MS)],
  );
  for (const { id } of r.rows) {
    await fs.rm(stagingDir(id), { recursive: true, force: true });
    await event({ query }, { action: 'upload_purged', originalId: id, actor: 'system' });
  }
  return r.rows.map((x) => x.id);
}

/** One quiet notice for anything waiting on the vault for 48 hours. Returns how many wait. */
export async function sendWaitingNotices(now = new Date()): Promise<number> {
  const r = await query<{ original_id: string }>(
    `UPDATE creative_custody_jobs j SET notice_sent_at = $2
       FROM creative_originals o
      WHERE o.id = j.original_id AND j.state IN ('pending','claimed') AND j.notice_sent_at IS NULL AND o.staged_at < $1
      RETURNING j.original_id`,
    [new Date(now.getTime() - NOTICE_AFTER_MS), now],
  );
  for (const { original_id } of r.rows) await event({ query }, { action: 'waiting_notice', originalId: original_id, actor: 'system' });
  const w = await query<{ n: string }>(
    `SELECT COUNT(*) AS n FROM creative_custody_jobs j JOIN creative_originals o ON o.id = j.original_id
      WHERE j.state IN ('pending','claimed') AND o.staged_at < $1`,
    [new Date(now.getTime() - NOTICE_AFTER_MS)],
  );
  return Number(w.rows[0].n);
}

// ── Worker (pull-only, scoped token, leases) ───────────────────────────────────

export async function createWorkerToken(actor: Actor, label: string): Promise<{ token: string; id: string }> {
  requireFounder(actor);
  const token = `cw_${randomBytes(32).toString('hex')}`;
  const r = await query<{ id: string }>(
    `INSERT INTO creative_worker_tokens (token_sha256, label, created_by) VALUES ($1, $2, $3) RETURNING id`,
    [sha256(Buffer.from(token)), label, actor.memberId],
  );
  await event({ query }, { action: 'worker_token_created', actor: 'member', memberId: actor.memberId });
  return { token, id: r.rows[0].id };
}

export async function revokeWorkerToken(actor: Actor, id: string): Promise<void> {
  requireFounder(actor);
  await query(`UPDATE creative_worker_tokens SET revoked_at = NOW() WHERE id = $1 AND revoked_at IS NULL`, [id]);
  await event({ query }, { action: 'worker_token_revoked', actor: 'member', memberId: actor.memberId });
}

export async function workerForToken(token: string | null): Promise<{ tokenId: string } | null> {
  if (!token || !/^cw_[0-9a-f]{64}$/.test(token)) return null;
  const r = await query<{ id: string }>(
    `SELECT id FROM creative_worker_tokens WHERE token_sha256 = $1 AND revoked_at IS NULL`,
    [sha256(Buffer.from(token))],
  );
  return r.rows[0] ? { tokenId: r.rows[0].id } : null;
}

export interface Claim {
  id: string;
  header: SealedHeader;
  lease: string;
  leaseExpiresAt: string;
}

/** Claim the oldest waiting job, or one whose lease ran out. Two workers never hold the same job. */
export async function claimJob(tokenId: string, now = new Date()): Promise<Claim | null> {
  return transaction(async (tx) => {
    const r = await tx.query<{ original_id: string; sealed_header: SealedHeader; attempts: number }>(
      `SELECT j.original_id, o.sealed_header, j.attempts
         FROM creative_custody_jobs j JOIN creative_originals o ON o.id = j.original_id
        WHERE o.status = 'staged' AND (j.state = 'pending' OR (j.state = 'claimed' AND j.lease_expires_at < $1))
        ORDER BY j.created_at LIMIT 1 FOR UPDATE OF j SKIP LOCKED`,
      [now],
    );
    const job = r.rows[0];
    if (!job) return null;
    const lease = randomBytes(32).toString('hex');
    const expires = new Date(now.getTime() + LEASE_MS);
    await tx.query(
      `UPDATE creative_custody_jobs SET state = 'claimed', lease_sha256 = $2, lease_expires_at = $3, attempts = attempts + 1, updated_at = $4
        WHERE original_id = $1`,
      [job.original_id, sha256(Buffer.from(lease)), expires, now],
    );
    await event(tx, { action: 'job_claimed', originalId: job.original_id, actor: 'worker', workerTokenId: tokenId, detail: { attempt: job.attempts + 1 } });
    return { id: job.original_id, header: job.sealed_header, lease, leaseExpiresAt: expires.toISOString() };
  });
}

async function requireLease(id: string, lease: string | null, states: string[], now = new Date()): Promise<OriginalRow> {
  if (!ID32.test(id) || !lease || !/^[0-9a-f]{64}$/.test(lease)) throw new CreativeError(403, 'lease', 'No valid lease');
  const r = await query<{ state: string; lease_sha256: string | null; lease_expires_at: string | null }>(
    `SELECT state, lease_sha256, lease_expires_at FROM creative_custody_jobs WHERE original_id = $1`,
    [id],
  );
  const j = r.rows[0];
  if (!j || !states.includes(j.state) || j.lease_sha256 !== sha256(Buffer.from(lease)) || !j.lease_expires_at || new Date(j.lease_expires_at) <= now) {
    throw new CreativeError(403, 'lease', 'No valid lease');
  }
  const o = await originalRow(id);
  if (!o) throw notFound();
  return o;
}

export async function readSealed(id: string, lease: string | null, part: number | 'manifest'): Promise<Buffer> {
  const o = await requireLease(id, lease, ['claimed']);
  if (part !== 'manifest' && (!Number.isInteger(part) || part < 0 || part >= o.piece_count)) throw notFound();
  try {
    return await fs.readFile(path.join(stagingDir(id), part === 'manifest' ? 'manifest.sealed' : pieceName(part)));
  } catch {
    throw notFound();
  }
}

export async function recordStep(id: string, lease: string | null, tokenId: string, step: string, bytes?: number) {
  if (step !== 'vault_written' && step !== 'backup_written') throw new CreativeError(400, 'step', 'Unknown step');
  const o = await requireLease(id, lease, ['claimed']);
  await event({ query }, { action: step, originalId: id, collectionId: o.collection_id, actor: 'worker', workerTokenId: tokenId, detail: Number.isInteger(bytes) ? { bytes: bytes! } : {} });
}

export interface CustodyProof {
  sha256: string;
  vaultSha256: string;
  backupSha256: string;
  bytes: number;
}

/**
 * The only path to 'preserved': both copies read back with the fingerprint sealed at upload.
 * Staging is deleted after the record commits. Repeating the same report is harmless.
 */
export async function confirmCustody(id: string, lease: string | null, tokenId: string, p: CustodyProof) {
  if (!p || ![p.sha256, p.vaultSha256, p.backupSha256].every((h) => typeof h === 'string' && HEX64.test(h))) {
    throw new CreativeError(400, 'proof', 'Fingerprints missing');
  }
  if (p.vaultSha256 !== p.sha256 || p.backupSha256 !== p.sha256) {
    throw new CreativeError(409, 'mismatch', 'The vault and backup fingerprints do not match the sealed fingerprint');
  }
  if (!Number.isInteger(p.bytes) || p.bytes < 0) throw new CreativeError(400, 'proof', 'Size missing');
  const o = await requireLease(id, lease, ['claimed', 'done']);
  if (o.status === 'preserved') {
    const prior = await query<{ sha: string }>(
      `SELECT detail->>'sha256' AS sha FROM creative_events WHERE original_id = $1 AND action = 'custody_verified' ORDER BY id DESC LIMIT 1`,
      [id],
    );
    if (prior.rows[0]?.sha !== p.sha256) throw new CreativeError(409, 'mismatch', 'Already preserved with a different fingerprint');
    return { status: 'preserved' as const };
  }
  if (o.status !== 'staged') throw new CreativeError(409, 'state', `Cannot preserve an original that is ${o.status}`);
  await transaction(async (tx) => {
    await tx.query(`UPDATE creative_originals SET status = 'preserved', preserved_at = NOW() WHERE id = $1 AND status = 'staged'`, [id]);
    await tx.query(`UPDATE creative_custody_jobs SET state = 'done', updated_at = NOW() WHERE original_id = $1`, [id]);
    await event(tx, { action: 'custody_verified', originalId: id, collectionId: o.collection_id, actor: 'worker', workerTokenId: tokenId, detail: { sha256: p.sha256, bytes: p.bytes } });
    await event(tx, { action: 'preserved', originalId: id, collectionId: o.collection_id, actor: 'worker', workerTokenId: tokenId });
  });
  await fs.rm(stagingDir(id), { recursive: true, force: true });
  return { status: 'preserved' as const };
}

export async function reportFailure(id: string, lease: string | null, tokenId: string, where: string) {
  if (!['staging', 'vault', 'backup'].includes(where)) throw new CreativeError(400, 'where', 'Unknown failure site');
  const o = await requireLease(id, lease, ['claimed']);
  await transaction(async (tx) => {
    await tx.query(`UPDATE creative_custody_jobs SET state = 'failed', lease_sha256 = NULL, lease_expires_at = NULL, updated_at = NOW() WHERE original_id = $1`, [id]);
    // corrupt ciphertext cannot recover; a vault or backup problem is fixed on the Mac and requeued
    if (where === 'staging') await tx.query(`UPDATE creative_originals SET status = 'failed' WHERE id = $1 AND status = 'staged'`, [id]);
    await event(tx, { action: 'integrity_failed', originalId: id, collectionId: o.collection_id, actor: 'worker', workerTokenId: tokenId, detail: { where } });
  });
}

/** Give a job back: the worker is waiting (pieces missing) or refused (gate, drives). */
export async function releaseJob(id: string, lease: string | null, tokenId: string, reason: string) {
  if (reason !== 'waiting' && reason !== 'refused') throw new CreativeError(400, 'reason', 'Unknown reason');
  await requireLease(id, lease, ['claimed']);
  await query(`UPDATE creative_custody_jobs SET state = 'pending', lease_sha256 = NULL, lease_expires_at = NULL, updated_at = NOW() WHERE original_id = $1`, [id]);
  await event({ query }, { action: 'job_released', originalId: id, actor: 'worker', workerTokenId: tokenId, detail: { reason } });
}

/** Founder: put a failed vault/backup job back in the queue once the Mac is repaired. */
export async function requeueJob(actor: Actor, id: string) {
  requireFounder(actor);
  await query(`UPDATE creative_custody_jobs SET state = 'pending', updated_at = NOW() WHERE original_id = $1 AND state = 'failed'`, [id]);
}

// ── Review copies (D2) ─────────────────────────────────────────────────────────

function reviewFile(id: string): string {
  if (!ID32.test(id)) throw notFound();
  return path.join(path.resolve(reviewRoot()), `${id}.review`);
}

/** The worker sends a rendered copy after custody; production seals it with its own key. */
export async function storeReviewCopy(id: string, lease: string | null, tokenId: string, kind: string, bytes: Uint8Array, now = new Date()) {
  if (kind !== 'image' && kind !== 'video') throw new CreativeError(400, 'kind', 'Unknown kind');
  if (bytes.length === 0 || bytes.length > MAX_REVIEW_BYTES) throw new CreativeError(413, 'size', 'Review copy too large');
  const sig = headSignature(Buffer.from(bytes.subarray(0, 16)));
  if (kind === 'image' ? sig !== 'JPEG' : sig !== 'ISO media (MOV/MP4/HEIC)') throw new CreativeError(400, 'format', 'Unexpected review format');
  const o = await requireLease(id, lease, ['done']);
  if (o.status !== 'preserved') throw new CreativeError(409, 'state', 'Review copies follow custody');
  const existing = await query<{ revoked_at: string | null }>(`SELECT revoked_at FROM creative_review_copies WHERE original_id = $1`, [id]);
  if (existing.rows[0]?.revoked_at) throw new CreativeError(409, 'revoked', 'This review copy was revoked');
  const key = await reviewKey();
  const expiresAt = new Date(now.getTime() + REVIEW_TTL_MS);
  const { body } = await sealReviewBuffer(bytes, { id, kind, expiresAt }, key);
  const file = reviewFile(id);
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.tmp-${randomBytes(6).toString('hex')}`;
  await fs.writeFile(tmp, body, { mode: 0o600 });
  await fs.rename(tmp, file);
  await query(
    `INSERT INTO creative_review_copies (original_id, kind, key_id, byte_size, expires_at) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (original_id) DO UPDATE SET kind = EXCLUDED.kind, key_id = EXCLUDED.key_id, byte_size = EXCLUDED.byte_size,
       expires_at = EXCLUDED.expires_at, stored_at = NOW()`,
    [id, kind, key.keyId, body.length, expiresAt],
  );
  await event({ query }, { action: 'review_stored', originalId: id, collectionId: o.collection_id, actor: 'worker', workerTokenId: tokenId, detail: { kind, bytes: bytes.length } });
}

/** Authenticated, uncached; refused once the collection closes, the copy expires or is revoked, or access ends. */
export async function openReview(actor: Actor, id: string, now = new Date()): Promise<{ type: string; bytes: Uint8Array }> {
  const o = await originalRow(id);
  if (!o) throw notFound();
  const c = await visibleCollection(actor, o.collection_id);
  if (!c || c.closed_at) throw notFound();
  const r = await query<{ revoked_at: string | null; expires_at: string }>(
    `SELECT revoked_at, expires_at FROM creative_review_copies WHERE original_id = $1`,
    [id],
  );
  const row = r.rows[0];
  if (!row || row.revoked_at || new Date(row.expires_at) <= now) throw notFound();
  let opened;
  try {
    opened = await openReviewBuffer(await fs.readFile(reviewFile(id)), await reviewKey(), { now });
  } catch (e) {
    if (e instanceof ReviewRefused) throw notFound();
    throw e;
  }
  await event({ query }, { action: 'review_viewed', originalId: id, collectionId: o.collection_id, actor: 'member', memberId: actor.memberId });
  return { type: opened.header.type, bytes: opened.bytes };
}

export async function revokeReview(actor: Actor, id: string) {
  requireFounder(actor);
  const r = await query(`UPDATE creative_review_copies SET revoked_at = NOW() WHERE original_id = $1 AND revoked_at IS NULL`, [id]);
  if (r.rowCount) {
    await fs.rm(reviewFile(id), { force: true });
    await event({ query }, { action: 'review_revoked', originalId: id, actor: 'member', memberId: actor.memberId });
  }
}
