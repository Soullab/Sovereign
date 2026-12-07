/**
 * Creative Collections custody worker core (#2417 slice 2B; vault ruling, D1, D3).
 *
 * Runs on the Mac Studio only. Pull-only: it reads sealed staging and writes to the vault and
 * its backup; nothing ever calls in. In slice 2B staging is a local folder standing in for
 * production; slice 2C replaces folderStaging with a scoped pull client.
 *
 * One job, every step repeatable (a half-finished job restarts from its last verified step):
 *
 *   volumes encrypted and present? → resource gate → all pieces staged? → open manifest
 *   → open each piece into the vault (.part), fingerprint, rename, read-only → read back
 *   → copy to backup, read back separately → custody_verified → release staging → preserved
 *
 * Fails safe. A missing or unencrypted vault or backup, or a closed gate, refuses the job and
 * writes nothing anywhere. There is no fallback location. Staging waits (48 h notice, 7 days).
 * Custody is complete only when both copies are read back and match the fingerprint sealed
 * at upload; only then is staging released.
 *
 * Events are append-only and carry IDs, sizes, fingerprints and outcomes: never a filename,
 * caption or content (enforced by EventLog).
 */
import { execFile } from 'child_process';
import { createHash } from 'crypto';
import { constants as fsc, promises as fs } from 'fs';
import path from 'path';
import { promisify } from 'util';

import { safeGate, type GateResult } from './resourceGate';
import type { BackupVerifier } from './timeMachine';
import {
  openContext,
  openManifest,
  openPiece,
  parseHeader,
  SealIntegrityError,
  type OriginalManifest,
  type SealedHeader,
  type VaultKeyPair,
} from './seal';

const run = promisify(execFile);
const HOUR = 3600_000;
export const NOTICE_AFTER_MS = 48 * HOUR;
export const STAGING_WAIT_MS = 7 * 24 * HOUR;
export const ABANDONED_UPLOAD_MS = 24 * HOUR;

// ── Events ─────────────────────────────────────────────────────────────────────

const FORBIDDEN_EVENT_KEYS = /name|caption|title|note|content|path|text/i;

export interface CustodyEvent {
  event: string;
  id: string;
  [k: string]: string | number | boolean | null | string[] | number[];
}

export class EventLog {
  constructor(private readonly file: string, private readonly now: () => Date = () => new Date()) {}

  async append(e: CustodyEvent): Promise<void> {
    for (const k of Object.keys(e)) {
      if (FORBIDDEN_EVENT_KEYS.test(k)) throw new Error(`event field "${k}" is not allowed in the custody log`);
    }
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    await fs.appendFile(this.file, JSON.stringify({ at: this.now().toISOString(), ...e }) + '\n', { mode: 0o600 });
  }

