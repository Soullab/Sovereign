/**
 * Time Machine custody check for Creative Collections (#2417, ruling D3).
 *
 * D3: the backup is Time Machine on an encrypted, versioned drive, with the vault (its own
 * encrypted APFS volume) included. Time Machine copies on its own schedule, so a backup that
 * is scheduled or in progress is not custody. An original counts as backed up only when the
 * latest COMPLETED backup holds a copy whose SHA-256 and size match.
 *
 * Every other answer fails closed: Time Machine unreadable, no completed backup yet, the file
 * not in it yet → "pending" or "unavailable", and staging stays where it is. A copy in the
 * backup that does not match → "mismatch", reported as an integrity failure.
 *
 * Reading backups needs Full Disk Access for the process that runs this. Without it tmutil
 * refuses, and the answer is "unavailable". This module never changes Time Machine settings
 * and never starts a backup.
 */
import { execFile } from 'child_process';
import { createReadStream, promises as fs } from 'fs';
import { createHash } from 'crypto';
import path from 'path';

export type BackupVerdict =
  | { status: 'verified'; sha256: string; backup: string }
  | { status: 'pending'; reason: string }
  | { status: 'unavailable'; reason: string }
  | { status: 'mismatch'; reason: string };

export interface BackupVerifier {
  verify(f: { vaultPath: string; sha256: string; bytes: number }): Promise<BackupVerdict>;
}

export type Run = (cmd: string, args: string[]) => Promise<{ code: number; stdout: string; stderr: string }>;

const runReal: Run = (cmd, args) =>
  new Promise((resolve) =>
    execFile(cmd, args, { timeout: 30_000, maxBuffer: 1 << 20 }, (err, stdout, stderr) =>
      resolve({ code: err ? (typeof (err as { code?: unknown }).code === 'number' ? ((err as { code: number }).code) : 1) : 0, stdout: String(stdout), stderr: String(stderr) }),
    ),
  );

async function hashFile(p: string): Promise<{ sha256: string; bytes: number }> {
  const h = createHash('sha256');
  let bytes = 0;
  for await (const chunk of createReadStream(p)) {
    h.update(chunk as Buffer);
    bytes += (chunk as Buffer).length;
  }
  return { sha256: h.digest('hex'), bytes };
}

/** Where a file on an included volume appears inside a completed backup. */
export function backupPathFor(latestBackup: string, volumeMount: string, vaultPath: string): string | null {
  const rel = path.relative(volumeMount, vaultPath);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return path.join(latestBackup, path.basename(volumeMount), rel);
}

export function timeMachineVerifier(opts: { volumeMount: string; run?: Run; tmutil?: string }): BackupVerifier {
  const run = opts.run ?? runReal;
  const tmutil = opts.tmutil ?? '/usr/bin/tmutil';
  return {
    async verify(f) {
      try {
        const latest = await run(tmutil, ['latestbackup']);
        if (latest.code !== 0) {
          const why = /Full Disk Access/i.test(latest.stderr + latest.stdout)
            ? 'backups cannot be read without Full Disk Access'
            : /No (machine|backup)|not available|Unable/i.test(latest.stderr + latest.stdout)
              ? 'backup drive not available'
              : 'Time Machine did not answer';
          return { status: 'unavailable', reason: why };
        }
        const root = latest.stdout.trim().split('\n').pop()?.trim() ?? '';
        if (!root) return { status: 'pending', reason: 'no completed backup yet' };
        // On APFS, tmutil names the latest backup even when its snapshot is not mounted. A path
        // that cannot be opened says nothing about whether the file is in it.
        try {
          await fs.access(root);
        } catch {
          return { status: 'unavailable', reason: 'the latest backup is not mounted, so it cannot be read' };
        }
        const inBackup = backupPathFor(root, opts.volumeMount, f.vaultPath);
        if (!inBackup) return { status: 'unavailable', reason: 'the original is not on the backed-up vault volume' };
        try {
          await fs.access(inBackup);
        } catch {
          return { status: 'pending', reason: 'not yet in a completed backup' };
        }
        const got = await hashFile(inBackup);
        if (got.sha256 !== f.sha256 || got.bytes !== f.bytes) {
          return { status: 'mismatch', reason: `backup copy reads back as ${got.sha256.slice(0, 16)}` };
        }
        return { status: 'verified', sha256: got.sha256, backup: path.basename(root) };
      } catch (e) {
        return { status: 'unavailable', reason: `backup check failed: ${(e as Error).message}` };
      }
    },
  };
}

/**
 * Restore one file from the latest completed backup into an isolated folder and compare it.
 * Used for qualification only; the restored copy is checked and then removed.
 */
export async function restoreAndCompare(opts: {
  vaultPath: string;
  volumeMount: string;
  expected: { sha256: string; bytes: number };
  isolatedDir: string;
  run?: Run;
  tmutil?: string;
}): Promise<{ ok: boolean; reason?: string; backup?: string }> {
  const run = opts.run ?? runReal;
  const tmutil = opts.tmutil ?? '/usr/bin/tmutil';
  const latest = await run(tmutil, ['latestbackup']);
  if (latest.code !== 0) return { ok: false, reason: 'Time Machine backups cannot be read' };
  const root = latest.stdout.trim().split('\n').pop()?.trim() ?? '';
  const src = root ? backupPathFor(root, opts.volumeMount, opts.vaultPath) : null;
  if (!src) return { ok: false, reason: 'no completed backup holds this file' };
  const dest = path.join(opts.isolatedDir, path.basename(opts.vaultPath));
  const r = await run(tmutil, ['restore', src, dest]);
  if (r.code !== 0) return { ok: false, reason: 'restore failed' };
  try {
    const got = await hashFile(dest);
    if (got.sha256 !== opts.expected.sha256 || got.bytes !== opts.expected.bytes) {
      return { ok: false, reason: `restored copy reads back as ${got.sha256.slice(0, 16)}` };
    }
    return { ok: true, backup: path.basename(root) };
  } finally {
    await fs.chmod(dest, 0o600).catch(() => undefined);
    await fs.rm(dest, { force: true });
  }
}
