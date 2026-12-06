/**
 * Slice 2B acceptance scenarios (#2417). Synthetic files only, made at test time in a
 * temporary folder; no real photographs, no network, no production, no T7/LaCie/Time Machine.
 *
 * Every scenario takes the module set it runs against, so the same scenario runs twice:
 * against the real code (it must pass) and against a deliberately broken copy (it must fail).
 * See mutants.test.ts. A scenario signals failure by throwing.
 */
import { execFileSync } from 'child_process';
import { createHash, randomBytes } from 'crypto';
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

import type * as SealMod from '../seal';
import type * as WorkerMod from '../worker';
import type * as GateMod from '../resourceGate';
import type * as ScanMod from '../plaintextScan';
import type * as ReviewMod from '../reviewCopy';
import type * as ShaMod from '../sha256';

export interface Mods {
  seal: typeof SealMod;
  worker: typeof WorkerMod;
  gate: typeof GateMod;
  scan: typeof ScanMod;
  review: typeof ReviewMod;
  sha: typeof ShaMod;
}

export function check(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`check failed: ${msg}`);
}

const PIECE = 32 * 1024; // small pieces so synthetic files span several

// ── Synthetic files ────────────────────────────────────────────────────────────

export interface Synthetic {
  file: string;
  name: string;
  type: string;
  canary: string;
  sha256: string;
  bytes: number;
}

/** A real JPEG from FFmpeg's test pattern, with a comment segment carrying a canary and an EXIF block. */
export async function syntheticJpeg(dir: string, label = 'synthetic-ink'): Promise<Synthetic> {
  const raw = path.join(dir, `${label}.raw.jpg`);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=2400x1600', '-frames:v', '1', '-q:v', '2', raw]);
  const base = await fs.readFile(raw);
  await fs.rm(raw);
  const canary = `SOULLAB-CANARY-${randomBytes(12).toString('hex')}`;
  const seg = (marker: number, body: Buffer) => {
    const len = Buffer.alloc(2);
    len.writeUInt16BE(body.length + 2);
    return Buffer.concat([Buffer.from([0xff, marker]), len, body]);
  };
  const exif = seg(0xe1, Buffer.concat([Buffer.from('Exif\0\0'), Buffer.from(`GPS ${canary}`)]));
  const com = seg(0xfe, Buffer.from(canary));
  const jpeg = Buffer.concat([base.subarray(0, 2), exif, com, base.subarray(2), Buffer.from(canary)]);
  const name = `${label}-${canary.slice(-6)}.jpg`;
  const file = path.join(dir, name);
  await fs.writeFile(file, jpeg);
  return { file, name, type: 'image/jpeg', canary, sha256: createHash('sha256').update(jpeg).digest('hex'), bytes: jpeg.length };
}

/** A two-second synthetic video with a sound track and a title tag carrying the canary. */
export async function syntheticVideo(dir: string): Promise<Synthetic> {
  const canary = `SOULLAB-CANARY-${randomBytes(12).toString('hex')}`;
  const name = `synthetic-ink-drop-${canary.slice(-6)}.mov`;
  const file = path.join(dir, name);
  execFileSync('ffmpeg', [
    '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=24', '-f', 'lavfi', '-i', 'sine=frequency=440',
    '-t', '2', '-metadata', `title=${canary}`, '-metadata', `comment=${canary}`, '-c:v', 'libx264', '-preset', 'ultrafast',
    '-c:a', 'aac', '-shortest', file,
  ]);
  const b = await fs.readFile(file);
  return { file, name, type: 'video/quicktime', canary, sha256: createHash('sha256').update(b).digest('hex'), bytes: b.length };
}

export function nodeSource(s: Synthetic) {
  return {
    name: s.name,
    type: s.type,
    size: s.bytes,
    lastModified: Date.UTC(2026, 11, 6, 12),
    read: async (offset: number, length: number) => {
      const fh = await fs.open(s.file, 'r');
      try {
        const b = Buffer.alloc(length);
        const { bytesRead } = await fh.read(b, 0, length, offset);
        return new Uint8Array(b.subarray(0, bytesRead));
      } finally {
        await fh.close();
      }
    },
  };
}

// ── A test bench: staging, vault, backup, events, all inside one temp root ──────

