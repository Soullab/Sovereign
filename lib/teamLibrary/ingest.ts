/**
 * Team Library import (WU-1, Soullab/Sovereign#2422).
 *
 * hash → exact-duplicate check → preserve original → record → extract → chunk → embed locally.
 *
 * - The original is preserved before anything else can fail, and is never modified.
 * - An exact duplicate (same SHA-256) is refused and logged; the existing row is untouched.
 *   Near-duplicates (same words, different bytes) are a separate source here. Reconciling
 *   them is WU-3, and always a proposal for a human, never automatic.
 * - Embeddings are LOCAL ONLY (Ollama nomic-embed-text through lib/memory/embeddings).
 *   If Ollama is unavailable the chunk is stored with a NULL embedding and stays
 *   searchable by full text. No cloud provider is ever called.
 * - Document text is stored as data. Nothing reads it as an instruction, and nothing
 *   derives an authority state from it: every import starts as 'working'.
 *
 * Pilot (MKA-10, 2026-12-07):
 * - Every file is checked by its first bytes against its name before anything is stored
 *   (sniff.ts). Audio, video and original artwork are refused with a pointer to the vault.
 * - An image is stored only as its review copy (F-B): re-encoded locally, metadata dropped,
 *   with the contributor's description required. The description is its searchable text.
 * - Instruction-shaped text is flagged (textChecks.ts) and a normalized-text fingerprint is
 *   kept, so re-saved copies can be PROPOSED to the founder as duplicates (D2).
 */
import path from 'path';

import { chunkText } from '@/lib/ain/knowledge/ChunkingService';
import { generateLocalEmbedding } from '@/lib/memory/embeddings';

import { extractText, type ExtractionOutcome } from './extract';
import { makeReviewCopy, type ReviewCopy } from './reviewCopy';
import { sniffUpload, type ImageFormat, type SniffResult } from './sniff';
import * as store from './store';
import { injectionFlags, textFingerprint } from './textChecks';

/**
 * 25 MB. The brief named 50 MB, but proxy.ts runs on this path and Next's
 * proxyClientMaxBodySize truncates request bodies at 30 MB (next.config.js), so 50 MB was
 * never real. 25 MB keeps multipart overhead inside that limit.
 */
export const MAX_IMPORT_BYTES = 25 * 1024 * 1024;
const EMBEDDING_DIMENSIONS = 768;
/** Stop asking Ollama after this many failures in a row; the rest stay full-text only. */
const MAX_CONSECUTIVE_EMBED_FAILURES = 3;

/**
 * Embeddings may only go to a loopback, private-network or in-cluster Ollama. Document text
 * never leaves the machine or the LAN, whatever OLLAMA_BASE_URL says.
 */
export function isLocalOllamaUrl(raw: string): boolean {
  let host: string;
  try {
    host = new URL(raw).hostname.replace(/^\[|\]$/g, '').toLowerCase();
  } catch {
    return false;
  }
  if (host === 'localhost' || host === '::1' || host === 'host.docker.internal') return true;
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true;
  return /^[a-z0-9-]+$/.test(host); // single-label docker service name (e.g. "ollama")
}

/** Embed locally (loopback/LAN Ollama only); [] when no local embedder is configured. */
export async function localEmbed(text: string): Promise<number[]> {
  const base = process.env.OLLAMA_BASE_URL || 'http://localhost:11434';
  if (!isLocalOllamaUrl(base)) return [];
  return generateLocalEmbedding(text);
}

export interface IngestDeps {
  sha256Hex: (buffer: Buffer) => string;
  findSourceByChecksum: typeof store.findSourceByChecksum;
  writeOriginal: typeof store.writeOriginal;
  insertSource: typeof store.insertSource;
  saveExtraction: typeof store.saveExtraction;
  logEvent: typeof store.logEvent;
  extractText: (buffer: Buffer, filename: string, mime?: string | null) => Promise<ExtractionOutcome>;
  chunk: (text: string) => string[];
  embed: (text: string) => Promise<number[]>;
  sniff: (buffer: Buffer, filename: string) => SniffResult;
  makeReviewCopy: (buffer: Buffer, format: ImageFormat) => Promise<ReviewCopy>;
}

