/**
 * Creative Collections worker cost benchmark (#2417 → #1913). Synthetic file only.
 *
 *   npx tsx scripts/creative-collections-2b-bench.ts <seconds-of-4K-video> <out.json>
 *
 * Makes a synthetic 4K video, then measures each worker stage on it: seal (as the browser
 * would), custody job (open into the vault, verify, back up, read back), review copy. For each
 * stage it records wall time, the process's peak resident memory and the bytes it put on disk.
 * FFmpeg's own peak memory is read from /usr/bin/time. Everything happens in a temporary folder
 * that is removed afterwards. Measures this module, not the machine; run it while the machine is
 * otherwise idle to avoid disturbing other work.
 */
import { execFileSync } from 'child_process';
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

import { makeBench, nodeSource } from '../lib/creativeCollections/__tests__/scenarios';
import * as gate from '../lib/creativeCollections/resourceGate';
import * as review from '../lib/creativeCollections/reviewCopy';
import * as scan from '../lib/creativeCollections/plaintextScan';
import * as seal from '../lib/creativeCollections/seal';
import * as sha from '../lib/creativeCollections/sha256';
import * as worker from '../lib/creativeCollections/worker';

const mb = (n: number) => Math.round(n / 2 ** 20);

async function dirBytes(d: string): Promise<number> {
  let n = 0;
  for (const e of await fs.readdir(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    n += e.isDirectory() ? await dirBytes(p) : (await fs.stat(p)).size;
  }
  return n;
}

async function main() {
  const seconds = Number(process.argv[2] ?? 20);
  const out = process.argv[3];
  const b = await makeBench({ seal, worker, gate, scan, review, sha });
  const result: Record<string, unknown> = { seconds };
  try {
    const file = path.join(b.inbox, 'bench.mov');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=3840x2160:rate=30', '-t', String(seconds),
      '-c:v', 'libx264', '-preset', 'ultrafast', '-qp', '10', '-pix_fmt', 'yuv420p', file]);
    const bytes = (await fs.stat(file)).size;
    result.originalMB = mb(bytes);
    const s = { file, name: 'bench.mov', type: 'video/quicktime', canary: 'x', sha256: '', bytes };

    // Seal with 4 MiB pieces, as in real use
    let t = Date.now();
    const vault = b.vault;
    const ctx = await seal.createSealContext(vault.publicKeyRaw, bytes, {});
    await b.staging.putHeader(ctx.header);
    const res = await seal.sealOriginal(nodeSource(s), vault.publicKeyRaw, (i, sealed) => b.staging.putPiece(ctx.header.id, i, sealed), { ctx });
    await b.staging.putManifest(ctx.header.id, res.sealedManifest);
    result.seal = { ms: Date.now() - t, MBps: Math.round(mb(bytes) / ((Date.now() - t) / 1000)), stagingMB: mb(await dirBytes(b.stagingDir)), pieces: ctx.header.pieceCount, rssPeakMB: mb(process.resourceUsage().maxRSS * 1024) };

    t = Date.now();
    const job = await worker.runCustodyJob(ctx.header.id, b.deps());
    if (job.status !== 'preserved') throw new Error(JSON.stringify(job));
    result.custody = { ms: Date.now() - t, MBps: Math.round(mb(bytes) / ((Date.now() - t) / 1000)), vaultMB: mb(await dirBytes(b.vaultDir)), backupMB: mb(await dirBytes(b.backupDir)), rssPeakMB: mb(process.resourceUsage().maxRSS * 1024) };

    // Review copy: FFmpeg under /usr/bin/time to read its own peak memory
    t = Date.now();
    const vf = path.join(b.vaultDir, job.vaultName);
    const prev = path.join(b.tmpDir, 'p.mp4');
    // the same FFmpeg arguments reviewCopy.ts uses, under /usr/bin/time (which reports on stderr)
    const tm = execFileSync('/bin/sh', ['-c', `/usr/bin/time -l ffmpeg -v error -y -i "${vf}" -an -map_metadata -1 -map_chapters -1 -vf "scale='min(1600,iw)':'min(1600,ih)':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2" -c:v libx264 -crf 24 -preset veryfast -pix_fmt yuv420p -movflags +faststart "${prev}" 2>&1 >/dev/null | grep 'maximum resident'`], { encoding: 'utf8' });
    const ffRss = Number(/(\d+)/.exec(tm)?.[1] ?? 0);
    result.reviewCopy = { ms: Date.now() - t, previewMB: mb((await fs.stat(prev)).size), ffmpegRssPeakMB: mb(ffRss) };
    result.peakDiskDuringJobMB = mb(bytes) * 3 + (result.reviewCopy as { previewMB: number }).previewMB; // staging + vault + backup + preview (inbox excluded)
    result.cpus = os.cpus().length;
  } finally {
    await b.cleanup();
  }
  await fs.writeFile(out, JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
