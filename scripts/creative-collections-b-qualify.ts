/**
 * Creative Collections — custody qualification on the real drives (#2417, D3 as amended: option B).
 * Synthetic files only. Local; no network, no production, no worker activation.
 *
 * One custody pass with the accepted #1913 limits: a synthetic photograph is sealed into a temporary
 * staging folder, then the 2B/2C custody core opens it into the vault volume, writes the second copy
 * to the backup volume, reads both back and compares. Then a recovery drill restores the backup copy
 * into an isolated temporary folder and compares it. Prints a sanitized outcome only.
 *
 *   npx tsx scripts/creative-collections-b-qualify.ts
 */
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

import { makeBench, syntheticJpeg } from '../lib/creativeCollections/__tests__/scenarios';
import * as gate from '../lib/creativeCollections/resourceGate';
import * as review from '../lib/creativeCollections/reviewCopy';
import * as scan from '../lib/creativeCollections/plaintextScan';
import * as seal from '../lib/creativeCollections/seal';
import * as sha from '../lib/creativeCollections/sha256';
import * as worker from '../lib/creativeCollections/worker';

const VAULT = '/Volumes/Soullab Creative Vault/qualification';
const BACKUP = '/Volumes/Soullab Creative Backup/qualification';
const GiB = 2 ** 30;

async function main() {
  for (const d of [VAULT, BACKUP]) await fs.mkdir(d, { recursive: true, mode: 0o700 });
  const b = await makeBench({ seal, worker, gate, scan, review, sha });
  try {
    const s = await syntheticJpeg(b.inbox);
    const { id } = await b.upload(s);

    const thresholds: gate.GateThresholds = {
      maxPressureLevel: 1,
      maxSwapOuts: 0,
      minFreeBytes: { internal: 35 * GiB, vault: 50 * GiB, backup: 50 * GiB },
      minAvailableMemoryBytes: 6 * GiB,
      standAside: ['next build', 'xcodebuild', 'ComfyUI', 'mflux-generate'],
    };
    const take = () => gate.sampleMacResources({ internal: '/', vault: VAULT, backup: BACKUP }, 10, thresholds.standAside ?? []);
    const job = await worker.runCustodyJob(id, {
      ...b.deps(),
      vaultDir: VAULT,
      backupDir: BACKUP,
      checkVolume: worker.macEncryptedVolumeCheck,
      driveOf: worker.macDriveOf,
      gate: async () => gate.evaluateGate(await take(), thresholds),
    });
    console.log(`custody pass: ${job.status}${job.status === 'refused' ? ` (${job.reasons.join('; ')})` : ''}`);
    if (job.status !== 'preserved') return void (process.exitCode = 2);

    const v = await worker.sha256File(path.join(VAULT, job.vaultName));
    const k = await worker.sha256File(path.join(BACKUP, job.vaultName));
    console.log(`vault copy matches original: ${v.sha256 === s.sha256 && v.bytes === s.bytes}`);
    console.log(`backup copy matches original: ${k.sha256 === s.sha256 && k.bytes === s.bytes}`);
    console.log(`staging released only after both: ${(await b.staging.ids()).includes(id) === false}`);

    const iso = await fs.mkdtemp(path.join(os.tmpdir(), 'cc-b-restore-'));
    try {
      const r = await worker.restoreFromBackup({
        vaultName: job.vaultName,
        expected: { sha256: s.sha256, bytes: s.bytes },
        vaultDir: iso,
        backupDir: BACKUP,
        checkVolume: async () => ({ ok: true }),
        events: b.events,
        id,
      });
      console.log(`recovery drill (backup → isolated folder): ${r.ok ? 'match' : `FAILED (${r.reason})`}`);
    } finally {
      await fs.rm(iso, { recursive: true, force: true });
    }
    console.log(`fingerprint: ${s.sha256}`);
  } finally {
    await b.cleanup();
  }
}

main().catch((e) => {
  console.error(`qualification stopped: ${(e as Error).message}`);
  process.exitCode = 1;
});