export const defaultIngestDeps: IngestDeps = {
  sha256Hex: store.sha256Hex,
  findSourceByChecksum: store.findSourceByChecksum,
  writeOriginal: store.writeOriginal,
  insertSource: store.insertSource,
  saveExtraction: store.saveExtraction,
  logEvent: store.logEvent,
  extractText,
  chunk: (text) => chunkText(text, { maxTokens: 500, overlapTokens: 60, minChunkTokens: 1 }),
  embed: localEmbed,
  sniff: sniffUpload,
  makeReviewCopy,
};

export const MAX_DESCRIPTION_CHARS = 4000;

export type IngestResult =
  | { status: 'imported'; sourceId: string; checksum: string; extraction: ExtractionOutcome['status']; chunks: number; embedded: number; notice: string | null }
  | { status: 'duplicate'; sourceId: string; checksum: string; existingTitle: string }
  | { status: 'rejected'; reason: 'empty' | 'too_large' }
  | { status: 'rejected'; reason: 'type' | 'description_required' | 'image_unreadable'; message: string };

export interface IngestInput {
  buffer: Buffer;
  filename: string;
  mime?: string | null;
  memberId: string;
  /** The contributor's own words; required for an image (F-B). */
  description?: string | null;
  /** Where the file came from (provenance), one line; trimmed and capped. */
  origin?: string | null;
  /** Pilot: the founder-declared collection this goes into (F-A). */
  collectionId?: string | null;
  /** 'contribute' when a named contributor uploads; the founder's uploads are 'import'. */
  eventAction?: 'import' | 'contribute';
}

/** A display title from the filename only; never from document content. */
export function titleFromFilename(filename: string): string {
  const base = path.basename(filename).replace(/\.[A-Za-z0-9]+$/, '');
  const cleaned = base.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return (cleaned || 'Untitled document').slice(0, 300);
}