  async read(): Promise<Array<CustodyEvent & { at: string }>> {
    try {
      return (await fs.readFile(this.file, 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw e;
    }
  }
}

// ── Staging (slice 2B: a local folder standing in for production) ────────────────

export interface StagingStore {
  ids(): Promise<string[]>;
  header(id: string): Promise<string | null>;
  manifest(id: string): Promise<Uint8Array | null>;
  hasPiece(id: string, index: number): Promise<boolean>;
  piece(id: string, index: number): Promise<Uint8Array>;
  stagedAt(id: string): Promise<Date | null>;
  /** Called only after custody is verified; the proof lets a remote staging check it too. */
  release(id: string, proof?: CustodyProof): Promise<void>;
}

export interface CustodyProof {
  sha256: string;
  vaultSha256: string;
  backupSha256: string;
  bytes: number;
}

export interface FolderStaging extends StagingStore {
  dir: string;
  putHeader(h: SealedHeader, stagedAt?: Date): Promise<void>;
  putPiece(id: string, index: number, sealed: Uint8Array): Promise<void>;
  putManifest(id: string, sealed: Uint8Array): Promise<void>;
}

const safeId = (id: string) => {
  if (!/^[0-9a-f]{32}$/.test(id)) throw new Error('malformed staging id');
  return id;
};
const pieceFile = (i: number) => `p-${String(i).padStart(6, '0')}.sealed`;

async function readOrNull(p: string): Promise<Buffer | null> {
  try {
    return await fs.readFile(p);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
}

export function folderStaging(dir: string): FolderStaging {
  const d = (id: string) => path.join(dir, safeId(id));
  return {
    dir,
    async ids() {
      try {
        return (await fs.readdir(dir)).filter((n) => /^[0-9a-f]{32}$/.test(n));
      } catch {
        return [];
      }
    },
    async header(id) {
      return (await readOrNull(path.join(d(id), 'header.json')))?.toString('utf8') ?? null;
    },
    async manifest(id) {
      const b = await readOrNull(path.join(d(id), 'manifest.sealed'));
      return b ? new Uint8Array(b) : null;
    },
    async hasPiece(id, i) {
      try {
        await fs.access(path.join(d(id), pieceFile(i)));
        return true;
      } catch {
        return false;
      }
    },
    async piece(id, i) {
      return new Uint8Array(await fs.readFile(path.join(d(id), pieceFile(i))));
    },
    async stagedAt(id) {
      const b = await readOrNull(path.join(d(id), 'staged-at'));
      return b ? new Date(b.toString('utf8').trim()) : null;
    },
    async release(id) {
      await fs.rm(d(id), { recursive: true, force: true });
    },
    async putHeader(h, stagedAt = new Date()) {
      await fs.mkdir(d(h.id), { recursive: true, mode: 0o700 });
      await fs.writeFile(path.join(d(h.id), 'header.json'), JSON.stringify(h), { mode: 0o600 });
      await fs.writeFile(path.join(d(h.id), 'staged-at'), stagedAt.toISOString(), { mode: 0o600 });
    },
    async putPiece(id, i, sealed) {
      await fs.writeFile(path.join(d(id), pieceFile(i)), sealed, { mode: 0o600 });
    },
    async putManifest(id, sealed) {
      await fs.writeFile(path.join(d(id), 'manifest.sealed'), sealed, { mode: 0o600 });
    },
  };
}

// ── Volumes ────────────────────────────────────────────────────────────────────

export type VolumeCheck = (dir: string) => Promise<{ ok: boolean; reason?: string }>;

/** macOS: the folder must exist, be writable, and sit on a FileVault (encrypted APFS) volume. */
export const macEncryptedVolumeCheck: VolumeCheck = async (dir) => {
  try {
    await fs.access(dir, fsc.W_OK);
  } catch {
    return { ok: false, reason: 'not mounted or not writable' };
  }
  try {
    // diskutil only answers for a mount point or device, not a folder inside it, so find the
    // folder's mount point first (it may contain spaces: "/Volumes/T7 Shield").
    const { stdout: df } = await run('df', ['-P', dir]);
    const m = /^\S+\s+\d+\s+\d+\s+\d+\s+\d+%\s+(.+)$/.exec(df.trim().split('\n').pop() ?? '');
    if (!m) return { ok: false, reason: 'could not find the volume' };
    const { stdout } = await run('diskutil', ['info', '-plist', m[1]]);
    const fileVault = /<key>FileVault<\/key>\s*<true\/>/.test(stdout);
    return fileVault ? { ok: true } : { ok: false, reason: 'volume does not report FileVault' };
  } catch {
    return { ok: false, reason: 'could not read volume encryption' };
  }
};

/** Which physical drive holds a folder ("disk6"), so the vault and its backup are never on one drive. */
export type DriveOf = (dir: string) => Promise<string | null>;

export const macDriveOf: DriveOf = async (dir) => {
  try {
    const { stdout: df } = await run('df', ['-P', dir]);
    const m = /^(\S+)\s+\d+\s+\d+\s+\d+\s+\d+%\s+.+$/.exec(df.trim().split('\n').pop() ?? '');
    if (!m) return null;
    const { stdout } = await run('diskutil', ['info', m[1]]);
    const store = /APFS Physical Store:\s+(disk\d+)/.exec(stdout) ?? /Part of Whole:\s+(disk\d+)/.exec(stdout);
    return store ? store[1] : null;
  } catch {
    return null;
  }
};

/** Refusal reasons if the vault and backup are not provably on different drives. */
export async function separateDrives(driveOf: DriveOf, vaultDir: string, backupDir: string): Promise<string[]> {
  const [a, b] = await Promise.all([driveOf(vaultDir).catch(() => null), driveOf(backupDir).catch(() => null)]);
  if (!a || !b) return ['could not tell which drives hold the vault and the backup'];
  if (a === b) return ['the vault and the backup are on the same drive'];
  return [];
}

// ── Fingerprints ───────────────────────────────────────────────────────────────

export async function sha256File(p: string): Promise<{ sha256: string; bytes: number }> {
  const h = createHash('sha256');
  const fh = await fs.open(p, 'r');
  let bytes = 0;
  try {
    const chunk = Buffer.alloc(4 * 1024 * 1024);
    for (;;) {
      const { bytesRead } = await fh.read(chunk, 0, chunk.length, null);
      if (!bytesRead) break;
      h.update(chunk.subarray(0, bytesRead));
      bytes += bytesRead;
    }
  } finally {
    await fh.close();
  }
  return { sha256: h.digest('hex'), bytes };
}

/** Reads the copy back from disk and compares it with the fingerprint sealed at upload. */
export async function verifyCopy(p: string, m: { sha256: string; bytes: number }): Promise<{ ok: boolean; sha256: string }> {
  const got = await sha256File(p);
  return { ok: got.sha256 === m.sha256 && got.bytes === m.bytes, sha256: got.sha256 };
}

async function exists(p: string): Promise<boolean> {
  try {
    await fs.lstat(p);
    return true;
  } catch {
    return false;
  }
}

async function fsyncDir(dir: string) {
  const fh = await fs.open(dir, 'r');
  try {
    await fh.sync();
  } catch {
    /* some filesystems refuse a directory fsync; the file itself was synced */
  } finally {
    await fh.close();
  }
}

/** Vault filename: date, fingerprint, extension. The original name stays in the sealed manifest only. */
export function vaultNameFor(m: OriginalManifest, now: Date): string {
  const d = new Date(m.lastModified ?? now.getTime());
  const day = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  const ext = path.extname(m.name).toLowerCase();
  return `${day}-${m.sha256.slice(0, 16)}${/^\.[a-z0-9]{1,5}$/.test(ext) ? ext : ''}`;
}

// ── The job ────────────────────────────────────────────────────────────────────

export type CopyFn = (from: string, to: string) => Promise<void>;

/**
 * Default copy: stream into a new file (never replacing one), then fsync it. Written by hand
 * rather than copyFile, which would carry the vault copy's read-only mode onto the new file.
 */
export const fsyncCopy: CopyFn = async (from, to) => {
  const src = await fs.open(from, 'r');
  const dst = await fs.open(to, 'wx', 0o600);
  try {
    const chunk = Buffer.alloc(4 * 1024 * 1024);
    for (;;) {
      const { bytesRead } = await src.read(chunk, 0, chunk.length, null);
      if (!bytesRead) break;
      await dst.write(chunk.subarray(0, bytesRead));
    }
    await dst.sync();
  } finally {
    await src.close();
    await dst.close();
  }
};

export interface CustodyDeps {
  vault: VaultKeyPair;
  staging: StagingStore;
  vaultDir: string;
  backupDir: string;
  checkVolume: VolumeCheck;
  gate: () => Promise<GateResult>;
  events: EventLog;
  /** How bytes reach the backup device. Injected in tests to model a faulty device. */
  copyToBackup?: CopyFn;
  /**
   * D3 mode: the backup is Time Machine. When set, the worker writes no backup copy itself;
   * staging is released only once the latest completed backup holds a matching copy.
   */
  backupVerifier?: BackupVerifier;
  /** When set, the vault and backup must be on different physical drives (fails closed). */
  driveOf?: DriveOf;
  now?: () => Date;
}

export type CustodyOutcome =
  | { status: 'refused'; reasons: string[] }
  | { status: 'waiting'; missing: string[] }
  | { status: 'integrity_failed'; where: 'staging' | 'vault' | 'backup'; detail: string }
  | { status: 'preserved'; sha256: string; bytes: number; vaultName: string; mediaType: string };

async function refuse(deps: CustodyDeps, id: string, reasons: string[]): Promise<CustodyOutcome> {
  await deps.events.append({ event: 'refused', id, reasons });
  return { status: 'refused', reasons };
}

async function fail(
  deps: CustodyDeps,
  id: string,
  where: 'staging' | 'vault' | 'backup',
  detail: string,
): Promise<CustodyOutcome> {
  await deps.events.append({ event: 'integrity_failed', id, where, detail });
  return { status: 'integrity_failed', where, detail };
}

export async function runCustodyJob(id: string, deps: CustodyDeps): Promise<CustodyOutcome> {
  const now = deps.now ?? (() => new Date());
  safeId(id);

  // 1. Both volumes present and encrypted, or nothing happens.
  const v = await deps.checkVolume(deps.vaultDir);
  if (!v.ok) return refuse(deps, id, [`vault: ${v.reason ?? 'unavailable'}`]);
  const b = await deps.checkVolume(deps.backupDir);
  if (!b.ok) return refuse(deps, id, [`backup: ${b.reason ?? 'unavailable'}`]);
  if (deps.driveOf) {
    const apart = await separateDrives(deps.driveOf, deps.vaultDir, deps.backupDir);
    if (apart.length) return refuse(deps, id, apart);
  }

  // 2. The machine has room.
  const g = await safeGate(deps.gate);
  if (!g.ok) return refuse(deps, id, g.reasons);

  // 3. Everything staged?
  const headerJson = await deps.staging.header(id);
  if (!headerJson) return { status: 'waiting', missing: ['header'] };
  let header: SealedHeader;
  try {
    header = parseHeader(headerJson);
  } catch (e) {
    return fail(deps, id, 'staging', (e as Error).message);
  }
  if (header.id !== id) return fail(deps, id, 'staging', 'header id does not match its folder');
  const missing: string[] = [];
  const sealedManifest = await deps.staging.manifest(id);
  if (!sealedManifest) missing.push('manifest');
  for (let i = 0; i < header.pieceCount; i++) if (!(await deps.staging.hasPiece(id, i))) missing.push(`piece ${i}`);
  if (missing.length) {
    await deps.events.append({ event: 'waiting', id, missingCount: missing.length });
    return { status: 'waiting', missing };
  }

  // 4. Open the manifest (inside the worker only).
  let m: OriginalManifest;
  let ctx;
  try {
    ctx = await openContext(header, deps.vault);
    m = await openManifest(ctx, sealedManifest!);
  } catch (e) {
    return fail(deps, id, 'staging', (e as Error).message);
  }
  const vaultName = vaultNameFor(m, now());
  const vaultPath = path.join(deps.vaultDir, vaultName);
  const backupPath = path.join(deps.backupDir, vaultName);

  // 5. Open into the vault, unless an earlier run already did.
  if (!(await exists(vaultPath))) {
    const part = path.join(deps.vaultDir, `.incoming-${id}.part`);
    await fs.rm(part, { force: true });
    const fh = await fs.open(part, 'wx', 0o600);
    const h = createHash('sha256');
    let bytes = 0;
    try {
      for (let i = 0; i < header.pieceCount; i++) {
        const plain = await openPiece(ctx, i, await deps.staging.piece(id, i));
        h.update(plain);
        bytes += plain.length;
        await fh.write(plain);
      }
      await fh.sync();
    } catch (e) {
      await fh.close();
      await fs.rm(part, { force: true });
      if (e instanceof SealIntegrityError) return fail(deps, id, 'staging', e.message);
      throw e;
    }
    await fh.close();
    if (h.digest('hex') !== m.sha256 || bytes !== m.bytes) {
      await fs.rm(part, { force: true });
      return fail(deps, id, 'staging', 'opened bytes do not match the sealed fingerprint');
    }
    await fs.rename(part, vaultPath);
    await fs.chmod(vaultPath, 0o444);
    await fsyncDir(deps.vaultDir);
    await deps.events.append({ event: 'vault_written', id, bytes: m.bytes, sha256: m.sha256 });
  }
  const vaultCheck = await verifyCopy(vaultPath, m);
  if (!vaultCheck.ok) return fail(deps, id, 'vault', `vault copy reads back as ${vaultCheck.sha256.slice(0, 16)}`);

  // 6. Back up. Time Machine mode (D3): wait for a completed backup that holds a matching copy.
  let backupSha256: string;
  if (deps.backupVerifier) {
    const bv = await deps.backupVerifier.verify({ vaultPath, sha256: m.sha256, bytes: m.bytes });
    if (bv.status === 'mismatch') return fail(deps, id, 'backup', bv.reason);
    if (bv.status !== 'verified') {
      await deps.events.append({ event: 'awaiting_backup', id, reason: bv.reason });
      return { status: 'waiting', missing: [`backup: ${bv.reason}`] };
    }
    await deps.events.append({ event: 'backup_written', id, bytes: m.bytes });
    backupSha256 = bv.sha256;
  } else {
  // Folder mode (slice 2B): copy, unless an earlier run already did, then read it back separately.
  if (!(await exists(backupPath))) {
    const part = path.join(deps.backupDir, `.incoming-${id}.part`);
    await fs.rm(part, { force: true });
    await (deps.copyToBackup ?? fsyncCopy)(vaultPath, part);
    await fs.rename(part, backupPath);
    await fs.chmod(backupPath, 0o444);
    await fsyncDir(deps.backupDir);
    await deps.events.append({ event: 'backup_written', id, bytes: m.bytes });
  }
  const backupCheck = await verifyCopy(backupPath, m);
  if (!backupCheck.ok) return fail(deps, id, 'backup', `backup copy reads back as ${backupCheck.sha256.slice(0, 16)}`);
  backupSha256 = backupCheck.sha256;
  }

  // 7. Custody complete: only now may staging go.
  await deps.events.append({
    event: 'custody_verified',
    id,
    sha256: m.sha256,
    vaultSha256: vaultCheck.sha256,
    backupSha256,
    bytes: m.bytes,
  });
  await deps.staging.release(id, { sha256: m.sha256, vaultSha256: vaultCheck.sha256, backupSha256, bytes: m.bytes });
  await deps.events.append({ event: 'preserved', id });
  return { status: 'preserved', sha256: m.sha256, bytes: m.bytes, vaultName, mediaType: m.type };
}

// ── Recovery ───────────────────────────────────────────────────────────────────

/** Restore a vault original from the backup, verifying the backup before and the vault copy after. */
export async function restoreFromBackup(opts: {
  vaultName: string;
  expected: { sha256: string; bytes: number };
  vaultDir: string;
  backupDir: string;
  checkVolume: VolumeCheck;
  events: EventLog;
  id: string;
}): Promise<{ ok: boolean; reason?: string }> {
  const name = path.basename(opts.vaultName);
  const from = path.join(opts.backupDir, name);
  const to = path.join(opts.vaultDir, name);
  const v = await opts.checkVolume(opts.vaultDir);
  if (!v.ok) return { ok: false, reason: `vault: ${v.reason}` };
  if (await exists(to)) return { ok: false, reason: 'the vault already holds this original' };
  const src = await verifyCopy(from, opts.expected);
  if (!src.ok) {
    await opts.events.append({ event: 'restore_refused', id: opts.id, reason: 'backup does not match the fingerprint' });
    return { ok: false, reason: 'backup does not match the fingerprint' };
  }
  const part = path.join(opts.vaultDir, `.restore-${opts.id}.part`);
  await fs.rm(part, { force: true });
  await fsyncCopy(from, part);
  await fs.rename(part, to);
  await fs.chmod(to, 0o444);
  const after = await verifyCopy(to, opts.expected);
  if (!after.ok) return { ok: false, reason: 'restored copy does not match the fingerprint' };
  await opts.events.append({ event: 'restored', id: opts.id, sha256: after.sha256 });
  return { ok: true };
}

// ── Waiting and abandoned uploads ──────────────────────────────────────────────

/** Staged and complete, but the worker could not take it yet. One quiet notice after 48 h. */
export function assessWaiting(
  stagedAt: Date,
  now: Date,
  alreadyNotified: boolean,
): { state: 'waiting' | 'overdue'; notify: boolean } {
  const age = now.getTime() - stagedAt.getTime();
  return {
    state: age >= STAGING_WAIT_MS ? 'overdue' : 'waiting',
    notify: !alreadyNotified && age >= NOTICE_AFTER_MS,
  };
}

/**
 * Purge uploads left unfinished (header without every piece and the manifest) for 24 hours.
 * A complete upload is never purged here: it waits for the vault (assessWaiting).
 */
export async function purgeAbandoned(staging: StagingStore, now: Date, events: EventLog): Promise<string[]> {
  const purged: string[] = [];
  for (const id of await staging.ids()) {
    const at = await staging.stagedAt(id);
    if (!at || now.getTime() - at.getTime() < ABANDONED_UPLOAD_MS) continue;
    const hj = await staging.header(id);
    let complete = false;
    if (hj) {
      try {
        const h = parseHeader(hj);
        complete = (await staging.manifest(id)) !== null;
        for (let i = 0; complete && i < h.pieceCount; i++) complete = await staging.hasPiece(id, i);
      } catch {
        complete = false;
      }
    }
    if (complete) continue;
    await staging.release(id);
    await events.append({ event: 'abandoned_upload_purged', id });
    purged.push(id);
  }
  return purged;
}
