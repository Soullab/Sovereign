/**
 * Team Library text extraction (WU-1, Soullab/Sovereign#2422).
 *
 * Reuses the Writer's Studio upload parser by IMPORT ONLY: parseUpload is pure (mammoth,
 * jszip, xmldom, htmlparser2, pdf-parse), with no database, Source custody or Writer
 * state. Nothing here routes through any Writer surface.
 *
 * Extraction never rejects an original. A file whose text cannot be read is still
 * preserved; its row records why ('unsupported' or 'failed' plus a notice).
 */
import JSZip from 'jszip';

import { detectFormat, parseUpload } from '@/lib/manuscript/ingest/parseUpload';

/** Ceiling on the declared uncompressed size of a DOCX/EPUB, checked before any inflation. */
export const MAX_ZIP_UNCOMPRESSED_BYTES = 64 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 5000;

/**
 * Refuse a zip container whose declared contents are implausibly large, before the parser
 * inflates it (a 25 MB DOCX can declare gigabytes). Reads only the central directory.
 * JSZip also checks each entry's real size against its declared size when it inflates.
 */
async function zipLooksSafe(buffer: Buffer): Promise<string | null> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    return null; // not a readable zip: let the parser report it in its own words
  }
  const entries = Object.values(zip.files);
  if (entries.length > MAX_ZIP_ENTRIES) return 'This file contains too many internal parts to read safely. The original is kept.';
  let total = 0;
  for (const entry of entries) {
    const size = (entry as unknown as { _data?: { uncompressedSize?: unknown } })._data?.uncompressedSize;
    if (typeof size === 'number' && Number.isFinite(size)) total += size;
    if (total > MAX_ZIP_UNCOMPRESSED_BYTES) {
      return 'This file expands to more than 64 MB of content, so it was not read. The original is kept.';
    }
  }
  return null;
}

export type ExtractionOutcome =
  | { status: 'extracted'; text: string; notice: string | null }
  | { status: 'failed'; text: ''; notice: string }
  | { status: 'unsupported'; text: ''; notice: string };

export async function extractText(
  buffer: Buffer,
  filename: string,
  mime?: string | null,
): Promise<ExtractionOutcome> {
  const format = detectFormat(filename, mime);
  if (!format) {
    return {
      status: 'unsupported',
      text: '',
      notice: 'This file type cannot be read yet (supported: .docx, .pdf, .epub, .txt, .md). The original is kept.',
    };
  }

  if (format === 'docx' || format === 'epub') {
    const refusal = await zipLooksSafe(buffer);
    if (refusal) return { status: 'failed', text: '', notice: refusal };
  }

  try {
    const result = await parseUpload(buffer, filename, mime);
    const warnings = result.warnings.filter(Boolean);
    // Postgres text cannot hold NUL; strip it so a stray byte cannot fail the whole save.
    const text = result.text.replace(/\u0000/g, '').trim();
    if (!text) {
      return {
        status: 'failed',
        text: '',
        notice: warnings.join(' ') || 'No readable text was found. The original is kept.',
      };
    }
    // The parser's warnings are written for Writer's Studio drafts (e.g. "the editable draft
    // is Markdown"), so they are not shown verbatim here. That something was lost is still
    // recorded, never hidden.
    const notice = warnings.length
      ? 'Text was extracted, but some layout, images, tables or formatting were not carried into the searchable text. The original is kept unchanged.'
      : null;
    return { status: 'extracted', text, notice };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown extraction error';
    return { status: 'failed', text: '', notice: `Text could not be extracted: ${message}. The original is kept.` };
  }
}
