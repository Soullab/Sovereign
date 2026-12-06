/**
 * Creative Collections slice 2B demo (#2417). Runs one synthetic file's whole journey with the
 * real module (seal → stage → vault → verify → backup → read back → review copy → restore) and
 * writes a one-page HTML record of it, with every fingerprint, that opens without Terminal.
 *
 *   npx tsx scripts/creative-collections-2b-demo.ts <output-dir>
 *
 * Synthetic file only (FFmpeg's test pattern), in a temporary folder that is removed afterwards.
 * Also reads, read-only, this Mac's memory pressure, swap-outs and free space, and asks whether
 * the folder the demo writes to sits on a FileVault volume: shown as context, not as a gate.
 * Writes nothing to the T7, the LaCie or Time Machine. Never write the output into the repo.
 */
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

import { evaluateGate, sampleMacResources } from '../lib/creativeCollections/resourceGate';
import { generateReviewKey, openReviewCopy, prepareReviewCopy } from '../lib/creativeCollections/reviewCopy';
import { scanForPlaintext } from '../lib/creativeCollections/plaintextScan';
import * as seal from '../lib/creativeCollections/seal';
import * as worker from '../lib/creativeCollections/worker';
import { makeBench, syntheticJpeg } from '../lib/creativeCollections/__tests__/scenarios';
import * as gateMod from '../lib/creativeCollections/resourceGate';
import * as review from '../lib/creativeCollections/reviewCopy';
import * as scan from '../lib/creativeCollections/plaintextScan';
import * as sha from '../lib/creativeCollections/sha256';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

