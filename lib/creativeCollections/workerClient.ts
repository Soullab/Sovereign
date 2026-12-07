/**
 * Creative Collections worker client (#2417 slice 2C). Runs on the Mac Studio only.
 *
 * Pull-only: it calls production; production never calls it. One pass (runOnce):
 *
 *   gate (accepted #1913 limits) and both drives → claim one job under a lease → fetch sealed
 *   pieces → slice 2B custody core (open in the vault, verify, back up, read back) → report
 *   custody with both fingerprints (production then deletes staging) → if the machine still has
 *   room, render a review copy and send it (production seals it with its own key, D2).
 *
 * Refusals never become errors that look like permission: a closed gate or a missing drive
 * claims nothing; a job that cannot proceed is released with its reason; an integrity failure
 * is reported, and staging is kept.
 *
 * Backup: under D3 it is Time Machine (pass backupVerifier). Time Machine copies on its own
 * schedule, so the job is released as "waiting" until the latest completed backup holds a
 * matching copy; staging is never released on a scheduled or running backup. Without a
 * verifier, the slice 2B folder copy is used.
 */
import { evaluateGate, safeGate, sampleMacResources, type GateResult, type GateSample, type GateThresholds } from './resourceGate';
import { renderReviewCopy } from './reviewCopy';
import type { BackupVerifier } from './timeMachine';
import type { SealedHeader, VaultKeyPair } from './seal';
import {
  EventLog,
  macDriveOf,
  macEncryptedVolumeCheck,
  runCustodyJob,
  separateDrives,
  type CopyFn,
  type CustodyEvent,
  type CustodyOutcome,
  type CustodyProof,
  type DriveOf,
  type StagingStore,
  type VolumeCheck,
} from './worker';
import path from 'path';

export interface WorkerClientConfig {
  baseUrl: string;
  token: string;
  vault: VaultKeyPair;
  vaultDir: string;
  backupDir: string;
  tmpDir: string;
  eventsFile: string;
  thresholds: GateThresholds;
  /** label → a path on that volume, matching thresholds.minFreeBytes labels */
  volumes: Record<string, string>;
  sampleSeconds: number;
  fetchFn?: typeof fetch;
  checkVolume?: VolumeCheck;
  sample?: () => Promise<GateSample>;
  copyToBackup?: CopyFn;
  /** D3: Time Machine. backupDir is then the backup drive's mount, checked for encryption only. */
  backupVerifier?: BackupVerifier;
  /** Which physical drive holds a folder. Defaults to the Mac reading; tests inject it. */
  driveOf?: DriveOf;
  ffmpeg?: string;
}

export type PassOutcome =
  | { outcome: 'refused'; reasons: string[] }
  | { outcome: 'idle' }
  | { outcome: 'released'; id: string; reason: 'waiting' | 'refused'; detail: string[] }
  | { outcome: 'integrity_failed'; id: string; where: string }
  | { outcome: 'preserved'; id: string; review: 'sent' | 'deferred' | 'failed'; reviewDetail?: string };

class WorkerHttp {
  constructor(private cfg: WorkerClientConfig) {}
  private f = () => this.cfg.fetchFn ?? fetch;

  async call(method: string, p: string, opts: { lease?: string; json?: unknown; bytes?: Uint8Array } = {}): Promise<Response> {
    const headers: Record<string, string> = { authorization: `Bearer ${this.cfg.token}` };
    if (opts.lease) headers['x-creative-lease'] = opts.lease;
    let body: BodyInit | undefined;
    if (opts.json !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(opts.json);
    } else if (opts.bytes) {
      headers['content-type'] = 'application/octet-stream';
      body = Buffer.from(opts.bytes);
    }
    return this.f()(`${this.cfg.baseUrl.replace(/\/$/, '')}${p}`, { method, headers, body });
  }

  async ok(method: string, p: string, opts: { lease?: string; json?: unknown; bytes?: Uint8Array } = {}): Promise<Response> {
    const r = await this.call(method, p, opts);
    if (!r.ok) throw new Error(`${method} ${p.replace(/[0-9a-f]{32}/, ':id')} answered ${r.status}`);
    return r;
  }
}

/** Mirrors the custody steps to production as they happen (content-free). */
class MirroredEventLog extends EventLog {
  constructor(file: string, private http: WorkerHttp, private lease: string) {
    super(file);
  }
  async append(e: CustodyEvent): Promise<void> {
    await super.append(e);
    if (e.event === 'vault_written' || e.event === 'backup_written') {
      await this.http.ok('POST', `/api/creative-worker/jobs/${e.id}`, { lease: this.lease, json: { action: 'step', step: e.event, bytes: e.bytes } });
    }
  }
}

