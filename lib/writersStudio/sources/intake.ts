/**
 * Encrypted intake for a writer's Sources: research, notes, drafts and images that live beside a Work.
 *
 * What it guarantees:
 *  - The original is sealed (studioSourceEnvelope) before it touches disk. Only ciphertext is written, to the vault
 *    namespace `studio-sources/`; no plaintext copy, extracted text or filename lands on disk.
 *  - Sanctuary refuses: nothing from a Sanctuary session is kept, by any path (CLAUDE.md, Sanctuary invariant 6).
 *  - Without a configured key provider it refuses before reading a byte, as manuscript intake does.
 *  - The row holds the wrapped key. Deleting the row and the vault object together leaves nothing that opens.
 *
 * What it deliberately does not do: read what is in a file. Reading the words of a document or an image is a separate act
 * the writer asks for later, because for images that means sending them to a model provider.
 *
 * This module does not decide whether intake is open. The route's hold (SOURCE_UPLOADS_HELD) does.
 */
import { randomUUID, createHash } from 'node:crypto';
import { query } from '@/lib/db/postgres';
import { destroyVaultBytes, readVaultBytes, writeDurableVaultBytes } from '@/lib/storage/fileVault';
import { writerSourceKeyProviderConfigured } from '@/lib/manuscript/source/sourceKeyAuthority';
import {
  decryptStudioSource,
  encryptStudioSource,
  type StudioSourceEnvelope,
  type StudioSourceFormat,
} from './studioSourceEnvelope';

export const STUDIO_SOURCE_NAMESPACE = 'studio-sources';
export const STUDIO_SOURCE_MAX_BYTES = 25 * 1024 * 1024;

type SourceKind = 'typed_text' | 'typed_doc' | 'handwritten_image' | 'scanned_pdf';

interface Admitted {
  format: StudioSourceFormat;
  kind: SourceKind;
  mime: string;
}

const EXTENSIONS: Record<string, Admitted> = {
  txt: { format: 'text', kind: 'typed_text', mime: 'text/plain' },
  md: { format: 'text', kind: 'typed_text', mime: 'text/markdown' },
  markdown: { format: 'text', kind: 'typed_text', mime: 'text/markdown' },
  docx: {
    format: 'docx',
    kind: 'typed_doc',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  pdf: { format: 'pdf', kind: 'typed_doc', mime: 'application/pdf' },
  jpg: { format: 'image', kind: 'handwritten_image', mime: 'image/jpeg' },
  jpeg: { format: 'image', kind: 'handwritten_image', mime: 'image/jpeg' },
  png: { format: 'image', kind: 'handwritten_image', mime: 'image/png' },
  webp: { format: 'image', kind: 'handwritten_image', mime: 'image/webp' },
  heic: { format: 'image', kind: 'handwritten_image', mime: 'image/heic' },
  heif: { format: 'image', kind: 'handwritten_image', mime: 'image/heif' },
  tif: { format: 'image', kind: 'handwritten_image', mime: 'image/tiff' },
  tiff: { format: 'image', kind: 'handwritten_image', mime: 'image/tiff' },
};

/** The file's own first bytes must agree with its name; a renamed file of another kind is refused. */
function contentAgrees(ext: string, b: Buffer): boolean {
  const starts = (sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v);
  switch (ext) {
    case 'pdf': return starts([0x25, 0x50, 0x44, 0x46]); // %PDF
    case 'docx': return starts([0x50, 0x4b, 0x03, 0x04]); // zip
    case 'png': return starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'jpg': case 'jpeg': return starts([0xff, 0xd8, 0xff]);
    case 'webp': return starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8);
    case 'heic': case 'heif': return starts([0x66, 0x74, 0x79, 0x70], 4); // ....ftyp
    case 'tif': case 'tiff': return starts([0x49, 0x49, 0x2a, 0x00]) || starts([0x4d, 0x4d, 0x00, 0x2a]);
    case 'txt': case 'md': case 'markdown': {
      if (b.includes(0)) return false;
      try { new TextDecoder('utf-8', { fatal: true }).decode(b); return true; } catch { return false; }
    }
    default: return false;
  }
}