async function main() {
  const outDir = process.argv[2];
  if (!outDir) throw new Error('usage: creative-collections-2b-demo.ts <output-dir>');
  const repo = path.resolve(__dirname, '..');
  if (path.resolve(outDir).startsWith(repo)) throw new Error('refusing to write the demo inside the repository');
  await fs.mkdir(outDir, { recursive: true });

  const b = await makeBench({ seal, worker, gate: gateMod, scan, review, sha });
  try {
    const s = await syntheticJpeg(b.inbox, 'synthetic-test-pattern');
    const steps: Array<{ title: string; body: string }> = [];
    const t0 = Date.now();

    const { id } = await b.upload(s);
    const header = JSON.parse((await b.staging.header(id))!);
    const stagedFiles = (await fs.readdir(path.join(b.stagingDir, id))).length;
    const stagedScan = await scanForPlaintext(b.stagingDir, [s.canary, s.name]);
    steps.push({
      title: '1 · Sealed in the browser, staged',
      body: `The file is sealed to the vault key before it leaves the artist's machine: ${header.pieceCount} pieces of ${header.pieceSize / 1024} KiB (4 MiB in real use), plus a sealed manifest. Staging holds ${stagedFiles} files and sees only the random ID <code>${id}</code>, the piece layout and the vault key ID <code>${header.vaultKeyId}</code>. A byte scan of staging for image signatures, EXIF, the filename and a planted canary found <b>${stagedScan.length}</b> matches.`,
    });

    const out = await worker.runCustodyJob(id, b.deps());
    if (out.status !== 'preserved') throw new Error(`journey did not complete: ${JSON.stringify(out)}`);
    const vf = path.join(b.vaultDir, out.vaultName);
    const bf = path.join(b.backupDir, out.vaultName);
    const vsha = await worker.sha256File(vf);
    const bsha = await worker.sha256File(bf);
    const vmode = ((await fs.stat(vf)).mode & 0o777).toString(8);
    steps.push({
      title: '2 · Opened in the vault, verified, backed up, read back',
      body: `The worker opened every piece inside the vault folder, checked the fingerprint, made the copy read-only (mode ${vmode}), copied it to the backup and read that back separately. Only then did it release staging (${(await b.staging.ids()).length} staged uploads remain). The vault name carries the date and fingerprint, never the original filename: <code>${out.vaultName}</code>.`,
    });

    const key = await generateReviewKey('demo-review-key');
    const now = new Date();
    const rc = await prepareReviewCopy({
      id, vaultPath: vf, mediaType: s.type, reviewDir: b.reviewDir, tmpDir: b.tmpDir, reviewKey: key,
      expiresAt: new Date(now.getTime() + 7 * 86400_000),
    });
    const opened = await openReviewCopy(rc.file, key, { now });
    const preview = Buffer.from(opened.bytes);
    let refusedLater = '';
    try {
      await openReviewCopy(rc.file, key, { now: new Date(now.getTime() + 8 * 86400_000) });
    } catch (e) {
      refusedLater = (e as Error).message;
    }
    steps.push({
      title: '3 · A protected review copy',
      body: `Made on the Mac from the vault original: review size, metadata removed (the canary and EXIF block are ${preview.includes(s.canary) ? '<b>STILL PRESENT</b>' : 'gone'}), sealed with a review key and set to expire on ${rc.header.expiresAt.slice(0, 10)}. Opened today it shows the image below; asked again after it expires, it answers “${esc(refusedLater)}”.`,
    });

    await fs.chmod(vf, 0o600);
    await fs.rm(vf);
    const restored = await worker.restoreFromBackup({
      vaultName: out.vaultName, expected: { sha256: s.sha256, bytes: s.bytes }, vaultDir: b.vaultDir, backupDir: b.backupDir,
      checkVolume: b.deps().checkVolume, events: b.events, id,
    });
    const rsha = await worker.sha256File(vf);
    steps.push({
      title: '4 · The vault copy lost, restored from the backup',
      body: `The vault copy was deleted on purpose. Restoring it from the backup ${restored.ok ? 'succeeded' : 'FAILED'}, and the restored copy matches the fingerprint taken at upload.`,
    });

    const events = await b.events.read();
    const prints = [
      ['Original file (taken in the browser, sealed in the manifest)', s.sha256],
      ['Vault copy, read back', vsha.sha256],
      ['Backup copy, read back separately', bsha.sha256],
      ['Vault copy after restore', rsha.sha256],
    ];
    const allMatch = prints.every(([, h]) => h === s.sha256);

    // This Mac, read-only, as context
    let machine = '';
    try {
      const sample = await sampleMacResources({ internal: os.homedir() }, 10);
      const vol = await worker.macEncryptedVolumeCheck(outDir);
      const g = evaluateGate(sample, null);
      machine = `Memory pressure level ${sample.pressureLevel} (1 is normal) · ${sample.swapOuts} swap-outs in 10 seconds · ${(sample.freeBytes.internal / 2 ** 30).toFixed(1)} GiB free on the internal drive · this demo's folder ${vol.ok ? 'is on a FileVault volume' : `failed the encryption check (${esc(vol.reason ?? '')})`}. The gate stays shut: “${esc(g.reasons.join('; '))}”. The worker will not claim real work until #1913 rules the thresholds.`;
    } catch (e) {
      machine = `Could not sample this Mac: ${esc((e as Error).message)}`;
    }

    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Creative Collections · slice 2B demo</title>
<style>
:root{--ink:#1d1a16;--paper:#f6f1e7;--mute:#6b6257;--rule:#d9cfbd;--ok:#2f6b3a;--warn:#8a3b12}
@media (prefers-color-scheme:dark){:root{--ink:#ece5d8;--paper:#16140f;--mute:#a39886;--rule:#3a342b;--ok:#8fc79a;--warn:#e7a57d}}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:17px/1.6 Iowan Old Style,Palatino,Georgia,serif}
main{max-width:46rem;margin:0 auto;padding:3.5rem 1.5rem 5rem}
.k{font:600 12px/1.4 ui-sans-serif,-apple-system,sans-serif;letter-spacing:.12em;text-transform:uppercase;color:var(--mute)}
h1{font-weight:400;font-size:2.3rem;line-height:1.15;margin:.4rem 0 1rem}h2{font-weight:600;font-size:1.05rem;margin:2.2rem 0 .3rem}
p{margin:.4rem 0}code{font:13px ui-monospace,Menlo,monospace;overflow-wrap:anywhere}
table{width:100%;border-collapse:collapse;margin:.6rem 0;font-size:15px}td{padding:.55rem 0;border-top:1px solid var(--rule);vertical-align:top}
td:first-child{width:45%;padding-right:1rem}.ok{color:var(--ok)}.warn{color:var(--warn)}
figure{margin:1.2rem 0}figure img{width:100%;border-radius:4px;display:block}figcaption{font-size:14px;color:var(--mute);margin-top:.4rem}
.note{border-left:2px solid var(--rule);padding-left:1rem;color:var(--mute);font-size:15px}
ol{padding-left:1.2rem}li{margin:.2rem 0}
</style></head><body><main>
<div class="k">Creative Field #2417 · slice 2B · local qualification · ${esc(new Date().toISOString().slice(0, 16).replace('T', ' '))} UTC</div>
<h1>One synthetic file's journey to the vault</h1>
<p>This page was written by the slice 2B code itself, running the whole passage once on this Mac with a synthetic test pattern. Nothing touched production, the network, the T7, the LaCie or Time Machine. Total time ${((Date.now() - t0) / 1000).toFixed(1)} s.</p>
<p class="${allMatch ? 'ok' : 'warn'}"><b>${allMatch ? 'Every fingerprint matches.' : 'A fingerprint does not match.'}</b></p>
${steps.map((x) => `<h2>${x.title}</h2><p>${x.body}</p>`).join('\n')}
<figure><img alt="The review copy: FFmpeg's synthetic colour test pattern" src="data:image/jpeg;base64,${preview.toString('base64')}"><figcaption>The review copy as a reviewer would see it: ${rc.header.kind}, ${(preview.length / 1024).toFixed(0)} KiB, decrypted for this page only.</figcaption></figure>
<h2>Fingerprints (SHA-256)</h2>
<table>${prints.map(([k, h]) => `<tr><td>${k}</td><td><code class="${h === s.sha256 ? 'ok' : 'warn'}">${h}</code></td></tr>`).join('')}</table>
<h2>The custody log</h2>
<p class="note">IDs, sizes, fingerprints and outcomes only. The original filename never appears.</p>
<ol>${events.map((e) => `<li><code>${esc(e.event)}</code> · ${esc(e.at.slice(11, 19))}${'bytes' in e ? ` · ${e.bytes} bytes` : ''}</li>`).join('')}</ol>
<h2>This Mac, today</h2><p>${machine}</p>
<h2>What this page does not show</h2>
<p class="note">Routes, the browser interface, the database, production, Hetty's access and real photographs are all later slices, each needing its own approval. The real vault folder on the T7 and its Time Machine inclusion are not set up yet.</p>
</main></body></html>`;
    const file = path.join(outDir, 'index.html');
    await fs.writeFile(file, html, { mode: 0o600 });
    console.log(JSON.stringify({ file, allMatch, steps: steps.length, events: events.length, stagedScan: stagedScan.length }));
  } finally {
    await b.cleanup();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
