/**
 * Protected review copies (#2417 slices 2B/2C; ruling D2).
 *
 * Made on the Mac from the vault original: review size (≤ 1600 px), all metadata removed,
 * silent for video. Sealed with an application review key (AES-256-GCM) into a small
 * container that names its own expiry. Opening refuses a copy that has expired, that has
 * been revoked, or whose bytes or header were changed.
 *
 * Slice 2C: the Mac renders the copy (renderReviewCopy) and sends it to production over its
 * authenticated worker channel; production seals it with its own review key on receipt
 * (sealReviewBuffer), so that key never leaves production and the Mac never holds it.
 *
 * D2's honest limit stands: on production's unencrypted disk the app key sits on that same
 * disk, so this protects copies in backups and stray files, not against someone holding the
 * disk.
 *
 * The open intermediate from FFmpeg is written to tmpDir (pass a folder on the encrypted vault
 * or internal volume) and removed before the function returns, whatever happens.
 */
import { execFile } from 'child_process';
import { promises as fs } from 'fs';
import path from 'path';
import { promisify } from 'util';

import { fromBase64, toBase64 } from './seal';

const run = promisify(execFile);
const MAGIC = Buffer.from('SLRV1\n');
const MAX_EDGE = 1600;

export interface ReviewHeader {
  id: string;
  keyId: string;
  kind: 'image' | 'video';
  type: 'image/jpeg' | 'video/mp4';
  expiresAt: string;
  iv: string;
}

export interface ReviewKey {
  key: CryptoKey;
  keyId: string;
}

export async function generateReviewKey(keyId: string): Promise<ReviewKey> {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return { key, keyId };
}

/** Production: the review key from 32 raw bytes held outside the repository. */
export async function importReviewKey(raw: Uint8Array, keyId: string): Promise<ReviewKey> {
  if (raw.length !== 32) throw new Error('review key must be 32 bytes');
  const key = await crypto.subtle.importKey('raw', raw.slice().buffer as ArrayBuffer, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  return { key, keyId };
}

export class ReviewRefused extends Error {
  constructor(public readonly reason: 'expired' | 'revoked' | 'tampered' | 'wrong-key') {
    super(`review copy refused: ${reason}`);
    this.name = 'ReviewRefused';
  }
}

/** Render a review-size, metadata-free, silent copy of a vault original. Mac only. */
export async function renderReviewCopy(opts: {
  vaultPath: string;
  mediaType: string;
  tmpDir: string;
  ffmpeg?: string;
}): Promise<{ kind: 'image' | 'video'; bytes: Buffer }> {
  const video = opts.mediaType.startsWith('video/');
  const ffmpeg = opts.ffmpeg ?? 'ffmpeg';
  await fs.mkdir(opts.tmpDir, { recursive: true });
  const work = await fs.mkdtemp(path.join(opts.tmpDir, 'review-'));
  try {
    const out = path.join(work, video ? 'preview.mp4' : 'preview.jpg');
    const scale = `scale='min(${MAX_EDGE},iw)':'min(${MAX_EDGE},ih)':force_original_aspect_ratio=decrease`;
    const args = video
      ? ['-v', 'error', '-y', '-i', opts.vaultPath, '-an', '-map_metadata', '-1', '-map_chapters', '-1', '-vf', `${scale},scale=trunc(iw/2)*2:trunc(ih/2)*2`,
         '-c:v', 'libx264', '-crf', '24', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out]
      : ['-v', 'error', '-y', '-i', opts.vaultPath, '-map_metadata', '-1', '-vf', scale, '-frames:v', '1', '-q:v', '3', out];
    await run(ffmpeg, args);
    return { kind: video ? 'video' : 'image', bytes: await fs.readFile(out) };
  } finally {
    await fs.rm(work, { recursive: true, force: true });
  }
}

export async function sealReviewBuffer(
  plain: Uint8Array,
  meta: { id: string; kind: 'image' | 'video'; expiresAt: Date },
  reviewKey: ReviewKey,
): Promise<{ body: Buffer; header: ReviewHeader }> {
  const ivb = crypto.getRandomValues(new Uint8Array(12));
  const header: ReviewHeader = {
    id: meta.id,
    keyId: reviewKey.keyId,
    kind: meta.kind,
    type: meta.kind === 'video' ? 'video/mp4' : 'image/jpeg',
    expiresAt: meta.expiresAt.toISOString(),
    iv: toBase64(ivb),
  };
  const hjson = Buffer.from(JSON.stringify(header));
  const ct = Buffer.from(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ivb, additionalData: hjson }, reviewKey.key, Buffer.from(plain)),
  );
  const len = Buffer.alloc(4);
  len.writeUInt32BE(hjson.length);
  return { body: Buffer.concat([MAGIC, len, hjson, ct]), header };
}

export async function openReviewBuffer(
  b: Buffer,
  reviewKey: ReviewKey,
  ctx: { now: Date; revoked?: ReadonlySet<string> },
): Promise<{ header: ReviewHeader; bytes: Uint8Array }> {
  if (b.length < MAGIC.length + 4 || !b.subarray(0, MAGIC.length).equals(MAGIC)) throw new ReviewRefused('tampered');
  const hlen = b.readUInt32BE(MAGIC.length);
  const hjson = b.subarray(MAGIC.length + 4, MAGIC.length + 4 + hlen);
  let header: ReviewHeader;
  try {
    header = JSON.parse(hjson.toString('utf8'));
  } catch {
    throw new ReviewRefused('tampered');
  }
  if (header.keyId !== reviewKey.keyId) throw new ReviewRefused('wrong-key');
  if (ctx.revoked?.has(header.id)) throw new ReviewRefused('revoked');
  const expires = Date.parse(header.expiresAt);
  if (!Number.isFinite(expires) || ctx.now.getTime() >= expires) throw new ReviewRefused('expired');
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(fromBase64(header.iv)), additionalData: new Uint8Array(hjson) },
      reviewKey.key,
      new Uint8Array(b.subarray(MAGIC.length + 4 + hlen)),
    );
    return { header, bytes: new Uint8Array(plain) };
  } catch {
    throw new ReviewRefused('tampered');
  }
}

/** Slice 2B shape: render and seal on the same machine, into reviewDir. */
export async function prepareReviewCopy(opts: {
  id: string;
  vaultPath: string;
  mediaType: string;
  reviewDir: string;
  tmpDir: string;
  reviewKey: ReviewKey;
  expiresAt: Date;
  ffmpeg?: string;
}): Promise<{ file: string; header: ReviewHeader; bytes: number }> {
  const r = await renderReviewCopy(opts);
  const { body, header } = await sealReviewBuffer(r.bytes, { id: opts.id, kind: r.kind, expiresAt: opts.expiresAt }, opts.reviewKey);
  await fs.mkdir(opts.reviewDir, { recursive: true });
  const file = path.join(opts.reviewDir, `${opts.id}.review`);
  await fs.writeFile(file, body, { mode: 0o600 });
  return { file, header, bytes: body.length };
}

export async function openReviewCopy(
  file: string,
  reviewKey: ReviewKey,
  ctx: { now: Date; revoked?: ReadonlySet<string> },
): Promise<{ header: ReviewHeader; bytes: Uint8Array }> {
  return openReviewBuffer(await fs.readFile(file), reviewKey, ctx);
}