/** One line, at most 200 characters, or nothing. */
export function normalizeOrigin(raw: string | null | undefined): string | null {
  const one = (raw ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return one ? one.slice(0, 200).trim() : null;
}

export async function ingestDocument(input: IngestInput, deps: IngestDeps = defaultIngestDeps): Promise<IngestResult> {
  const { memberId } = input;
  let buffer = input.buffer;
  let filename = path.basename(input.filename || 'document').slice(0, 300);
  let mime = input.mime || null;
  const origin = normalizeOrigin(input.origin);
  const description = (input.description ?? '').replace(/\u0000/g, '').trim().slice(0, MAX_DESCRIPTION_CHARS) || null;

  if (buffer.length === 0) return { status: 'rejected', reason: 'empty' };
  if (buffer.length > MAX_IMPORT_BYTES) return { status: 'rejected', reason: 'too_large' };

  const sniffed = deps.sniff(buffer, filename);
  if (!sniffed.ok) {
    await deps.logEvent(memberId, 'refused', null, { filename, reason: sniffed.reason });
    return { status: 'rejected', reason: 'type', message: sniffed.message };
  }

  let kind: store.SourceRow['kind'] = 'document';
  if (sniffed.kind === 'image') {
    if (!description) {
      return {
        status: 'rejected',
        reason: 'description_required',
        message: 'Add a few words about this image, so the team (and later MAIA) knows what it shows.',
      };
    }
    // F-B: the image as sent is never stored. Only its local, metadata-free review copy is.
    let copy: ReviewCopy;
    try {
      copy = await deps.makeReviewCopy(buffer, sniffed.format);
    } catch (error) {
      await deps.logEvent(memberId, 'refused', null, { filename, reason: 'image_unreadable' });
      return {
        status: 'rejected',
        reason: 'image_unreadable',
        message: error instanceof Error ? error.message : 'The image could not be read',
      };
    }
    buffer = copy.buffer;
    filename = `${filename.replace(/\.[A-Za-z0-9]+$/, '')}${copy.extension}`;
    mime = copy.mime;
    kind = 'image_review_copy';
  }

  const checksum = deps.sha256Hex(buffer);

  const existing = await deps.findSourceByChecksum(checksum);
  if (existing) {
    await deps.logEvent(memberId, 'duplicate_refused', existing.id, { filename, checksum });
    return { status: 'duplicate', sourceId: existing.id, checksum, existingTitle: existing.title };
  }

  const storageKey = await deps.writeOriginal(checksum, buffer);

  const sourceId = await deps.insertSource({
    title: titleFromFilename(filename),
    originalFilename: filename,
    mime,
    byteSize: buffer.length,
    checksum,
    storageKey,
    uploadedBy: memberId,
    kind,
    description,
    origin,
    collectionId: input.collectionId ?? null,
    eventAction: input.eventAction ?? 'import',
  });

  if (!sourceId) {
    // Lost a race with a concurrent import of the same bytes.
    const winner = await deps.findSourceByChecksum(checksum);
    if (winner) {
      await deps.logEvent(memberId, 'duplicate_refused', winner.id, { filename, checksum });
      return { status: 'duplicate', sourceId: winner.id, checksum, existingTitle: winner.title };
    }
    throw new Error('Source insert returned no row and no existing source was found');
  }

  // From here the original and its row exist. Any failure is recorded on the row as
  // 'failed' with a notice, never left 'pending': a stuck row would make every re-upload of
  // the same bytes a duplicate with nothing behind it.
  try {
    // An image's searchable text is its contributor's description, never anything read from
    // the picture itself (no vision model; D-16).
    const extraction: ExtractionOutcome = kind === 'image_review_copy'
      ? { status: 'extracted', text: `Image: ${titleFromFilename(filename)}.\nDescription by its contributor: ${description}`, notice: null }
      : await deps.extractText(buffer, filename, mime);
    if (extraction.status !== 'extracted') {
      await deps.saveExtraction(sourceId, extraction.status, extraction.notice, []);
      return { status: 'imported', sourceId, checksum, extraction: extraction.status, chunks: 0, embedded: 0, notice: extraction.notice };
    }

    const chunked = deps.chunk(extraction.text).map((p) => p.trim()).filter(Boolean);
    // A very short document can fall below the chunker's minimum; keep it as one passage.
    const pieces = chunked.length > 0 ? chunked : [extraction.text];
    const chunks: store.ChunkInput[] = [];
    let embedded = 0;
    let consecutiveFailures = 0;
    for (const [index, content] of pieces.entries()) {
      let embedding: number[] | null = null;
      if (consecutiveFailures < MAX_CONSECUTIVE_EMBED_FAILURES) {
        try {
          const vector = await deps.embed(content);
          if (Array.isArray(vector) && vector.length === EMBEDDING_DIMENSIONS) embedding = vector;
        } catch {
          embedding = null;
        }
        if (embedding) {
          embedded += 1;
          consecutiveFailures = 0;
        } else {
          consecutiveFailures += 1;
        }
      }
      chunks.push({ content, anchor: `chunk ${index + 1} of ${pieces.length}`, embedding });
    }

    const embedNotice = pieces.length > 0 && embedded < pieces.length
      ? `Local embeddings unavailable for ${pieces.length - embedded} of ${pieces.length} passages; full-text search still works.`
      : null;
    const notice = [extraction.notice, embedNotice].filter(Boolean).join(' ') || null;

    await deps.saveExtraction(sourceId, 'extracted', notice, chunks, {
      textFingerprint: kind === 'document' ? textFingerprint(extraction.text) : null,
      injectionFlags: injectionFlags(extraction.text),
    });
    return { status: 'imported', sourceId, checksum, extraction: 'extracted', chunks: chunks.length, embedded, notice };
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'unknown error';
    const notice = `Text could not be processed (${reason.slice(0, 200)}). The original is kept.`;
    await deps.saveExtraction(sourceId, 'failed', notice, []);
    return { status: 'imported', sourceId, checksum, extraction: 'failed', chunks: 0, embedded: 0, notice };
  }
}
