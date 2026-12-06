/**
 * Creative Collections sealing format, v1 (Soullab/Sovereign#2417, slice 2B; ruling D1).
 *
 * An original is sealed in the artist's browser to the vault's X25519 public key before it
 * leaves their machine. Production stores only what this module emits and holds no key
 * that opens it. This file uses WebCrypto only (no Node imports), so the same code runs in
 * the browser (slice 2C) and in the Mac Studio worker.
 *
 *   key      = HKDF-SHA256( X25519(ephemeral, vault), salt, info = label | eph | vault )
 *   piece i  = AES-256-GCM(key, iv = [0,0,0,0 | u64 i], aad = "…|id|i|count|final")
 *   manifest = AES-256-GCM(key, iv = [0,0,0,1 | u64 0], aad = "…|id|manifest|count")
 *
 * - Each original gets a fresh ephemeral key pair, so a counter IV never repeats under a key.
 * - The piece index, piece count and final flag are bound into every tag: a piece cannot be
 *   reordered, dropped, duplicated or truncated without failing authentication.
 * - The filename, type, exact size, date and plaintext SHA-256 travel only inside the sealed
 *   manifest. The public header carries a random ID, the piece layout and the vault key ID.
 * - Resumable: a SealContext (its AES key is a non-extractable CryptoKey, which the browser
 *   can keep in IndexedDB) can seal any missing piece again later.
 */
import { Sha256, toHex } from './sha256';

export const SEAL_VERSION = 1 as const;
export const SEAL_ALG = 'X25519-HKDF-SHA256-AES256GCM' as const;
export const DEFAULT_PIECE_SIZE = 4 * 1024 * 1024;
const LABEL = 'soullab-creative-seal/v1';
const GCM_TAG_BYTES = 16;

export class SealIntegrityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SealIntegrityError';
  }
}

export interface SealedHeader {
  v: typeof SEAL_VERSION;
  alg: typeof SEAL_ALG;
  id: string;
  vaultKeyId: string;
  eph: string; // base64 raw X25519 public key
  salt: string; // base64, 32 bytes
  pieceSize: number;
  pieceCount: number;
}

/** Travels only inside the sealed manifest. */
export interface OriginalManifest {
  name: string;
  type: string;
  bytes: number;
  lastModified: number | null;
  sha256: string;
}

/** A readable original: a browser File/Blob (see blobSource) or a Node file (see the worker tests). */
export interface SourceFile {
  name: string;
  type: string;
  size: number;
  lastModified?: number | null;
  read(offset: number, length: number): Promise<Uint8Array>;
}

export interface VaultKeyPair {
  publicKeyRaw: Uint8Array;
  privateKey: CryptoKey;
  keyId: string;
}

export interface SealContext {
  header: SealedHeader;
  key: CryptoKey;
}

function subtle(): SubtleCrypto {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error('WebCrypto is not available: sealing needs a modern browser or Node 20+');
  return s;
}

function randomBytes(n: number): Uint8Array {
  const b = new Uint8Array(n);
  globalThis.crypto.getRandomValues(b);
  return b;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

export function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s);
}

export function fromBase64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** WebCrypto wants an ArrayBuffer-backed view; copy so a shared or offset view is never misread. */
function buf(b: Uint8Array): ArrayBuffer {
  return b.slice().buffer as ArrayBuffer;
}

async function sha256Bytes(b: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await subtle().digest('SHA-256', buf(b)));
}

export async function vaultKeyIdFor(publicKeyRaw: Uint8Array): Promise<string> {
  return toHex((await sha256Bytes(publicKeyRaw)).subarray(0, 8));
}

export async function generateVaultKeyPair(): Promise<VaultKeyPair> {
  const kp = (await subtle().generateKey({ name: 'X25519' }, true, ['deriveBits'])) as CryptoKeyPair;
  const publicKeyRaw = new Uint8Array(await subtle().exportKey('raw', kp.publicKey));
  return { publicKeyRaw, privateKey: kp.privateKey, keyId: await vaultKeyIdFor(publicKeyRaw) };
}

export async function exportVaultPrivateKey(privateKey: CryptoKey): Promise<Uint8Array> {
  return new Uint8Array(await subtle().exportKey('pkcs8', privateKey));
}

export async function importVaultPrivateKey(pkcs8: Uint8Array): Promise<CryptoKey> {
  return subtle().importKey('pkcs8', buf(pkcs8), { name: 'X25519' }, false, ['deriveBits']);
}

