/**
 * Response headers for a file served through a public share link (#1819).
 *
 * A shared file is served from the app's own origin, so its stored content type (set by the
 * uploader's browser) must never let it run as a page there. Only plain media and PDF may be
 * shown inline; everything else downloads. The response is also sandboxed and not sniffed,
 * and the filename is encoded so a stored name can never change the header.
 */

const INLINE_SAFE = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'application/pdf',
  'audio/mpeg',
  'audio/mp4',
  'audio/wav',
  'audio/ogg',
  'audio/webm',
  'video/mp4',
  'video/webm',
  'video/ogg',
]);

export function isInlineSafe(mimeType: unknown): boolean {
  return typeof mimeType === 'string' && INLINE_SAFE.has(mimeType.toLowerCase().split(';')[0].trim());
}

function encodedDisposition(kind: 'inline' | 'attachment', name: unknown): string {
  const raw = typeof name === 'string' && name.length > 0 ? name : 'download';
  const fallback = raw.replace(/[^\x20-\x7e]|["\\]/g, '_').slice(0, 200) || 'download';
  const encoded = encodeURIComponent(raw).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${kind}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

export function sharedFileHeaders(input: {
  shareType: unknown;
  mimeType: unknown;
  originalName: unknown;
  sizeBytes: unknown;
}): Record<string, string> {
  const inline = input.shareType === 'view' && isInlineSafe(input.mimeType);
  const headers: Record<string, string> = {
    'Content-Type': inline ? String(input.mimeType) : 'application/octet-stream',
    'Content-Disposition': encodedDisposition(inline ? 'inline' : 'attachment', input.originalName),
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "sandbox; default-src 'none'; img-src 'self'; media-src 'self'; object-src 'self'",
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'no-referrer',
  };
  const size = Number(input.sizeBytes);
  if (Number.isFinite(size) && size >= 0) headers['Content-Length'] = String(Math.floor(size));
  return headers;
}
