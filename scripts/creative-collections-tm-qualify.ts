/**
 * Creative Collections — Time Machine custody qualification (#2417, D3). Synthetic files only.
 *
 * Checks that the latest COMPLETED Time Machine backup holds a matching copy of one synthetic
 * file from the vault's qualification folder, then restores it into an isolated temporary
 * folder, compares SHA-256 and size, and removes the restored copy.
 *
 * Reading backups needs Full Disk Access for the app running this (e.g. Terminal). It never
 * changes Time Machine settings and never starts a backup. Prints a sanitized outcome only.
 *
 *   npx tsx scripts/creative-collections-tm-qualify.ts <file in qualification/> <expected sha256>
 */
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

import { restoreAndCompare, timeMachineVerifier } from '../lib/creativeCollections/timeMachine';

const VAULT = '/Volumes/Soullab Creative Vault';
const QUAL = path.join(VAULT, 'qualification');

async function main() {
  const [file, sha] = process.argv.slice(2);
  if (!file || !/^[0-9a-f]{64}$/.test(sha ?? '')) throw new Error('usage: <file in qualification/> <expected sha256>');
  const real = await fs.realpath(file);
  if (path.dirname(real) !== QUAL || !/^synthetic-/.test(path.basename(real))) throw new Error('only synthetic files in the vault qualification folder');
  const bytes = (await fs.stat(real)).size;

  const verdict = await timeMachineVerifier({ volumeMount: VAULT }).verify({ vaultPath: real, sha256: sha, bytes });
  console.log(`backup check: ${verdict.status}${'reason' in verdict ? ` (${verdict.reason})` : ''}`);
  if (verdict.status !== 'verified') return void (process.exitCode = 2);

  const iso = await fs.mkdtemp(path.join(os.tmpdir(), 'cc-tm-restore-'));
  try {
    const r = await restoreAndCompare({ vaultPath: real, volumeMount: VAULT, expected: { sha256: sha, bytes }, isolatedDir: iso });
    console.log(`restore and compare: ${r.ok ? 'match' : `FAILED (${r.reason})`}`);
    console.log(`isolated folder left empty: ${(await fs.readdir(iso)).length === 0}`);
    if (!r.ok) process.exitCode = 3;
  } finally {
    await fs.rm(iso, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(`qualification refused: ${(e as Error).message}`);
  process.exitCode = 1;
});
