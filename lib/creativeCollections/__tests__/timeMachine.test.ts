/**
 * Time Machine custody check (#2417, D3): fails closed on everything but a verified copy in a
 * completed backup. tmutil is replaced by a fake that serves a folder laid out as a backup.
 */
import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { createHash, randomBytes } from 'crypto';
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

import { backupPathFor, restoreAndCompare, timeMachineVerifier, type Run } from '../timeMachine';

let root: string, mount: string, snap: string, file: string, sha: string, bytes: number;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'cc-tm-'));
  mount = path.join(root, 'Volumes', 'Soullab Creative Vault');
  snap = path.join(root, 'tm', '2026-12-07-120000.backup', '2026-12-07-120000.backup');
  await fs.mkdir(mount, { recursive: true });
  const buf = randomBytes(200_000);
  file = path.join(mount, '20261206-abcdef0123456789.jpg');
  await fs.writeFile(file, buf);
  sha = createHash('sha256').update(buf).digest('hex');
  bytes = buf.length;
});
afterEach(() => fs.rm(root, { recursive: true, force: true }));

const inBackup = () => path.join(snap, 'Soullab Creative Vault', path.basename(file));
async function backUp(content?: Buffer) {
  await fs.mkdir(path.dirname(inBackup()), { recursive: true });
  if (content) await fs.writeFile(inBackup(), content);
  else await fs.copyFile(file, inBackup());
}
const tm = (over: Partial<Record<string, { code: number; stdout: string; stderr: string }>> = {}): Run => async (_cmd, args) => {
  if (over[args[0]]) return over[args[0]]!;
  if (args[0] === 'latestbackup') return { code: 0, stdout: snap + '\n', stderr: '' };
  if (args[0] === 'restore') {
    await fs.copyFile(args[1], args[2]);
    return { code: 0, stdout: '', stderr: '' };
  }
  return { code: 1, stdout: '', stderr: 'unexpected' };
};
const check = (run: Run) => timeMachineVerifier({ volumeMount: mount, run }).verify({ vaultPath: file, sha256: sha, bytes });

describe('Time Machine custody check', () => {
  it('verified only when the latest completed backup holds a matching copy', async () => {
    await backUp();
    expect(await check(tm())).toEqual({ status: 'verified', sha256: sha, backup: '2026-12-07-120000.backup' });
  });

  it('scheduled but not yet backed up: pending', async () => {
    await fs.mkdir(snap, { recursive: true });
    expect(await check(tm())).toEqual({ status: 'pending', reason: 'not yet in a completed backup' });
  });

  it('latest backup named but not mounted: unavailable, not "not yet backed up"', async () => {
    expect(await check(tm())).toEqual({ status: 'unavailable', reason: 'the latest backup is not mounted, so it cannot be read' });
  });

  it('no completed backup at all: pending', async () => {
    expect(await check(tm({ latestbackup: { code: 0, stdout: '\n', stderr: '' } }))).toMatchObject({ status: 'pending' });
  });

  it('Full Disk Access missing: unavailable, never verified', async () => {
    await backUp();
    const r = await check(tm({ latestbackup: { code: 80, stdout: '', stderr: 'tmutil: latestbackup requires Full Disk Access privileges.' } }));
    expect(r).toEqual({ status: 'unavailable', reason: 'backups cannot be read without Full Disk Access' });
  });

  it('backup drive missing or Time Machine silent: unavailable', async () => {
    expect(await check(tm({ latestbackup: { code: 1, stdout: '', stderr: 'No machine directory found for host.' } }))).toEqual({ status: 'unavailable', reason: 'backup drive not available' });
    expect(await check(tm({ latestbackup: { code: 1, stdout: '', stderr: '' } }))).toEqual({ status: 'unavailable', reason: 'Time Machine did not answer' });
    expect(await check(async () => { throw new Error('spawn failed'); })).toMatchObject({ status: 'unavailable' });
  });

  it('an incomplete or damaged copy in the backup: mismatch', async () => {
    const buf = await fs.readFile(file);
    await backUp(buf.subarray(0, buf.length - 1000)); // incomplete
    expect(await check(tm())).toMatchObject({ status: 'mismatch' });
    buf[10] ^= 1;
    await backUp(buf); // same length, damaged
    expect(await check(tm())).toMatchObject({ status: 'mismatch' });
  });

  it('a file outside the backed-up vault volume is never verified', async () => {
    const outside = path.join(root, 'elsewhere.jpg');
    await fs.writeFile(outside, 'x');
    const r = await timeMachineVerifier({ volumeMount: mount, run: tm() }).verify({ vaultPath: outside, sha256: sha, bytes });
    expect(r).toMatchObject({ status: 'unavailable' });
    expect(backupPathFor(snap, mount, path.join(mount, '..', 'x'))).toBeNull();
  });

  it('restore into an isolated folder matches, and the restored copy does not stay', async () => {
    await backUp();
    const iso = path.join(root, 'isolated');
    await fs.mkdir(iso);
    expect(await restoreAndCompare({ vaultPath: file, volumeMount: mount, expected: { sha256: sha, bytes }, isolatedDir: iso, run: tm() })).toEqual({ ok: true, backup: '2026-12-07-120000.backup' });
    expect(await fs.readdir(iso)).toEqual([]);
  });

  it('a damaged restore is refused, and it is removed too', async () => {
    const buf = await fs.readFile(file);
    buf[5] ^= 1;
    await backUp(buf);
    const iso = path.join(root, 'isolated');
    await fs.mkdir(iso);
    const r = await restoreAndCompare({ vaultPath: file, volumeMount: mount, expected: { sha256: sha, bytes }, isolatedDir: iso, run: tm() });
    expect(r.ok).toBe(false);
    expect(await fs.readdir(iso)).toEqual([]);
  });
});
