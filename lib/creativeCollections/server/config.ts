/**
 * Creative Collections server configuration (#2417 slice 2C). Production side only.
 *
 * Off by default: every route answers 404 unless CREATIVE_COLLECTIONS_ENABLED=1. Turning it on
 * is a separately authorized act (slice 2C-2), as is configuring the keys below.
 *
 *   CREATIVE_VAULT_PUBLIC_KEY  base64, the vault's raw X25519 public key (the private key never
 *                              leaves the Mac Studio). Browsers seal originals to it.
 *   CREATIVE_REVIEW_KEY        base64, 32 bytes. Seals review copies at rest (D2). Held outside
 *                              the repository.
 *   CREATIVE_STAGING_PATH      sealed pieces in passage. Outside the media volume, so the nightly
 *                              mirror never copies it (and it is ciphertext if it did).
 *   CREATIVE_REVIEW_PATH       sealed review copies.
 */
import { createHash } from 'crypto';

import { DEFAULT_PIECE_SIZE, fromBase64, vaultKeyIdFor } from '../seal';
import { importReviewKey, type ReviewKey } from '../reviewCopy';

export const MAX_PIECES = 5120; // 20 GiB at 4 MiB pieces
export const MAX_MANIFEST_BYTES = 8192;
export const MAX_REVIEW_BYTES = 64 * 1024 * 1024;
export const REVIEW_TTL_MS = 30 * 24 * 3600_000;
export const LEASE_MS = 15 * 60_000;
export const ABANDONED_UPLOAD_MS = 24 * 3600_000;
export const NOTICE_AFTER_MS = 48 * 3600_000;
export const GCM_TAG_BYTES = 16;

export function creativeCollectionsEnabled(): boolean {
  return process.env.CREATIVE_COLLECTIONS_ENABLED === '1';
}

export function stagingRoot(): string {
  return process.env.CREATIVE_STAGING_PATH || '/app/data/creative-staging';
}

export function reviewRoot(): string {
  return process.env.CREATIVE_REVIEW_PATH || '/app/data/creative-review';
}

/** 4 MiB in real use. Tests may set a smaller piece size; it must still be ≥ 1 KiB. */
export function expectedPieceSize(): number {
  const n = Number(process.env.CREATIVE_PIECE_SIZE);
  return Number.isInteger(n) && n >= 1024 ? n : DEFAULT_PIECE_SIZE;
}

export class NotConfigured extends Error {}

export async function vaultPublicKey(): Promise<{ raw: Uint8Array; keyId: string }> {
  const b64 = process.env.CREATIVE_VAULT_PUBLIC_KEY;
  if (!b64) throw new NotConfigured('vault public key not configured');
  const raw = fromBase64(b64);
  if (raw.length !== 32) throw new NotConfigured('vault public key must be 32 bytes');
  return { raw, keyId: await vaultKeyIdFor(raw) };
}

let reviewKeyCache: { b64: string; key: ReviewKey } | null = null;
export async function reviewKey(): Promise<ReviewKey> {
  const b64 = process.env.CREATIVE_REVIEW_KEY;
  if (!b64) throw new NotConfigured('review key not configured');
  if (reviewKeyCache?.b64 === b64) return reviewKeyCache.key;
  const raw = fromBase64(b64);
  const keyId = createHash('sha256').update(raw).digest('hex').slice(0, 16);
  const key = await importReviewKey(raw, keyId);
  reviewKeyCache = { b64, key };
  return key;
}
