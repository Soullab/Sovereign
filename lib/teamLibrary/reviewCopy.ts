/**
 * Image review copies (pilot, MKA-10, founder ruling F-B 2026-12-07).
 *
 * An uploaded image never reaches disk as sent. Its bytes go to a local ffmpeg through a pipe;
 * what comes back is a re-encoded copy at most 2048 px on its longest side, with every
 * metadata block (EXIF, GPS, camera, XMP, ICC text) dropped. Only that copy is stored. The
 * original stays with its contributor or in the vault (creative-originals ruling 2026-12-06).
 *
 * Local only: no network, no model. ffmpeg is already installed in the production image
 * for media processing.
 */
import { spawn } from 'child_process';

import type { ImageFormat } from './sniff';

export const MAX_REVIEW_EDGE = 2048;
/** Refuse decompression bombs before they are decoded (about 100 megapixels). */
const MAX_INPUT_PIXELS = 100_000_000;
const MAX_OUTPUT_BYTES = 20 * 1024 * 1024;
const TIMEOUT_MS = 30_000;

export interface ReviewCopy {
  buffer: Buffer;
  format: 'png' | 'jpeg';
  mime: 'image/png' | 'image/jpeg';
  extension: '.png' | '.jpg';
}

/** PNG and WebP may carry transparency, so they become PNG; photographs stay JPEG. */
function outputFor(format: ImageFormat): Pick<ReviewCopy, 'format' | 'mime' | 'extension'> & { codecArgs: string[] } {
  return format === 'jpeg'
    ? { format: 'jpeg', mime: 'image/jpeg', extension: '.jpg', codecArgs: ['-c:v', 'mjpeg', '-q:v', '3', '-f', 'image2pipe'] }
    : { format: 'png', mime: 'image/png', extension: '.png', codecArgs: ['-c:v', 'png', '-f', 'image2pipe'] };
}

export async function makeReviewCopy(input: Buffer, format: ImageFormat): Promise<ReviewCopy> {
  const out = outputFor(format);
  const args = [
    '-hide_banner', '-loglevel', 'error', '-nostdin',
    '-max_pixels', String(MAX_INPUT_PIXELS),
    '-i', 'pipe:0',
    '-map', '0:v:0', '-frames:v', '1',
    '-map_metadata', '-1', '-map_chapters', '-1',
    '-fflags', '+bitexact', '-flags:v', '+bitexact',
    '-vf', `scale='min(${MAX_REVIEW_EDGE},iw)':'min(${MAX_REVIEW_EDGE},ih)':force_original_aspect_ratio=decrease`,
    ...out.codecArgs,
    'pipe:1',
  ];

  const buffer = await new Promise<Buffer>((resolve, reject) => {
    const child = spawn(process.env.FFMPEG_PATH || 'ffmpeg', args, { stdio: ['pipe', 'pipe', 'pipe'] });
    const chunks: Buffer[] = [];
    let size = 0;
    let stderr = '';
    let settled = false;
    const finish = (error: Error | null, value?: Buffer) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) {
        child.kill('SIGKILL');
        reject(error);
      } else resolve(value!);
    };
    const timer = setTimeout(() => finish(new Error('The image took too long to prepare')), TIMEOUT_MS);

    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_OUTPUT_BYTES) return finish(new Error('The prepared image is too large'));
      chunks.push(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => { stderr = (stderr + chunk.toString()).slice(-500); });
    child.on('error', (error) => finish(new Error(`Image preparation is unavailable (${error.message})`)));
    child.on('close', (code) => {
      if (code !== 0) return finish(new Error(`The image could not be read${stderr ? `: ${stderr.trim().split('\n').pop()}` : ''}`));
      const result = Buffer.concat(chunks);
      if (result.length === 0) return finish(new Error('The image could not be read'));
      finish(null, result);
    });
    child.stdin.on('error', () => undefined); // ffmpeg may close stdin early on a bad file
    child.stdin.end(input);
  });

  return { buffer, format: out.format, mime: out.mime, extension: out.extension };
}