export interface Bench {
  root: string;
  inbox: string;
  stagingDir: string;
  vaultDir: string;
  backupDir: string;
  reviewDir: string;
  tmpDir: string;
  eventsFile: string;
  m: Mods;
  vault: SealMod.VaultKeyPair;
  staging: WorkerMod.FolderStaging;
  events: WorkerMod.EventLog;
  volumesOk: Set<string>;
  deps(over?: Partial<WorkerMod.CustodyDeps>): WorkerMod.CustodyDeps;
  upload(s: Synthetic, opts?: { skipPieces?: number[]; skipManifest?: boolean; stagedAt?: Date }): Promise<{ id: string; ctx: SealMod.SealContext }>;
  cleanup(): Promise<void>;
}

const OPEN_GATE = async () => ({ ok: true, reasons: [] as string[] });

export async function makeBench(m: Mods): Promise<Bench> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cc-2b-'));
  const dirs = ['inbox', 'staging', 'vault', 'backup', 'review', 'tmp'].map((d) => path.join(root, d));
  for (const d of dirs) await fs.mkdir(d, { recursive: true });
  const [inbox, stagingDir, vaultDir, backupDir, reviewDir, tmpDir] = dirs;
  const eventsFile = path.join(root, 'events', 'events.jsonl');
  const vault = await m.seal.generateVaultKeyPair();
  const staging = m.worker.folderStaging(stagingDir);
  const events = new m.worker.EventLog(eventsFile);
  const volumesOk = new Set([vaultDir, backupDir]);
  const bench: Bench = {
    root, inbox, stagingDir, vaultDir, backupDir, reviewDir, tmpDir, eventsFile, m, vault, staging, events, volumesOk,
    deps: (over = {}) => ({
      vault,
      staging,
      vaultDir,
      backupDir,
      events,
      gate: OPEN_GATE,
      checkVolume: async (d: string) => (volumesOk.has(d) ? { ok: true } : { ok: false, reason: 'not mounted' }),
      ...over,
    }),
    async upload(s, opts = {}) {
      const skip = new Set(opts.skipPieces ?? []);
      let id = '';
      const res = await m.seal.sealOriginal(
        nodeSource(s),
        vault.publicKeyRaw,
        async (i, sealed) => {
          if (!skip.has(i)) await staging.putPiece(id, i, sealed);
        },
        {
          pieceSize: PIECE,
          // create the context first so the header (and its folder) exist before pieces arrive
          ctx: await m.seal.createSealContext(vault.publicKeyRaw, s.bytes, { pieceSize: PIECE }).then(async (c) => {
            id = c.header.id;
            await staging.putHeader(c.header, opts.stagedAt);
            return c;
          }),
        },
      );
      if (!opts.skipManifest) await staging.putManifest(id, res.sealedManifest);
      return { id, ctx: res.ctx };
    },
    cleanup: () => fs.rm(root, { recursive: true, force: true }),
  };
  return bench;
}

async function tree(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(p + '/', ...(await tree(p)));
    else out.push(p);
  }
  return out.sort();
}

async function flipBit(file: string, offset: number) {
  await fs.chmod(file, 0o600);
  const b = await fs.readFile(file);
  b[offset] ^= 0x01;
  await fs.writeFile(file, b);
  await fs.chmod(file, 0o444);
}

async function withBench<T>(m: Mods, fn: (b: Bench) => Promise<T>): Promise<T> {
  const b = await makeBench(m);
  try {
    return await fn(b);
  } finally {
    await b.cleanup();
  }
}

// ── Scenarios ──────────────────────────────────────────────────────────────────

