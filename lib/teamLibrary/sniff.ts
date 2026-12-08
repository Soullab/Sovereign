/**
 * Team Library file-type check (pilot, MKA-10).
 *
 * The extension says what a file claims to be; the first bytes say what it is. Both must
 * agree, or the file is refused before anything is stored. Photos, film, sound and other
 * creative originals are never accepted here (creative-originals ruling 2026-12-06): an
 * illustration arrives only as an image that becomes a review copy (F-B).
 */
import path from 'path';

export type DocumentFormat = 'pdf' | 'docx' | 'epub' | 'md' | 'txt';
export type ImageFormat = 'png' | 'jpeg' | 'webp';

export type SniffResult =
  | { ok: true; kind: 'document'; format: DocumentFormat }
  | { ok: true; kind: 'image'; format: ImageFormat }
  | { ok: false; reason: 'unsupported_type' | 'type_mismatch' | 'media_not_accepted'; message: string };

const DOCUMENT_EXT: Record<string, DocumentFormat> = {
  '.pdf': 'pdf', '.docx': 'docx', '.epub': 'epub', '.md': 'md', '.markdown': 'md', '.txt': 'txt',
};
const IMAGE_EXT: Record<string, ImageFormat> = { '.png': 'png', '.jpg': 'jpeg', '.jpeg': 'jpeg', '.webp': 'webp' };
const MEDIA_EXT = new Set([
  '.mp3', '.m4a', '.wav', '.aiff', '.aif', '.flac', '.ogg', '.mp4', '.mov', '.m4v', '.avi', '.mkv', '.webm',
  '.heic', '.heif', '.gif', '.tif', '.tiff', '.psd', '.raw', '.cr2', '.nef', '.dng', '.ai', '.svg',
]);

const MESSAGES = {
  unsupported_type: 'This file type is not accepted. Documents: PDF, Word (.docx), EPUB, Markdown or text. Images: PNG, JPG or WebP.',
  type_mismatch: 'This file’s contents do not match its name, so it was not accepted.',
  media_not_accepted:
    'Audio, video and original artwork stay in the vault. To share an illustration here, export it as a PNG, JPG or WebP.',
};

function startsWith(buffer: Buffer, bytes: number[], offset = 0): boolean {
  if (buffer.length < offset + bytes.length) return false;
  return bytes.every((b, i) => buffer[offset + i] === b);
}

function isZip(b: Buffer) { return startsWith(b, [0x50, 0x4b, 0x03, 0x04]); }
function isPdf(b: Buffer) { return startsWith(b, [0x25, 0x50, 0x44, 0x46, 0x2d]); } // %PDF-
function isPng(b: Buffer) { return startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); }
function isJpeg(b: Buffer) { return startsWith(b, [0xff, 0xd8, 0xff]); }
function isWebp(b: Buffer) {
  return startsWith(b, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, [0x57, 0x45, 0x42, 0x50], 8); // RIFF....WEBP
}

/** Plain text: valid UTF-8, no NUL bytes, and not secretly one of the binary formats. */
function isPlainText(b: Buffer): boolean {
  if (isZip(b) || isPdf(b) || isPng(b) || isJpeg(b) || isWebp(b)) return false;
  if (b.includes(0x00)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(b);
    return true;
  } catch {
    return false;
  }
}

export function sniffUpload(buffer: Buffer, filename: string): SniffResult {
  const ext = path.extname(filename || '').toLowerCase();
  const refuse = (reason: 'unsupported_type' | 'type_mismatch' | 'media_not_accepted') =>
    ({ ok: false as const, reason, message: MESSAGES[reason] });

  if (MEDIA_EXT.has(ext)) return refuse('media_not_accepted');

  const doc = DOCUMENT_EXT[ext];
  if (doc) {
    const matches =
      doc === 'pdf' ? isPdf(buffer)
      : doc === 'docx' || doc === 'epub' ? isZip(buffer)
      : isPlainText(buffer);
    return matches ? { ok: true, kind: 'document', format: doc } : refuse('type_mismatch');
  }

  const image = IMAGE_EXT[ext];
  if (image) {
    const matches = image === 'png' ? isPng(buffer) : image === 'jpeg' ? isJpeg(buffer) : isWebp(buffer);
    return matches ? { ok: true, kind: 'image', format: image } : refuse('type_mismatch');
  }

  return refuse('unsupported_type');
}