export type IntakeRefusal =
  | 'sanctuary'
  | 'not_configured'
  | 'empty'
  | 'too_large'
  | 'unsupported_type'
  | 'content_mismatch';

export class StudioSourceRefused extends Error {
  constructor(readonly reason: IntakeRefusal) {
    super(reason);
    this.name = 'StudioSourceRefused';
  }
}

export interface AcceptedStudioSource {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  sourceKind: SourceKind;
  transcriptionStatus: 'draft';
}

function displayName(name: string): string {
  // eslint-disable-next-line no-control-regex
  // Control characters, path separators and bidirectional overrides (which can disguise a name) are removed.
  const cleaned = name.replace(/[\u0000-\u001f\u007f/\\]/g, ' ').replace(/[\u202a-\u202e\u2066-\u2069\u200e\u200f]/g, '')
    .trim().slice(0, 200);
  return cleaned || 'Untitled source';
}

export async function acceptStudioSource(input: {
  memberId: string;
  sanctuary: boolean;
  name: string;
  bytes: Buffer;
}): Promise<AcceptedStudioSource> {
  if (input.sanctuary) throw new StudioSourceRefused('sanctuary');
  if (!writerSourceKeyProviderConfigured()) throw new StudioSourceRefused('not_configured');
  if (input.bytes.length === 0) throw new StudioSourceRefused('empty');
  if (input.bytes.length > STUDIO_SOURCE_MAX_BYTES) throw new StudioSourceRefused('too_large');
  const dot = input.name.lastIndexOf('.');
  const ext = dot > 0 ? input.name.slice(dot + 1).toLowerCase() : '';
  const admitted = EXTENSIONS[ext];
  if (!admitted) throw new StudioSourceRefused('unsupported_type');
  if (!contentAgrees(ext, input.bytes)) throw new StudioSourceRefused('content_mismatch');

  const id = randomUUID();
  const vaultRef = `${STUDIO_SOURCE_NAMESPACE}/${id}.source.enc`;
  const { ciphertext, envelope } = await encryptStudioSource(input.bytes, {
    memberId: input.memberId,
    sourceId: id,
    vaultRef,
    originalSha256: createHash('sha256').update(input.bytes).digest('hex'),
    originalBytes: input.bytes.length,
    format: admitted.format,
  });

  const written = await writeDurableVaultBytes(STUDIO_SOURCE_NAMESPACE, id, 'source.enc', ciphertext);
  if (written !== vaultRef) {
    await destroyVaultBytes(written);
    throw new Error('studio_source_vault_ref_mismatch');
  }
  const name = displayName(input.name);
  try {
    await query(
      `INSERT INTO workbench_uploads
         (id, arranger_id, original_name, mime_type, size_bytes, storage_path, source_kind,
          transcription_status, sanctuary, source_envelope)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft', FALSE, $8::jsonb)`,
      [id, input.memberId, name, admitted.mime, input.bytes.length, vaultRef, admitted.kind, JSON.stringify(envelope)],
    );
  } catch (error) {
    await destroyVaultBytes(vaultRef);
    throw error;
  }
  return {
    id,
    originalName: name,
    mimeType: admitted.mime,
    sizeBytes: input.bytes.length,
    sourceKind: admitted.kind,
    transcriptionStatus: 'draft',
  };
}

/** The writer's own original, opened in memory for the writer only. The caller has already checked ownership. */
export async function openStudioSource(row: {
  id: string;
  arranger_id: string;
  storage_path: string;
  source_envelope: StudioSourceEnvelope;
}): Promise<Buffer> {
  const ciphertext = await readVaultBytes(row.storage_path);
  return decryptStudioSource(ciphertext, row.source_envelope, {
    memberId: row.arranger_id,
    sourceId: row.id,
    vaultRef: row.storage_path,
  });
}

/** Strict erasure of the sealed original; throws rather than leave a ciphertext behind a deleted row. */
export async function eraseStudioSourceBytes(storagePath: string): Promise<void> {
  if (!storagePath.startsWith(`${STUDIO_SOURCE_NAMESPACE}/`)) throw new Error('studio_source_ref_refused');
  await destroyVaultBytes(storagePath);
}