function remoteStaging(http: WorkerHttp, id: string, header: SealedHeader, lease: string): StagingStore {
  const get = async (part: string) => new Uint8Array(await (await http.ok('GET', `/api/creative-worker/jobs/${id}/pieces/${part}`, { lease })).arrayBuffer());
  return {
    ids: async () => [id],
    header: async (x) => (x === id ? JSON.stringify(header) : null),
    manifest: async () => get('manifest').catch(() => null),
    // production hands out only finished uploads; a missing piece surfaces as a fetch failure
    hasPiece: async (_x, i) => i >= 0 && i < header.pieceCount,
    piece: async (_x, i) => get(String(i)),
    stagedAt: async () => null,
    release: async (_x, proof?: CustodyProof) => {
      if (!proof) throw new Error('custody proof required');
      await http.ok('POST', `/api/creative-worker/jobs/${id}`, { lease, json: { action: 'custody', proof } });
    },
  };
}

export async function runOnce(cfg: WorkerClientConfig): Promise<PassOutcome> {
  const checkVolume = cfg.checkVolume ?? macEncryptedVolumeCheck;
  const take = cfg.sample ?? (() => sampleMacResources(cfg.volumes, cfg.sampleSeconds, cfg.thresholds.standAside ?? []));
  const gate = (): Promise<GateResult> => safeGate(async () => evaluateGate(await take(), cfg.thresholds));

  // 1. Before claiming anything: both drives, and the accepted limits.
  for (const [label, dir] of [['vault', cfg.vaultDir], ['backup', cfg.backupDir]] as const) {
    const v = await checkVolume(dir);
    if (!v.ok) return { outcome: 'refused', reasons: [`${label}: ${v.reason ?? 'unavailable'}`] };
  }
  const driveOf = cfg.driveOf ?? macDriveOf;
  const apart = await separateDrives(driveOf, cfg.vaultDir, cfg.backupDir);
  if (apart.length) return { outcome: 'refused', reasons: apart };
  const g = await gate();
  if (!g.ok) return { outcome: 'refused', reasons: g.reasons };

  // 2. Claim one job.
  const http = new WorkerHttp(cfg);
  const claimed = (await (await http.ok('POST', '/api/creative-worker/claim')).json()) as { job: { id: string; header: SealedHeader; lease: string } | null };
  if (!claimed.job) return { outcome: 'idle' };
  const { id, header, lease } = claimed.job;

  // 3. Custody, with the gate verdict just taken.
  let out: CustodyOutcome;
  try {
    out = await runCustodyJob(id, {
      vault: cfg.vault,
      staging: remoteStaging(http, id, header, lease),
      vaultDir: cfg.vaultDir,
      backupDir: cfg.backupDir,
      checkVolume,
      gate: async () => g,
      events: new MirroredEventLog(cfg.eventsFile, http, lease),
      copyToBackup: cfg.copyToBackup,
      backupVerifier: cfg.backupVerifier,
      driveOf,
    });
  } catch (e) {
    await http.call('POST', `/api/creative-worker/jobs/${id}`, { lease, json: { action: 'release', reason: 'refused' } }).catch(() => undefined);
    throw e;
  }

  if (out.status === 'refused' || out.status === 'waiting') {
    const reason = out.status === 'waiting' ? 'waiting' : 'refused';
    await http.ok('POST', `/api/creative-worker/jobs/${id}`, { lease, json: { action: 'release', reason } });
    return { outcome: 'released', id, reason, detail: out.status === 'waiting' ? out.missing : out.reasons };
  }
  if (out.status === 'integrity_failed') {
    await http.ok('POST', `/api/creative-worker/jobs/${id}`, { lease, json: { action: 'fail', where: out.where } });
    return { outcome: 'integrity_failed', id, where: out.where };
  }

  // 4. Preserved (production confirmed custody inside release()). A review copy only if there is still room.
  const again = await gate();
  if (!again.ok) return { outcome: 'preserved', id, review: 'deferred', reviewDetail: again.reasons.join('; ') };
  try {
    const r = await renderReviewCopy({ vaultPath: path.join(cfg.vaultDir, out.vaultName), mediaType: out.mediaType, tmpDir: cfg.tmpDir, ffmpeg: cfg.ffmpeg });
    await http.ok('PUT', `/api/creative-worker/jobs/${id}/review?kind=${r.kind}`, { lease, bytes: r.bytes });
    return { outcome: 'preserved', id, review: 'sent' };
  } catch (e) {
    return { outcome: 'preserved', id, review: 'failed', reviewDetail: (e as Error).message };
  }
}