async function deriveKey(
  privateKey: CryptoKey,
  peerPublicRaw: Uint8Array,
  ephRaw: Uint8Array,
  vaultRaw: Uint8Array,
  salt: Uint8Array,
): Promise<CryptoKey> {
  const peer = await subtle().importKey('raw', buf(peerPublicRaw), { name: 'X25519' }, false, []);
  const shared = new Uint8Array(
    await subtle().deriveBits({ name: 'X25519', public: peer } as unknown as AlgorithmIdentifier, privateKey, 256),
  );
  if (shared.every((x) => x === 0)) throw new SealIntegrityError('degenerate X25519 shared secret');
  const ikm = await subtle().importKey('raw', buf(shared), 'HKDF', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: buf(salt), info: buf(concat(enc.encode(LABEL), ephRaw, vaultRaw)) },
    ikm,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

function iv(kind: 0 | 1, index: number): ArrayBuffer {
  const b = new Uint8Array(12);
  const dv = new DataView(b.buffer);
  dv.setUint32(0, kind);
  dv.setUint32(4, Math.floor(index / 0x100000000));
  dv.setUint32(8, index >>> 0);
  return b.buffer;
}

function pieceAad(h: SealedHeader, index: number): ArrayBuffer {
  const final = index === h.pieceCount - 1 ? 1 : 0;
  return buf(enc.encode(`${LABEL}|${h.id}|${index}|${h.pieceCount}|${final}`));
}

function manifestAad(h: SealedHeader): ArrayBuffer {
  return buf(enc.encode(`${LABEL}|${h.id}|manifest|${h.pieceCount}`));
}

export function pieceCountFor(size: number, pieceSize: number): number {
  return Math.max(1, Math.ceil(size / pieceSize));
}

export async function createSealContext(
  vaultPublicKeyRaw: Uint8Array,
  size: number,
  opts: { pieceSize?: number; id?: string } = {},
): Promise<SealContext> {
  const pieceSize = opts.pieceSize ?? DEFAULT_PIECE_SIZE;
  if (!Number.isInteger(pieceSize) || pieceSize < 1024) throw new Error('pieceSize must be an integer ≥ 1024');
  const eph = (await subtle().generateKey({ name: 'X25519' }, true, ['deriveBits'])) as CryptoKeyPair;
  const ephRaw = new Uint8Array(await subtle().exportKey('raw', eph.publicKey));
  const salt = randomBytes(32);
  const header: SealedHeader = {
    v: SEAL_VERSION,
    alg: SEAL_ALG,
    id: opts.id ?? toHex(randomBytes(16)),
    vaultKeyId: await vaultKeyIdFor(vaultPublicKeyRaw),
    eph: toBase64(ephRaw),
    salt: toBase64(salt),
    pieceSize,
    pieceCount: pieceCountFor(size, pieceSize),
  };
  const key = await deriveKey(eph.privateKey, vaultPublicKeyRaw, ephRaw, vaultPublicKeyRaw, salt);
  return { header, key };
}

export async function sealPiece(ctx: SealContext, index: number, plaintext: Uint8Array): Promise<Uint8Array> {
  const h = ctx.header;
  if (!Number.isInteger(index) || index < 0 || index >= h.pieceCount) throw new Error(`piece ${index} out of range`);
  const expectFull = index < h.pieceCount - 1;
  if (expectFull ? plaintext.length !== h.pieceSize : plaintext.length > h.pieceSize) {
    throw new Error(`piece ${index} has the wrong length`);
  }
  return new Uint8Array(
    await subtle().encrypt({ name: 'AES-GCM', iv: iv(0, index), additionalData: pieceAad(h, index) }, ctx.key, buf(plaintext)),
  );
}

export async function sealManifest(ctx: SealContext, manifest: OriginalManifest): Promise<Uint8Array> {
  return new Uint8Array(
    await subtle().encrypt(
      { name: 'AES-GCM', iv: iv(1, 0), additionalData: manifestAad(ctx.header) },
      ctx.key,
      buf(enc.encode(JSON.stringify(manifest))),
    ),
  );
}

/**
 * Seal a whole original. onPiece is awaited for each sealed piece (the upload). Pieces in
 * `skip` (already uploaded before an interruption) are still read and fingerprinted, but not
 * sealed or sent again. Pass the same ctx to resume.
 */
export async function sealOriginal(
  src: SourceFile,
  vaultPublicKeyRaw: Uint8Array,
  onPiece: (index: number, sealed: Uint8Array) => Promise<void>,
  opts: { pieceSize?: number; id?: string; ctx?: SealContext; skip?: Set<number> } = {},
): Promise<{ header: SealedHeader; sealedManifest: Uint8Array; ctx: SealContext; sha256: string }> {
  const ctx = opts.ctx ?? (await createSealContext(vaultPublicKeyRaw, src.size, opts));
  const { pieceSize, pieceCount } = ctx.header;
  const hash = new Sha256();
  for (let i = 0; i < pieceCount; i++) {
    const off = i * pieceSize;
    const plain = await src.read(off, Math.min(pieceSize, src.size - off));
    hash.update(plain);
    if (opts.skip?.has(i)) continue;
    await onPiece(i, await sealPiece(ctx, i, plain));
  }
  const sha256 = hash.hex();
  const manifest: OriginalManifest = {
    name: src.name,
    type: src.type,
    bytes: src.size,
    lastModified: src.lastModified ?? null,
    sha256,
  };
  return { header: ctx.header, sealedManifest: await sealManifest(ctx, manifest), ctx, sha256 };
}

/** Browser: wrap a File for sealOriginal without reading it all into memory. */
export function blobSource(file: Blob & { name?: string; lastModified?: number }): SourceFile {
  return {
    name: file.name ?? 'untitled',
    type: file.type || 'application/octet-stream',
    size: file.size,
    lastModified: file.lastModified ?? null,
    read: async (offset, length) => new Uint8Array(await file.slice(offset, offset + length).arrayBuffer()),
  };
}

// ── Opening (only ever inside the vault) ───────────────────────────────────────

export interface OpenContext {
  header: SealedHeader;
  key: CryptoKey;
}

export function parseHeader(json: string): SealedHeader {
  const h = JSON.parse(json) as SealedHeader;
  if (h.v !== SEAL_VERSION || h.alg !== SEAL_ALG) throw new SealIntegrityError('unknown seal version or algorithm');
  if (!/^[0-9a-f]{32}$/.test(h.id)) throw new SealIntegrityError('malformed id');
  if (!Number.isInteger(h.pieceSize) || !Number.isInteger(h.pieceCount) || h.pieceCount < 1) {
    throw new SealIntegrityError('malformed piece layout');
  }
  return h;
}

export async function openContext(header: SealedHeader, vault: VaultKeyPair): Promise<OpenContext> {
  if (header.vaultKeyId !== vault.keyId) throw new SealIntegrityError('sealed to a different vault key');
  const ephRaw = fromBase64(header.eph);
  const key = await deriveKey(vault.privateKey, ephRaw, ephRaw, vault.publicKeyRaw, fromBase64(header.salt));
  return { header, key };
}

export async function openPiece(ctx: OpenContext, index: number, sealed: Uint8Array): Promise<Uint8Array> {
  const h = ctx.header;
  if (index < 0 || index >= h.pieceCount) throw new SealIntegrityError(`piece ${index} out of range`);
  if (sealed.length < GCM_TAG_BYTES) throw new SealIntegrityError(`piece ${index} truncated`);
  let plain: Uint8Array;
  try {
    plain = new Uint8Array(
      await subtle().decrypt({ name: 'AES-GCM', iv: iv(0, index), additionalData: pieceAad(h, index) }, ctx.key, buf(sealed)),
    );
  } catch {
    throw new SealIntegrityError(`piece ${index} failed authentication`);
  }
  const expectFull = index < h.pieceCount - 1;
  if (expectFull ? plain.length !== h.pieceSize : plain.length > h.pieceSize) {
    throw new SealIntegrityError(`piece ${index} has the wrong length`);
  }
  return plain;
}

export async function openManifest(ctx: OpenContext, sealed: Uint8Array): Promise<OriginalManifest> {
  let plain: ArrayBuffer;
  try {
    plain = await subtle().decrypt(
      { name: 'AES-GCM', iv: iv(1, 0), additionalData: manifestAad(ctx.header) },
      ctx.key,
      buf(sealed),
    );
  } catch {
    throw new SealIntegrityError('manifest failed authentication');
  }
  const m = JSON.parse(dec.decode(plain)) as OriginalManifest;
  if (!/^[0-9a-f]{64}$/.test(m.sha256) || !Number.isInteger(m.bytes)) throw new SealIntegrityError('malformed manifest');
  if (pieceCountFor(m.bytes, ctx.header.pieceSize) !== ctx.header.pieceCount) {
    throw new SealIntegrityError('manifest size does not match the piece layout');
  }
  return m;
}