export const scenarios: Record<string, (m: Mods) => Promise<string>> = {
  /** The whole journey: seal → stage → open in the vault → verify → back up → read back → preserved. */
  async journey(m) {
    return withBench(m, async (b) => {
      const s = await syntheticJpeg(b.inbox);
      const { id } = await b.upload(s);
      const out = await m.worker.runCustodyJob(id, b.deps());
      check(out.status === 'preserved', `preserved, got ${JSON.stringify(out)}`);
      check(out.sha256 === s.sha256, 'fingerprint equals the original file');
      const vaultFile = path.join(b.vaultDir, out.vaultName);
      const backupFile = path.join(b.backupDir, out.vaultName);
      check((await fs.readFile(vaultFile)).equals(await fs.readFile(s.file)), 'vault copy byte-identical');
      check((await fs.readFile(backupFile)).equals(await fs.readFile(s.file)), 'backup copy byte-identical');
      check(((await fs.stat(vaultFile)).mode & 0o222) === 0, 'vault copy read-only');
      check(((await fs.stat(backupFile)).mode & 0o222) === 0, 'backup copy read-only');
      check(!out.vaultName.includes(s.canary.slice(-6)), 'vault filename does not carry the original name');
      check((await b.staging.ids()).length === 0, 'staging released only after custody');
      const ev = (await b.events.read()).map((e) => e.event);
      check(ev.join(',') === 'vault_written,backup_written,custody_verified,preserved', `event order: ${ev}`);
      return `preserved ${s.bytes} bytes as ${out.vaultName}`;
    });
  },

  /** Staging, and the event log, hold no open original, filename or metadata. */
  async noPlaintext(m) {
    return withBench(m, async (b) => {
      const s = await syntheticJpeg(b.inbox);
      const { id } = await b.upload(s);
      const needles = [s.canary, s.name];
      const staged = await m.scan.scanForPlaintext(b.stagingDir, needles);
      check(staged.length === 0, `staging scan: ${JSON.stringify(staged)}`);
      const header = (await b.staging.header(id))!;
      check(!header.includes(s.name) && !header.includes('image/jpeg') && !header.includes(String(s.bytes)), 'header carries no name, type or exact size');
      // and the scan does catch an open original (control)
      const control = await m.scan.scanForPlaintext(b.inbox, needles);
      check(control.length > 0, 'scan detects the open original in the inbox');
      await m.worker.runCustodyJob(id, b.deps());
      const logged = await m.scan.scanForPlaintext(path.dirname(b.eventsFile), needles);
      check(logged.length === 0, `event log scan: ${JSON.stringify(logged)}`);
      return `0 findings in staging and the log (control found ${control.length})`;
    });
  },

  /** One flipped bit in staging stops custody and leaves nothing in the vault. */
  async integrityStaging(m) {
    return withBench(m, async (b) => {
      const s = await syntheticJpeg(b.inbox);
      const { id } = await b.upload(s);
      const pf = path.join(b.stagingDir, id, 'p-000001.sealed');
      const buf = await fs.readFile(pf);
      buf[100] ^= 0x01;
      await fs.writeFile(pf, buf);
      const out = await m.worker.runCustodyJob(id, b.deps());
      check(out.status === 'integrity_failed' && out.where === 'staging', `staging failure reported, got ${JSON.stringify(out)}`);
      check((await fs.readdir(b.vaultDir)).length === 0, 'nothing (not even a .part) left in the vault');
      check((await fs.readdir(b.backupDir)).length === 0, 'nothing in the backup');
      check((await b.staging.ids()).includes(id), 'staging kept for diagnosis');
      return 'flipped bit in staging refused';
    });
  },

  /** A flipped bit in the vault copy (found on the next run) stops custody. */
  async integrityVault(m) {
    return withBench(m, async (b) => {
      const s = await syntheticJpeg(b.inbox);
      const { id } = await b.upload(s);
      // first run is cut off just before staging is released
      const failingRelease = { ...b.staging, release: async () => { throw new Error('power cut'); } };
      await m.worker.runCustodyJob(id, b.deps({ staging: failingRelease })).catch(() => undefined);
      const [name] = (await fs.readdir(b.vaultDir)).filter((n) => !n.startsWith('.'));
      check(name, 'vault copy from the first run');
      await flipBit(path.join(b.vaultDir, name), 5000);
      const out = await m.worker.runCustodyJob(id, b.deps());
      check(out.status === 'integrity_failed' && out.where === 'vault', `vault failure reported, got ${JSON.stringify(out)}`);
      check((await b.staging.ids()).includes(id), 'staging kept');
      return 'flipped bit in the vault refused';
    });
  },

  /** A flipped bit in the backup copy stops custody. */
  async integrityBackup(m) {
    return withBench(m, async (b) => {
      const s = await syntheticJpeg(b.inbox);
      const { id } = await b.upload(s);
      const failingRelease = { ...b.staging, release: async () => { throw new Error('power cut'); } };
      await m.worker.runCustodyJob(id, b.deps({ staging: failingRelease })).catch(() => undefined);
      const [name] = (await fs.readdir(b.backupDir)).filter((n) => !n.startsWith('.'));
      check(name, 'backup copy from the first run');
      await flipBit(path.join(b.backupDir, name), 5000);
      const out = await m.worker.runCustodyJob(id, b.deps());
      check(out.status === 'integrity_failed' && out.where === 'backup', `backup failure reported, got ${JSON.stringify(out)}`);
      check((await b.staging.ids()).includes(id), 'staging kept');
      return 'flipped bit in the backup refused';
    });
  },

  /** A backup device that silently corrupts what it is given: only reading back can tell. */
  async backupReadBack(m) {
    return withBench(m, async (b) => {
      const s = await syntheticJpeg(b.inbox);
      const { id } = await b.upload(s);
      const faulty: WorkerMod.CopyFn = async (from, to) => {
        const buf = await fs.readFile(from);
        buf[buf.length >> 1] ^= 0x10;
        await fs.writeFile(to, buf);
      };
      const out = await m.worker.runCustodyJob(id, b.deps({ copyToBackup: faulty }));
      check(out.status === 'integrity_failed' && out.where === 'backup', `faulty backup caught, got ${JSON.stringify(out)}`);
      check((await b.staging.ids()).includes(id), 'staging kept, custody not complete');
      return 'silent backup corruption caught on read-back';
    });
  },

  /** A cut-off upload waits, resumes with the same context, and completes; nothing partial is ever opened. */
  async interruptedResume(m) {
    return withBench(m, async (b) => {
      const s = await syntheticJpeg(b.inbox);
      const { id, ctx } = await b.upload(s, { skipPieces: [2, 3], skipManifest: true });
      check(ctx.header.pieceCount > 4, `synthetic file spans several pieces (${ctx.header.pieceCount})`);
      const first = await m.worker.runCustodyJob(id, b.deps());
      check(first.status === 'waiting', `waits, got ${JSON.stringify(first)}`);
      check(first.status === 'waiting' && first.missing.includes('piece 2') && first.missing.includes('manifest'), 'names what is missing');
      check((await fs.readdir(b.vaultDir)).length === 0, 'nothing opened from a partial upload');
      // resume: the browser re-reads the file, re-sends only what is missing
      const res = await m.seal.sealOriginal(nodeSource(s), b.vault.publicKeyRaw, (i, sealed) => b.staging.putPiece(id, i, sealed), {
        ctx,
        skip: new Set([0, 1, ...Array.from({ length: ctx.header.pieceCount - 4 }, (_, k) => k + 4)]),
      });
      await b.staging.putManifest(id, res.sealedManifest);
      const second = await m.worker.runCustodyJob(id, b.deps());
      check(second.status === 'preserved' && second.sha256 === s.sha256, `resumed and preserved, got ${JSON.stringify(second)}`);
      return `resumed 2 of ${ctx.header.pieceCount} pieces and preserved`;
    });
  },

  /** An abandoned upload is purged after 24 hours; a complete one waiting for the vault is not. */
  async abandonedPurge(m) {
    return withBench(m, async (b) => {
      const s = await syntheticJpeg(b.inbox);
      const t0 = new Date('2026-12-06T12:00:00Z');
      const partial = await b.upload(s, { skipPieces: [1], stagedAt: t0 });
      const complete = await b.upload(s, { stagedAt: t0 });
      const early = await m.worker.purgeAbandoned(b.staging, new Date(t0.getTime() + 23 * 3600_000), b.events);
      check(early.length === 0, 'nothing purged before 24 hours');
      const later = await m.worker.purgeAbandoned(b.staging, new Date(t0.getTime() + 25 * 3600_000), b.events);
      check(later.length === 1 && later[0] === partial.id, `abandoned upload purged, got ${later}`);
      const left = await b.staging.ids();
      check(!left.includes(partial.id) && left.includes(complete.id), 'complete upload kept for the vault');
      return 'abandoned purged at 24 h, complete kept';
    });
  },

  /** Vault or backup away: the job waits, nothing is written anywhere, the notice comes once after 48 h. */
  async failSafe(m) {
    return withBench(m, async (b) => {
      const s = await syntheticJpeg(b.inbox);
      const { id } = await b.upload(s);
      const before = await tree(b.root);
      b.volumesOk.delete(b.vaultDir);
      const out = await m.worker.runCustodyJob(id, b.deps());
      check(out.status === 'refused', `refused with the vault away, got ${JSON.stringify(out)}`);
      b.volumesOk.add(b.vaultDir);
      b.volumesOk.delete(b.backupDir);
      const out2 = await m.worker.runCustodyJob(id, b.deps());
      check(out2.status === 'refused', `refused with the backup away, got ${JSON.stringify(out2)}`);
      const after = (await tree(b.root)).filter((p) => !p.startsWith(path.dirname(b.eventsFile)));
      check(JSON.stringify(after) === JSON.stringify(before.filter((p) => !p.startsWith(path.dirname(b.eventsFile)))), 'no file written anywhere, no fallback');
      const t0 = new Date('2026-12-01T00:00:00Z');
      const h = (n: number) => new Date(t0.getTime() + n * 3600_000);
      const a47 = m.worker.assessWaiting(t0, h(47), false);
      const a48 = m.worker.assessWaiting(t0, h(48), false);
      const a49 = m.worker.assessWaiting(t0, h(49), true);
      const a168 = m.worker.assessWaiting(t0, h(168), true);
      check(!a47.notify && a48.notify && !a49.notify, 'one notice, at 48 hours');
      check(a47.state === 'waiting' && a168.state === 'overdue', '7-day wait');
      return 'refused without writing; notice once at 48 h';
    });
  },

  /** Vault copy lost: restored from the backup and matching its fingerprint; a bad backup is refused. */
  async recovery(m) {
    return withBench(m, async (b) => {
      const s = await syntheticJpeg(b.inbox);
      const { id } = await b.upload(s);
      const out = await m.worker.runCustodyJob(id, b.deps());
      check(out.status === 'preserved', 'preserved first');
      const vf = path.join(b.vaultDir, out.vaultName);
      await fs.chmod(vf, 0o600);
      await fs.rm(vf);
      const common = { vaultName: out.vaultName, expected: { sha256: s.sha256, bytes: s.bytes }, vaultDir: b.vaultDir, backupDir: b.backupDir, checkVolume: b.deps().checkVolume, events: b.events, id };
      const r = await m.worker.restoreFromBackup(common);
      check(r.ok, `restored, got ${JSON.stringify(r)}`);
      check((await m.worker.sha256File(vf)).sha256 === s.sha256, 'restored copy matches the fingerprint');
      // a corrupted backup must be refused, not restored
      await fs.chmod(vf, 0o600);
      await fs.rm(vf);
      await flipBit(path.join(b.backupDir, out.vaultName), 777);
      const bad = await m.worker.restoreFromBackup(common);
      check(!bad.ok, 'corrupted backup refused');
      check(!(await fs.readdir(b.vaultDir)).some((n) => !n.startsWith('.')), 'nothing restored from a bad backup');
      return 'restored from backup; corrupted backup refused';
    });
  },

  /** No thresholds, unmet thresholds, or an unruled volume all keep the gate shut; the worker refuses. */
  async resourceGate(m) {
    const t = { maxPressureLevel: 1, maxSwapOuts: 0, minFreeBytes: { internal: 30e9, vault: 50e9 } };
    const good = { pressureLevel: 1, swapOuts: 0, freeBytes: { internal: 40e9, vault: 200e9 } };
    check(m.gate.evaluateGate(good, t).ok, 'open when every threshold is met');
    check(!m.gate.evaluateGate(good, null).ok, 'shut with no thresholds ruled');
    check(!m.gate.evaluateGate({ ...good, pressureLevel: 2 }, t).ok, 'shut under memory pressure');
    check(!m.gate.evaluateGate({ ...good, swapOuts: 3 }, t).ok, 'shut while swapping out');
    check(!m.gate.evaluateGate({ ...good, freeBytes: { internal: 20e9, vault: 200e9 } }, t).ok, 'shut below the free-space floor');
    check(!m.gate.evaluateGate({ ...good, freeBytes: { ...good.freeBytes, t7: 1e12 } }, t).ok, 'shut for a volume with no floor');
    return withBench(m, async (b) => {
      const s = await syntheticJpeg(b.inbox);
      const { id } = await b.upload(s);
      const shut = async () => m.gate.evaluateGate({ ...good, swapOuts: 9 }, t);
      const out = await m.worker.runCustodyJob(id, b.deps({ gate: shut }));
      check(out.status === 'refused', `worker refuses when the gate is shut, got ${JSON.stringify(out)}`);
      check((await fs.readdir(b.vaultDir)).length === 0, 'nothing written');
      return 'gate shuts on every unmet threshold; worker refuses';
    });
  },

  /** Review copies: review size, no metadata, silent; sealed; refused once expired, revoked or altered. */
  async reviewCopies(m) {
    return withBench(m, async (b) => {
      const key = await m.review.generateReviewKey('review-test-1');
      const now = new Date('2026-12-06T12:00:00Z');
      const results: string[] = [];
      for (const s of [await syntheticJpeg(b.inbox), await syntheticVideo(b.inbox)]) {
        const { id } = await b.upload(s);
        const out = await m.worker.runCustodyJob(id, b.deps());
        check(out.status === 'preserved', 'preserved');
        const rc = await m.review.prepareReviewCopy({
          id, vaultPath: path.join(b.vaultDir, out.vaultName), mediaType: s.type, reviewDir: b.reviewDir, tmpDir: b.tmpDir,
          reviewKey: key, expiresAt: new Date(now.getTime() + 7 * 86400_000),
        });
        check((await fs.readdir(b.tmpDir)).length === 0, 'no open intermediate left behind');
        const sealedScan = await m.scan.scanForPlaintext(b.reviewDir, [s.canary]);
        check(sealedScan.length === 0, `sealed review copy shows nothing: ${JSON.stringify(sealedScan)}`);
        const opened = await m.review.openReviewCopy(rc.file, key, { now });
        const plain = Buffer.from(opened.bytes);
        check(!plain.includes(s.canary), 'metadata and canary removed from the review copy');
        check(!plain.includes(Buffer.from('Exif\0\0')), 'no EXIF in the review copy');
        const probeFile = path.join(b.tmpDir, `probe.${rc.header.kind === 'video' ? 'mp4' : 'jpg'}`);
        await fs.writeFile(probeFile, plain);
        const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', probeFile]).toString());
        await fs.rm(probeFile);
        const v = probe.streams.find((x: { codec_type: string }) => x.codec_type === 'video');
        check(v && Math.max(v.width, v.height) <= 1600, `review size, got ${v?.width}x${v?.height}`);
        check(!probe.streams.some((x: { codec_type: string }) => x.codec_type === 'audio'), 'silent');
        const refused = async (fn: () => Promise<unknown>, reason: string) => {
          try {
            await fn();
          } catch (e) {
            return (e as { reason?: string }).reason === reason;
          }
          return false;
        };
        check(await refused(() => m.review.openReviewCopy(rc.file, key, { now: new Date(now.getTime() + 8 * 86400_000) }), 'expired'), 'expired copy refused');
        check(await refused(() => m.review.openReviewCopy(rc.file, key, { now, revoked: new Set([id]) }), 'revoked'), 'revoked copy refused');
        const pristine = await fs.readFile(rc.file);
        const t = Buffer.from(pristine);
        t[t.length - 20] ^= 0x01;
        await fs.writeFile(rc.file, t);
        check(await refused(() => m.review.openReviewCopy(rc.file, key, { now }), 'tampered'), 'altered copy refused');
        const hs = pristine.toString('latin1').replace(rc.header.expiresAt, new Date(now.getTime() + 999 * 86400_000).toISOString());
        await fs.writeFile(rc.file, Buffer.from(hs, 'latin1'));
        check(await refused(() => m.review.openReviewCopy(rc.file, key, { now: new Date(now.getTime() + 8 * 86400_000) }), 'tampered'), 'extended expiry refused');
        results.push(`${rc.header.kind} ${v.width}x${v.height}`);
      }
      return `review copies: ${results.join(', ')}`;
    });
  },

  /** The sealing format itself: wrong key, reordered, dropped or truncated pieces all fail. */
  async sealFormat(m) {
    const vault = await m.seal.generateVaultKeyPair();
    const other = await m.seal.generateVaultKeyPair();
    const data = new Uint8Array(200_000);
    globalThis.crypto.getRandomValues(data.subarray(0, 65536));
    const src = { name: 'x.jpg', type: 'image/jpeg', size: data.length, read: async (o: number, l: number) => data.slice(o, o + l) };
    const pieces: Uint8Array[] = [];
    const sealed = await m.seal.sealOriginal(src, vault.publicKeyRaw, async (i, b) => void (pieces[i] = b), { pieceSize: 65536 });
    const ctx = await m.seal.openContext(sealed.header, vault);
    const man = await m.seal.openManifest(ctx, sealed.sealedManifest);
    check(man.sha256 === createHash('sha256').update(data).digest('hex'), 'manifest fingerprint');
    const opened = await Promise.all(pieces.map((p, i) => m.seal.openPiece(ctx, i, p)));
    check(Buffer.concat(opened).equals(Buffer.from(data)), 'round trip');
    const fails = async (fn: () => Promise<unknown>) => fn().then(() => false, () => true);
    check(await fails(() => m.seal.openContext(sealed.header, other)), 'other vault refused');
    check(await fails(() => m.seal.openPiece(ctx, 1, pieces[2])), 'reordered piece refused');
    check(await fails(() => m.seal.openPiece(ctx, 0, pieces[0].subarray(0, pieces[0].length - 1))), 'truncated piece refused');
    const short = { ...sealed.header, pieceCount: sealed.header.pieceCount - 1 };
    const ctxShort = await m.seal.openContext(short, vault);
    check(await fails(() => m.seal.openPiece(ctxShort, short.pieceCount - 1, pieces[short.pieceCount - 1])), 'dropped final piece refused');
    check(await fails(() => m.seal.openManifest(ctxShort, sealed.sealedManifest)), 'manifest bound to the piece count');
    const forged = { ...sealed.header, eph: m.seal.toBase64(new Uint8Array(32)) };
    check(await fails(async () => m.seal.openManifest(await m.seal.openContext(forged, vault), sealed.sealedManifest)), 'forged ephemeral key refused');
    return `${sealed.header.pieceCount} pieces; 6 tampering cases refused`;
  },

  /** The streaming fingerprint equals Node's SHA-256 at every boundary length. */
  async sha256Matches(m) {
    const lengths = [0, 1, 55, 56, 63, 64, 65, 119, 120, 127, 128, 1000, 65536, 100_001];
    for (const n of lengths) {
      const d = randomBytes(n);
      const want = createHash('sha256').update(d).digest('hex');
      check(m.sha.sha256Hex(new Uint8Array(d)) === want, `one-shot length ${n}`);
      const h = new m.sha.Sha256();
      for (let o = 0; o < n; o += 37) h.update(new Uint8Array(d.subarray(o, o + 37)));
      check(h.hex() === want, `streamed length ${n}`);
    }
    return `${lengths.length} lengths, one-shot and streamed`;
  },

  /** Separation: the module reads no member media, Team Library, Sanctuary or database code. */
  async separation(m) {
    void m;
    const dir = (globalThis as { __CC_SRC_DIR__?: string }).__CC_SRC_DIR__ ?? path.join(__dirname, '..');
    const forbidden = /lib\/(media|teamLibrary|sanctuary|db|memory)|mediaStudio|media_assets|Sanctuary|postgres/i;
    const files = (await fs.readdir(dir)).filter((f) => /\.(ts|js)$/.test(f));
    check(files.length >= 6, `found the module files (${files.length})`);
    for (const f of files) {
      const src = await fs.readFile(path.join(dir, f), 'utf8');
      for (const imp of src.matchAll(/(?:from|require\()\s*['"]([^'"]+)['"]/g)) {
        check(!forbidden.test(imp[1]), `${f} imports ${imp[1]}`);
        check(imp[1].startsWith('./') || /^(fs|path|os|crypto|child_process|util)$/.test(imp[1]), `${f} imports only node built-ins and its own files (${imp[1]})`);
      }
    }
    return `${files.length} files import only node built-ins and each other`;
  },
};
