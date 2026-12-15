/**
 * The envelope for a writer's Sources (research, notes, images): the same key authority and cipher as manuscript
 * Source intake (lib/manuscript/source), in a separate authenticated domain.
 *
 * Why separate rather than shared: a Sources ciphertext must never open as a manuscript original or the reverse, and the
 * manuscript envelope's format set (docx / pdf / epub / text) is part of a released door this change must not touch. The
 * associated data below names its own domain, so a key or ciphertext moved between the two is refused by the cipher.
 *
 * Nothing here writes bytes or rows. The original's plaintext exists only in memory, for the length of a call.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import {
  generateSourceDataKey,
  unwrapSourceDataKey,
  type SourceKeyProvider,
  type SourceKeyWrapAlgorithm,
  type WrappedSourceDataKey,
} from '@/lib/manuscript/source/sourceKeyAuthority';

const DOMAIN = 'soullab.writer.studio-source.v1';
const ALGORITHM = 'aes-256-gcm' as const;
const VERSION = 1 as const;
const IV_BYTES = 12;
const TAG_BYTES = 16;

export const STUDIO_SOURCE_FORMATS = ['text', 'docx', 'pdf', 'image'] as const;
export type StudioSourceFormat = (typeof STUDIO_SOURCE_FORMATS)[number];

export interface StudioSourceContext {
  memberId: string;
  sourceId: string;
  vaultRef: string;
  originalSha256: string;
  originalBytes: number;
  format: StudioSourceFormat;
}

export interface StudioSourceEnvelope {
  version: typeof VERSION;
  algorithm: typeof ALGORITHM;
  keyProvider: SourceKeyProvider;
  keyWrapAlgorithm: SourceKeyWrapAlgorithm;
  keyId: string;
  wrappedDek: string;
  wrapIv: string | null;
  wrapTag: string | null;
  cipherIv: string;
  cipherTag: string;
  originalSha256: string;
  originalBytes: number;
  format: StudioSourceFormat;
  ciphertextSha256: string;
  ciphertextBytes: number;
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function decode(value: unknown, bytes: number, label: string): Buffer {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw new Error(`${label}_invalid`);
  const out = Buffer.from(value, 'base64');
  if (out.toString('base64') !== value || out.length !== bytes) throw new Error(`${label}_invalid`);
  return out;
}

function assertContext(c: StudioSourceContext): void {
  if (!c.memberId || !c.sourceId || !c.vaultRef) throw new Error('studio_source_context_missing');
  if (!/^[0-9a-f]{64}$/.test(c.originalSha256)) throw new Error('studio_source_hash_invalid');
  if (!Number.isSafeInteger(c.originalBytes) || c.originalBytes <= 0) throw new Error('studio_source_size_invalid');
  if (!(STUDIO_SOURCE_FORMATS as readonly string[]).includes(c.format)) throw new Error('studio_source_format_invalid');
}

function aad(c: StudioSourceContext, purpose: 'source-bytes' | 'dek-wrap'): Buffer {
  assertContext(c);
  return Buffer.from(
    JSON.stringify([DOMAIN, purpose, c.memberId, c.sourceId, c.vaultRef, c.originalSha256, c.originalBytes, c.format]),
    'utf8',
  );
}

function wrapped(e: StudioSourceEnvelope): WrappedSourceDataKey {
  return {
    keyProvider: e.keyProvider,
    keyWrapAlgorithm: e.keyWrapAlgorithm,
    keyId: e.keyId,
    wrappedDek: e.wrappedDek,
    wrapIv: e.wrapIv,
    wrapTag: e.wrapTag,
  };
}

export async function encryptStudioSource(
  plaintext: Buffer,
  context: StudioSourceContext,
): Promise<{ ciphertext: Buffer; envelope: StudioSourceEnvelope }> {
  assertContext(context);
  if (plaintext.length !== context.originalBytes || sha256(plaintext) !== context.originalSha256) {
    throw new Error('studio_source_plaintext_mismatch');
  }
  const generated = await generateSourceDataKey(sha256(aad(context, 'dek-wrap')));
  const dek = generated.plaintextKey;
  const iv = randomBytes(IV_BYTES);
  try {
    const cipher = createCipheriv(ALGORITHM, dek, iv, { authTagLength: TAG_BYTES });
    cipher.setAAD(aad(context, 'source-bytes'));
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    return {
      ciphertext,
      envelope: {
        version: VERSION,
        algorithm: ALGORITHM,
        ...generated.wrapped,
        cipherIv: iv.toString('base64'),
        cipherTag: cipher.getAuthTag().toString('base64'),
        originalSha256: context.originalSha256,
        originalBytes: context.originalBytes,
        format: context.format,
        ciphertextSha256: sha256(ciphertext),
        ciphertextBytes: ciphertext.length,
      },
    };
  } finally {
    dek.fill(0);
  }
}

/** Opens only for the same member, source, vault object, hash, size and format the envelope was sealed to. */
export async function decryptStudioSource(
  ciphertext: Buffer,
  envelope: StudioSourceEnvelope,
  binding: { memberId: string; sourceId: string; vaultRef: string },
): Promise<Buffer> {
  if (envelope?.version !== VERSION || envelope.algorithm !== ALGORITHM) {
    throw new Error('studio_source_envelope_refused');
  }
  const context: StudioSourceContext = {
    ...binding,
    originalSha256: envelope.originalSha256,
    originalBytes: envelope.originalBytes,
    format: envelope.format,
  };
  assertContext(context);
  if (ciphertext.length !== envelope.ciphertextBytes || sha256(ciphertext) !== envelope.ciphertextSha256) {
    throw new Error('studio_source_ciphertext_mismatch');
  }
  let dek: Buffer | null = null;
  try {
    dek = (await unwrapSourceDataKey(wrapped(envelope), sha256(aad(context, 'dek-wrap')))).plaintextKey;
    const decipher = createDecipheriv(ALGORITHM, dek, decode(envelope.cipherIv, IV_BYTES, 'iv'), {
      authTagLength: TAG_BYTES,
    });
    decipher.setAAD(aad(context, 'source-bytes'));
    decipher.setAuthTag(decode(envelope.cipherTag, TAG_BYTES, 'tag'));
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    if (plaintext.length !== context.originalBytes || sha256(plaintext) !== context.originalSha256) {
      throw new Error('mismatch');
    }
    return plaintext;
  } catch {
    throw new Error('studio_source_decryption_refused');
  } finally {
    if (dek) dek.fill(0);
  }
}
