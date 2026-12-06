/**
 * No-plaintext scan (#2417 slice 2B, requirement 1).
 *
 * Walks a directory (staging, logs) and reports anything that looks like an open original:
 * a known media file signature at the start of a file, EXIF/XMP markers anywhere, or any of
 * the caller's needles (an original filename, a canary planted in a synthetic file).
 *
 * Signatures are only checked at the start of a file. A 3-byte JPEG marker turns up in random
 * ciphertext about once every 16 MiB, so scanning for it everywhere would cry wolf; marker
 * strings of 6+ bytes and needles are checked everywhere.
 */
import { promises as fs } from 'fs';
import path from 'path';

const HEAD_SIGNATURES: Array<[string, (b: Buffer) => boolean]> = [
  ['JPEG', (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['PNG', (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))],
  ['GIF', (b) => b.subarray(0, 4).toString('latin1') === 'GIF8'],
  ['TIFF/DNG', (b) => ['II*\0', 'MM\0*'].includes(b.subarray(0, 4).toString('latin1'))],
  ['ISO media (MOV/MP4/HEIC)', (b) => b.subarray(4, 8).toString('latin1') === 'ftyp'],
  ['WebP', (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP'],
];
const ANYWHERE = ['Exif\0\0', 'http://ns.adobe.com/xap/', '<x:xmpmeta'];

/** The media format an open file starts with, or null. Used to refuse unsealed uploads. */
export function headSignature(b: Buffer): string | null {
  for (const [what, test] of HEAD_SIGNATURES) if (test(b)) return what;
  return null;
}

export interface PlaintextFinding {
  file: string;
  what: string;
}

async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else if (e.isFile()) out.push(p);
  }
  return out;
}

export async function scanForPlaintext(dir: string, needles: Array<string | Uint8Array> = []): Promise<PlaintextFinding[]> {
  const findings: PlaintextFinding[] = [];
  const needleBufs = needles.filter((n) => n.length >= 6).map((n) => Buffer.from(n as Uint8Array | string));
  for (const file of await walk(dir)) {
    const b = await fs.readFile(file);
    const rel = path.relative(dir, file);
    for (const [what, test] of HEAD_SIGNATURES) if (test(b)) findings.push({ file: rel, what: `${what} signature` });
    for (const m of ANYWHERE) if (b.includes(m, 0, 'latin1')) findings.push({ file: rel, what: `metadata marker ${JSON.stringify(m)}` });
    for (const n of needleBufs) if (b.includes(n)) findings.push({ file: rel, what: 'a known plaintext needle' });
    if (needleBufs.length && path.basename(file).length >= 6) {
      for (const n of needleBufs) if (Buffer.from(path.basename(file)).includes(n)) findings.push({ file: rel, what: 'needle in a file name' });
    }
  }
  return findings;
}
