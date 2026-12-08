/**
 * R20 independent deletion ledger.
 *
 * The application database remains the transactional source of truth for a
 * deletion act. This module mirrors ONLY the content-free S5 deletion substrate
 * (manifests, scopes and tombstones) into an independently held, HMAC-authenticated
 * ledger with a monotonic high-water record. It never stores manuscript prose,
 * filenames, Source text or vault paths.
 */

import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { query, transaction, type TransactionClient } from '@/lib/db/postgres';

const LEDGER_PROTOCOL = 'soullab.r20.deletion-ledger.v1';
const HIGH_WATER_PROTOCOL = 'soullab.r20.deletion-high-water.v1';

export type R20ManifestRecord = Readonly<{
  id: string;
  reason_class: string;
  incident_ref: string | null;
  authorized_by: string;
  executed_at: string | null;
  created_at: string;
  note: string | null;
}>;

export type R20ScopeRecord = Readonly<{
  id: string;
  manifest_id: string;
  table_name: string;
  session_id: string | null;
  member_id: string | null;
  window_start: string | null;
  window_end: string | null;
}>;

export type R20TombstoneRecord = Readonly<{
  id: string;
  manifest_id: string;
  object_kind: string;
  object_id: string;
  tombstoned_at: string;
}>;

export type R20LedgerPayload = Readonly<{
  manifests: readonly R20ManifestRecord[];
  scopes: readonly R20ScopeRecord[];
  tombstones: readonly R20TombstoneRecord[];
}>;

/**
 * Records a write-ahead seal's database transaction until a later seal
 * observes how it ended. The listed manifests (and their scopes and
 * tombstones) were sealed BEFORE that transaction committed: if it aborted,
 * they never existed and are dropped; if it committed, they stand. Content-free:
 * a transaction id, the cluster's system identifier and manifest ids.
 */
export type R20PendingSeal = Readonly<{
  xact_id: string;
  system_id: string;
  manifest_ids: readonly string[];
}>;

/**
 * A pending seal that was closed by an operator, not by observing its
 * transaction (#1793 F2). Its records are honoured as committed, but this is
 * an ADMINISTRATIVE resolution of a deletion obligation, never evidence that a
 * purge physically happened. It stays in every later generation, under the HMAC.
 */
export type R20AdministrativeResolution = Readonly<{
  basis: 'pending_seal_cluster_unavailable';
  xact_id: string;
  system_id: string;
  manifest_ids: readonly string[];
  resolved_at: string;
  resolved_on_system_id: string;
  authorized_by: string;
  /** What the operator's probe of the original cluster's address returned. Never proof the cluster is gone. */
  original_probe: 'unreachable';
  /**
   * Set when a later seal finds the "lost" cluster is in fact the one it is
   * sealing against: the resolution was mistaken, and that seal settled the
   * original transaction the ordinary way (committed: kept; aborted: dropped).
   */
  withdrawn?: Readonly<{ at: string; reason: 'original_cluster_reachable'; outcome: 'committed' | 'aborted' }>;
}>;

type LedgerUnsigned = Readonly<{
  protocol: typeof LEDGER_PROTOCOL;
  generation: number;
  captured_at: string;
  payload_sha256: string;
  payload: R20LedgerPayload;
  /** Present only while a write-ahead seal's commit is unconfirmed. */
  pending?: R20PendingSeal;
  /** Carried forward forever once present. */
  administrative_resolutions?: readonly R20AdministrativeResolution[];
}>;

export type R20LedgerEnvelope = LedgerUnsigned & Readonly<{ hmac_sha256: string }>;

type HighWaterUnsigned = Readonly<{
  protocol: typeof HIGH_WATER_PROTOCOL;
  generation: number;
  ledger_sha256: string;
  updated_at: string;
}>;

export type R20HighWater = HighWaterUnsigned & Readonly<{ hmac_sha256: string }>;

export class R20LedgerError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.name = 'R20LedgerError';
    this.code = code;
  }
}

export function r20LedgerErrorCode(error: unknown): string {
  if (error instanceof R20LedgerError) return error.code;
  const maybe = error as NodeJS.ErrnoException | undefined;
  return typeof maybe?.code === 'string' ? maybe.code.slice(0, 48) : 'R20_LEDGER_UNKNOWN';
}

function requiredPath(value: string | undefined, code: string): string {
  if (!value || !path.isAbsolute(value)) throw new R20LedgerError(code);
  return value;
}

function keyBytes(file: string): Buffer {
  let raw: Buffer;
  try {
    raw = fs.readFileSync(file);
  } catch {
    throw new R20LedgerError('R20_LEDGER_KEY_UNAVAILABLE');
  }
  const text = raw.toString('utf8').trim();
  let key: Buffer;
  if (/^[a-f0-9]{64}$/i.test(text)) key = Buffer.from(text, 'hex');
  else if (/^[A-Za-z0-9+/]{43}=$/.test(text) || /^[A-Za-z0-9+/]{44}$/.test(text)) key = Buffer.from(text, 'base64');
  else key = raw;
  if (key.length !== 32) throw new R20LedgerError('R20_LEDGER_KEY_INVALID');
  return key;
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map((k) => `${JSON.stringify(k)}:${stableJson(record[k])}`).join(',')}}`;
}

function sha256(value: string | Buffer): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function hmac(key: Buffer, value: unknown): string {
  return crypto.createHmac('sha256', key).update(stableJson(value)).digest('hex');
}

function constantEqual(a: string, b: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(a) || !/^[a-f0-9]{64}$/i.test(b)) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

function iso(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  if (!Number.isFinite(date.getTime())) throw new R20LedgerError('R20_LEDGER_TIMESTAMP_INVALID');
  return date.toISOString();
}

function atomicWrite(file: string, bytes: Buffer | string): void {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const temp = path.join(dir, `.${path.basename(file)}.${process.pid}.${crypto.randomUUID()}.tmp`);
  const fd = fs.openSync(temp, 'wx', 0o600);
  try {
    fs.writeFileSync(fd, bytes);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(temp, file);
  const dirFd = fs.openSync(dir, 'r');
  try { fs.fsyncSync(dirFd); } finally { fs.closeSync(dirFd); }
}

function parseJson<T>(file: string, code: string): { value: T; bytes: Buffer } {
  let bytes: Buffer;
  try { bytes = fs.readFileSync(file); } catch { throw new R20LedgerError(code); }
  try { return { value: JSON.parse(bytes.toString('utf8')) as T, bytes }; }
  catch { throw new R20LedgerError(`${code}_INVALID`); }
}

function verifyEnvelope(envelope: R20LedgerEnvelope, key: Buffer): void {
  if (envelope.protocol !== LEDGER_PROTOCOL) throw new R20LedgerError('R20_LEDGER_PROTOCOL_INVALID');
  if (!Number.isSafeInteger(envelope.generation) || envelope.generation < 1) throw new R20LedgerError('R20_LEDGER_GENERATION_INVALID');
  const unsigned: LedgerUnsigned = {
    protocol: envelope.protocol,
    generation: envelope.generation,
    captured_at: envelope.captured_at,
    payload_sha256: envelope.payload_sha256,
    payload: envelope.payload,
    ...(envelope.pending ? { pending: envelope.pending } : {}),
    ...(envelope.administrative_resolutions ? { administrative_resolutions: envelope.administrative_resolutions } : {}),
  };
  if (!constantEqual(envelope.hmac_sha256, hmac(key, unsigned))) throw new R20LedgerError('R20_LEDGER_HMAC_INVALID');
  if (envelope.pending !== undefined) validatePending(envelope.pending);
  if (!constantEqual(envelope.payload_sha256, sha256(stableJson(envelope.payload)))) throw new R20LedgerError('R20_LEDGER_PAYLOAD_HASH_INVALID');
  validatePayload(envelope.payload);
}

function verifyHighWater(high: R20HighWater, key: Buffer): void {
  if (high.protocol !== HIGH_WATER_PROTOCOL) throw new R20LedgerError('R20_HIGH_WATER_PROTOCOL_INVALID');
  if (!Number.isSafeInteger(high.generation) || high.generation < 1) throw new R20LedgerError('R20_HIGH_WATER_GENERATION_INVALID');
  const unsigned: HighWaterUnsigned = {
    protocol: high.protocol,
    generation: high.generation,
    ledger_sha256: high.ledger_sha256,
    updated_at: high.updated_at,
  };
  if (!constantEqual(high.hmac_sha256, hmac(key, unsigned))) throw new R20LedgerError('R20_HIGH_WATER_HMAC_INVALID');
}

function validatePayload(payload: R20LedgerPayload): void {
  if (!payload || !Array.isArray(payload.manifests) || !Array.isArray(payload.scopes) || !Array.isArray(payload.tombstones)) {
    throw new R20LedgerError('R20_LEDGER_PAYLOAD_INVALID');
  }
  const forbiddenKey = /^(artifact_ref|source_text|original_filename|storage_path|body|content)$/i;
  const inspectKeys = (value: unknown): void => {
    if (Array.isArray(value)) { for (const item of value) inspectKeys(item); return; }
    if (!value || typeof value !== 'object') return;
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (forbiddenKey.test(key)) throw new R20LedgerError('R20_LEDGER_CONTENT_FIELD_FORBIDDEN');
      inspectKeys(item);
    }
  };
  inspectKeys(payload);
  for (const row of payload.tombstones) {
    if (!row.id || !row.manifest_id || !row.object_kind || !row.object_id || !row.tombstoned_at) {
      throw new R20LedgerError('R20_LEDGER_TOMBSTONE_INVALID');
    }
  }
}

function validatePending(pending: R20PendingSeal): void {
  if (!pending || !/^[0-9]{1,20}$/.test(String(pending.xact_id)) || !/^[0-9]{1,20}$/.test(String(pending.system_id))
      || !Array.isArray(pending.manifest_ids) || pending.manifest_ids.length === 0) {
    throw new R20LedgerError('R20_LEDGER_PENDING_INVALID');
  }
}

/** The payload without the records a pending (now known aborted) seal added. */
function withoutManifests(payload: R20LedgerPayload, ids: readonly string[]): R20LedgerPayload {
  const drop = new Set(ids);
  return {
    manifests: payload.manifests.filter((r) => !drop.has(r.id)),
    scopes: payload.scopes.filter((r) => !drop.has(r.manifest_id)),
    tombstones: payload.tombstones.filter((r) => !drop.has(r.manifest_id)),
  };
}

/**
 * Settle the previous write-ahead seal against the database it ran in.
 * Committed → its records stand. Aborted → its records are dropped (they never
 * existed, so a restore must not act on them). Anything that cannot be
 * determined → refuse (fail closed); nothing is guessed.
 */
async function settledBaseline(q: R20Queryable, existing: R20LedgerEnvelope): Promise<{
  payload: R20LedgerPayload; resolutions: readonly R20AdministrativeResolution[] | undefined;
}> {
  const pending = existing.pending;
  let resolutions = existing.administrative_resolutions;
  const self = await q.query(
    `SELECT pg_current_xact_id()::text AS xact_id, (SELECT system_identifier::text FROM pg_control_system()) AS system_id`,
  );
  const here = self.rows[0] ?? {};

  if (!pending) {
    // A resolution made while its "lost" cluster was in fact alive (#1793 F2,
    // verification 4): this seal runs on that cluster, so settle the original
    // transaction the ordinary way instead of letting the mistake jam the ledger.
    let payload = existing.payload;
    const open = (resolutions ?? []).filter((r) => !r.withdrawn && r.system_id === String(here.system_id));
    if (open.length === 0) return { payload, resolutions };
    const settled = new Map<string, 'committed' | 'aborted'>();
    for (const r of open) {
      const outcome = await xactOutcome(q, r.xact_id, r.manifest_ids);
      if (outcome === 'aborted') payload = withoutManifests(payload, r.manifest_ids);
      settled.set(r.xact_id, outcome);
    }
    const at = new Date().toISOString();
    resolutions = (resolutions ?? []).map((r) => (!r.withdrawn && settled.has(r.xact_id) && r.system_id === String(here.system_id)
      ? { ...r, withdrawn: { at, reason: 'original_cluster_reachable' as const, outcome: settled.get(r.xact_id)! } }
      : r));
    return { payload, resolutions };
  }

  if (String(here.system_id) !== pending.system_id) throw new R20LedgerError('R20_LEDGER_PENDING_UNRESOLVED');
  if (String(here.xact_id) === pending.xact_id) return { payload: existing.payload, resolutions }; // sealed twice in one transaction
  const outcome = await xactOutcome(q, pending.xact_id, pending.manifest_ids);
  return {
    payload: outcome === 'aborted' ? withoutManifests(existing.payload, pending.manifest_ids) : existing.payload,
    resolutions,
  };
}

/** committed / aborted (with none of its records present); anything else refuses (fail closed). */
async function xactOutcome(q: R20Queryable, xactId: string, manifestIds: readonly string[]): Promise<'committed' | 'aborted'> {
  const st = await q.query(`SELECT pg_xact_status($1::xid8) AS status`, [xactId]);
  const status = st.rows[0]?.status ?? null;
  if (status === 'committed') return 'committed';
  if (status === 'aborted') {
    const present = await q.query(
      `SELECT count(*)::int AS n FROM deletion_manifests WHERE id::text = ANY($1::text[])`, [manifestIds],
    );
    if (Number(present.rows[0]?.n ?? 0) !== 0) throw new R20LedgerError('R20_LEDGER_PENDING_UNRESOLVED');
    return 'aborted';
  }
  throw new R20LedgerError('R20_LEDGER_PENDING_UNRESOLVED');
}

function assertPayloadNonRegression(previous: R20LedgerPayload, current: R20LedgerPayload): void {
  const assertRows = <T>(
    prior: readonly T[], present: readonly T[], key: (row: T) => string,
  ): void => {
    const currentByKey = new Map<string, string>();
    for (const row of present) {
      const k = key(row);
      if (currentByKey.has(k)) throw new R20LedgerError('R20_LEDGER_DATABASE_DUPLICATE');
      currentByKey.set(k, stableJson(row));
    }
    for (const row of prior) {
      const k = key(row);
      if (currentByKey.get(k) !== stableJson(row)) {
        throw new R20LedgerError('R20_LEDGER_DATABASE_REGRESSION');
      }
    }
  };
  assertRows(previous.manifests, current.manifests, (row) => row.id);
  assertRows(previous.scopes, current.scopes, (row) => row.id);
  assertRows(previous.tombstones, current.tombstones, (row) => `${row.object_kind} ${row.object_id}`);
}

type R20Queryable = Pick<TransactionClient, 'query'>;

async function currentPayload(q: R20Queryable): Promise<R20LedgerPayload> {
  const manifests = await q.query(
    `SELECT id::text, reason_class, incident_ref, authorized_by, executed_at, created_at, note
       FROM deletion_manifests ORDER BY created_at, id`,
  );
  const scopes = await q.query(
    `SELECT id::text, manifest_id::text, table_name, session_id, member_id, window_start, window_end
       FROM deletion_manifest_scopes ORDER BY manifest_id, table_name, id`,
  );
  const tombstones = await q.query(
    `SELECT id::text, manifest_id::text, object_kind, object_id, tombstoned_at
       FROM provenance_tombstones ORDER BY object_kind, object_id, id`,
  );
  const payload: R20LedgerPayload = {
    manifests: manifests.rows.map((r: any) => ({
      id: String(r.id), reason_class: String(r.reason_class), incident_ref: r.incident_ref == null ? null : String(r.incident_ref),
      authorized_by: String(r.authorized_by), executed_at: iso(r.executed_at), created_at: iso(r.created_at)!, note: r.note == null ? null : String(r.note),
    })),
    scopes: scopes.rows.map((r: any) => ({
      id: String(r.id), manifest_id: String(r.manifest_id), table_name: String(r.table_name),
      session_id: r.session_id == null ? null : String(r.session_id), member_id: r.member_id == null ? null : String(r.member_id),
      window_start: iso(r.window_start), window_end: iso(r.window_end),
    })),
    tombstones: tombstones.rows.map((r: any) => ({
      id: String(r.id), manifest_id: String(r.manifest_id), object_kind: String(r.object_kind), object_id: String(r.object_id),
      tombstoned_at: iso(r.tombstoned_at)!,
    })),
  };
  validatePayload(payload);
  return payload;
}

export type R20LedgerPaths = Readonly<{
  ledgerFile: string;
  highWaterFile: string;
  keyFile: string;
  /**
   * Optional second, independently held high-water record (#1793, limit 2b).
   * When configured it is REQUIRED on every verify and written on every seal,
   * so rolling back the ledger and its primary high-water together no longer
   * passes: the anchor still holds the later generation. It narrows the limit
   * only as far as the anchor lives somewhere that rollback cannot reach; WHERE
   * it lives is a placement decision, not code.
   */
  anchorFile?: string;
}>;

export function r20LedgerPathsFromEnv(): R20LedgerPaths {
  const anchor = process.env.R20_HIGH_WATER_ANCHOR_FILE;
  return {
    ledgerFile: requiredPath(process.env.R20_LEDGER_FILE, 'R20_LEDGER_FILE_MISSING'),
    highWaterFile: requiredPath(process.env.R20_HIGH_WATER_FILE, 'R20_HIGH_WATER_FILE_MISSING'),
    keyFile: requiredPath(process.env.R20_LEDGER_KEY_FILE, 'R20_LEDGER_KEY_FILE_MISSING'),
    ...(anchor ? { anchorFile: requiredPath(anchor, 'R20_HIGH_WATER_ANCHOR_FILE_INVALID') } : {}),
  };
}

export function verifyR20DeletionLedger(paths: R20LedgerPaths = r20LedgerPathsFromEnv()): {
  envelope: R20LedgerEnvelope; highWater: R20HighWater; ledgerSha256: string;
} {
  const key = keyBytes(paths.keyFile);
  const ledger = parseJson<R20LedgerEnvelope>(paths.ledgerFile, 'R20_LEDGER_MISSING');
  const high = parseJson<R20HighWater>(paths.highWaterFile, 'R20_HIGH_WATER_MISSING');
  verifyEnvelope(ledger.value, key);
  verifyHighWater(high.value, key);
  const ledgerHash = sha256(ledger.bytes);
  if (ledger.value.generation !== high.value.generation) throw new R20LedgerError('R20_LEDGER_STALE_GENERATION');
  if (!constantEqual(ledgerHash, high.value.ledger_sha256)) throw new R20LedgerError('R20_LEDGER_STALE_DIGEST');
  if (paths.anchorFile) {
    const anchor = parseJson<R20HighWater>(paths.anchorFile, 'R20_HIGH_WATER_ANCHOR_MISSING');
    verifyHighWater(anchor.value, key);
    if (anchor.value.generation !== ledger.value.generation) throw new R20LedgerError('R20_LEDGER_STALE_ANCHOR');
    if (!constantEqual(ledgerHash, anchor.value.ledger_sha256)) throw new R20LedgerError('R20_LEDGER_STALE_ANCHOR');
  }
  return { envelope: ledger.value, highWater: high.value, ledgerSha256: ledgerHash };
}

/** Seals serialize on one transaction-scoped advisory lock, so two seals can never interleave reads and writes. */
const R20_SEAL_LOCK_SQL = `SELECT pg_advisory_xact_lock(hashtext('soullab.r20.deletion-ledger.seal'))`;

/**
 * Mirror the deletion substrate into the independent ledger.
 *
 * With `tx`, the seal runs INSIDE the caller's transaction and reads its
 * uncommitted deletion records (write-ahead): the ledger then holds the
 * deletion before the deletion commits, and a seal failure rolls the deletion
 * back instead of leaving it committed but restorable (#1793). It must be the
 * caller's LAST statement before commit. The records it adds are marked
 * pending with the transaction's id; the next seal settles them (committed →
 * kept, aborted → dropped), so a transaction that fails after its seal never
 * leaves phantom records behind. A restore refuses while a seal is pending.
 *
 * Without `tx`, it opens its own read transaction: post-commit callers, and
 * the confirmation right after a write-ahead commit. Either way it holds the
 * seal lock until that transaction ends.
 */
export async function sealR20DeletionLedger(
  paths: R20LedgerPaths = r20LedgerPathsFromEnv(),
  tx?: TransactionClient,
): Promise<{
  sealed: true; generation: number; changed: boolean; payloadSha256: string;
}> {
  const key = keyBytes(paths.keyFile);
  if (tx) return sealWithin(tx, paths, key, true);
  return transaction((own) => sealWithin(own, paths, key, false));
}

async function sealWithin(q: R20Queryable, paths: R20LedgerPaths, key: Buffer, writeAhead: boolean): Promise<{
  sealed: true; generation: number; changed: boolean; payloadSha256: string;
}> {
  await q.query(R20_SEAL_LOCK_SQL);
  const allowInitialize = process.env.R20_LEDGER_ALLOW_INITIALIZE === 'true';
  const ledgerExists = fs.existsSync(paths.ledgerFile);
  const highExists = fs.existsSync(paths.highWaterFile);

  if (ledgerExists !== highExists) {
    throw new R20LedgerError(ledgerExists ? 'R20_HIGH_WATER_MISSING' : 'R20_LEDGER_MISSING');
  }

  let existing: R20LedgerEnvelope | null = null;
  let high: R20HighWater | null = null;
  // A newly configured anchor is created only by an explicit operator act.
  const anchorInit = !!paths.anchorFile && !fs.existsSync(paths.anchorFile)
    && process.env.R20_HIGH_WATER_ANCHOR_ALLOW_INITIALIZE === 'true';
  if (ledgerExists && highExists) {
    const verified = verifyR20DeletionLedger(anchorInit ? { ...paths, anchorFile: undefined } : paths);
    existing = verified.envelope;
    high = verified.highWater;
  } else if (!allowInitialize) {
    throw new R20LedgerError('R20_HIGH_WATER_MISSING');
  }

  const settled = existing ? await settledBaseline(q, existing) : null;
  const baseline = settled?.payload ?? null;
  const payload = await currentPayload(q);
  const payloadHash = sha256(stableJson(payload));
  if (baseline) assertPayloadNonRegression(baseline, payload);

  let pending: R20PendingSeal | undefined;
  if (writeAhead) {
    const known = new Set((baseline?.manifests ?? []).map((m) => m.id));
    const added = payload.manifests.filter((m) => !known.has(m.id)).map((m) => m.id);
    if (added.length > 0) {
      const self = await q.query(
        `SELECT pg_current_xact_id()::text AS xact_id, (SELECT system_identifier::text FROM pg_control_system()) AS system_id`,
      );
      // Same transaction sealing again: keep every manifest it has added so far.
      const carried = existing?.pending && String(self.rows[0]?.xact_id) === existing.pending.xact_id
        ? existing.pending.manifest_ids.filter((id) => !added.includes(id)) : [];
      pending = { xact_id: String(self.rows[0]?.xact_id), system_id: String(self.rows[0]?.system_id), manifest_ids: [...carried, ...added] };
      validatePending(pending);
    }
  }

  if (!anchorInit && existing && existing.payload_sha256 === payloadHash && stableJson(existing.pending ?? null) === stableJson(pending ?? null)
      && stableJson(existing.administrative_resolutions ?? null) === stableJson(settled?.resolutions ?? null)) {
    return { sealed: true, generation: existing.generation, changed: false, payloadSha256: payloadHash };
  }

  const generation = (high?.generation ?? 0) + 1;
  writeLedger(paths, key, generation, payloadHash, payload, pending, settled?.resolutions);
  return { sealed: true, generation, changed: true, payloadSha256: payloadHash };
}

function writeLedger(
  paths: R20LedgerPaths, key: Buffer, generation: number, payloadHash: string,
  payload: R20LedgerPayload, pending: R20PendingSeal | undefined,
  resolutions: readonly R20AdministrativeResolution[] | undefined,
): void {
  const unsigned: LedgerUnsigned = {
    protocol: LEDGER_PROTOCOL, generation, captured_at: new Date().toISOString(), payload_sha256: payloadHash, payload,
    ...(pending ? { pending } : {}),
    ...(resolutions && resolutions.length > 0 ? { administrative_resolutions: resolutions } : {}),
  };
  const envelope: R20LedgerEnvelope = { ...unsigned, hmac_sha256: hmac(key, unsigned) };
  const ledgerBytes = Buffer.from(`${stableJson(envelope)}
`, 'utf8');
  atomicWrite(paths.ledgerFile, ledgerBytes);
  const highUnsigned: HighWaterUnsigned = {
    protocol: HIGH_WATER_PROTOCOL, generation, ledger_sha256: sha256(ledgerBytes), updated_at: new Date().toISOString(),
  };
  const highBytes = `${stableJson({ ...highUnsigned, hmac_sha256: hmac(key, highUnsigned) })}
`;
  // Anchor first: if a crash lands between the writes, the anchor is AHEAD
  // and verification refuses (loud), never behind.
  if (paths.anchorFile) atomicWrite(paths.anchorFile, highBytes);
  atomicWrite(paths.highWaterFile, highBytes);
}

/**
 * Operator-only way out of a pending seal that can no longer be settled
 * (#1793 F2): the database cluster it ran in is gone (disaster recovery), so
 * pg_xact_status cannot be asked and every seal and restore refuses with
 * R20_LEDGER_PENDING_UNRESOLVED.
 *
 * Direction: the pending records are kept as COMMITTED and the mark is cleared.
 * A restore then honours those deletions (it may remove content its member
 * asked to delete even if that purge never committed) and can never bring
 * content back. Dropping the records is deliberately not offered: that is the
 * direction that could resurrect.
 *
 * Authority: a name is recorded, never trusted. The act needs (1) the ledger
 * key and write access to the ledger, high-water and anchor, which is the
 * custody boundary; (2) a two-step: `planPendingR20Resolution` prints a
 * confirmation bound to this exact ledger generation and pending seal, and the
 * act refuses any other value (a stale or replayed confirmation fails);
 * (3) R20_LEDGER_RESOLVE_PENDING_AS_COMMITTED=true; (4) a connection to the
 * CURRENT cluster, which must not be the pending seal's cluster (if it is, the
 * ordinary seal can settle it and this refuses).
 *
 * The result is recorded in the signed ledger as an administrative resolution,
 * distinct from a verified purge, and carried by every later generation.
 */
/** The operator's probe of the ORIGINAL cluster's address. */
export type R20OriginalClusterProbe = () => Promise<{ reachable: true; system_id: string } | { reachable: false }>;

export async function planPendingR20Resolution(
  q: R20Queryable,
  probeOriginal: R20OriginalClusterProbe,
  paths: R20LedgerPaths = r20LedgerPathsFromEnv(),
): Promise<{ confirmation: string; generation: number; manifestIds: number }> {
  const key = keyBytes(paths.keyFile);
  const { envelope } = verifyR20DeletionLedger(paths);
  const pending = envelope.pending;
  if (!pending) throw new R20LedgerError('R20_LEDGER_NOT_PENDING');
  await assertPendingClusterGone(q, pending, probeOriginal);
  return { confirmation: resolutionConfirmation(key, envelope.generation, pending), generation: envelope.generation, manifestIds: pending.manifest_ids.length };
}

export async function resolvePendingR20SealAsCommitted(
  q: R20Queryable,
  opts: Readonly<{ authorizedBy: string; confirmation: string; probeOriginal: R20OriginalClusterProbe }>,
  paths: R20LedgerPaths = r20LedgerPathsFromEnv(),
): Promise<{ generation: number; manifestIds: number }> {
  if (process.env.R20_LEDGER_RESOLVE_PENDING_AS_COMMITTED !== 'true') throw new R20LedgerError('R20_LEDGER_RESOLVE_NOT_ENABLED');
  const authorizedBy = typeof opts.authorizedBy === 'string' ? opts.authorizedBy.trim() : '';
  if (!/^[A-Za-z0-9._:@ -]{2,80}$/.test(authorizedBy)) throw new R20LedgerError('R20_LEDGER_RESOLVE_AUTHORIZER_REQUIRED');
  const key = keyBytes(paths.keyFile);
  await q.query(R20_SEAL_LOCK_SQL);
  const { envelope, highWater } = verifyR20DeletionLedger(paths);
  const pending = envelope.pending;
  if (!pending) throw new R20LedgerError('R20_LEDGER_NOT_PENDING');
  const given = String(opts.confirmation ?? '');
  if (!/^[0-9a-f]{16}$/.test(given)
      || !constantEqual(sha256(given), sha256(resolutionConfirmation(key, envelope.generation, pending)))) {
    throw new R20LedgerError('R20_LEDGER_RESOLVE_CONFIRMATION_INVALID');
  }
  const here = await assertPendingClusterGone(q, pending, opts.probeOriginal);
  const resolution: R20AdministrativeResolution = {
    basis: 'pending_seal_cluster_unavailable',
    xact_id: pending.xact_id,
    system_id: pending.system_id,
    manifest_ids: [...pending.manifest_ids],
    resolved_at: new Date().toISOString(),
    resolved_on_system_id: here,
    authorized_by: authorizedBy,
    original_probe: 'unreachable',
  };
  const generation = highWater.generation + 1;
  writeLedger(paths, key, generation, envelope.payload_sha256, envelope.payload, undefined,
    [...(envelope.administrative_resolutions ?? []), resolution]);
  return { generation, manifestIds: pending.manifest_ids.length };
}

function resolutionConfirmation(key: Buffer, generation: number, pending: R20PendingSeal): string {
  return hmac(key, { op: 'r20.resolve-pending-as-committed', generation, pending }).slice(0, 16);
}

/**
 * Refuse unless the pending seal's cluster is neither the current one nor
 * answering at the original address. An unreachable address is NOT proof the
 * cluster is gone; that is why a resolution is recorded as administrative and
 * self-withdraws if a later seal runs on that cluster after all. Returns the
 * current cluster's system id.
 */
async function assertPendingClusterGone(
  q: R20Queryable, pending: R20PendingSeal, probeOriginal: R20OriginalClusterProbe,
): Promise<string> {
  const r = await q.query(`SELECT system_identifier::text AS system_id FROM pg_control_system()`);
  const here = String(r.rows[0]?.system_id ?? '');
  if (!/^[0-9]{1,20}$/.test(here)) throw new R20LedgerError('R20_LEDGER_RESOLVE_CLUSTER_UNKNOWN');
  if (here === pending.system_id) throw new R20LedgerError('R20_LEDGER_PENDING_RESOLVABLE');
  if (typeof probeOriginal !== 'function') throw new R20LedgerError('R20_LEDGER_RESOLVE_ORIGINAL_PROBE_REQUIRED');
  let probe: Awaited<ReturnType<R20OriginalClusterProbe>>;
  try { probe = await probeOriginal(); } catch { throw new R20LedgerError('R20_LEDGER_RESOLVE_ORIGINAL_PROBE_FAILED'); }
  if (probe.reachable) {
    if (probe.system_id === pending.system_id) throw new R20LedgerError('R20_LEDGER_PENDING_RESOLVABLE');
    throw new R20LedgerError('R20_LEDGER_RESOLVE_ORIGINAL_MISMATCH');
  }
  return here;
}

async function ensureRow(
  tx: TransactionClient, insertSql: string, insertParams: unknown[], selectSql: string, selectParams: unknown[], expected: Record<string, unknown>,
): Promise<void> {
  await tx.query(insertSql, insertParams as any[]);
  const found = await tx.query<Record<string, unknown>>(selectSql, selectParams as any[]);
  if (found.rows.length !== 1 || stableJson(found.rows[0]) !== stableJson(expected)) throw new R20LedgerError('R20_LEDGER_IMPORT_CONFLICT');
}

export async function importR20DeletionLedger(paths: R20LedgerPaths = r20LedgerPathsFromEnv()): Promise<{
  generation: number; manifests: number; scopes: number; tombstones: number;
}> {
  const { envelope } = verifyR20DeletionLedger(paths);
  await transaction(async (tx) => {
    for (const r of envelope.payload.manifests) {
      await ensureRow(tx,
        `INSERT INTO deletion_manifests (id, reason_class, incident_ref, authorized_by, executed_at, created_at, note)
         VALUES ($1::uuid,$2,$3,$4,$5::timestamptz,$6::timestamptz,$7) ON CONFLICT (id) DO NOTHING`,
        [r.id,r.reason_class,r.incident_ref,r.authorized_by,r.executed_at,r.created_at,r.note],
        `SELECT id::text, reason_class, incident_ref, authorized_by,
                CASE WHEN executed_at IS NULL THEN NULL ELSE to_char(executed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END AS executed_at,
                to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at, note
           FROM deletion_manifests WHERE id=$1::uuid`, [r.id], r as unknown as Record<string,unknown>);
    }
    for (const r of envelope.payload.scopes) {
      await ensureRow(tx,
        `INSERT INTO deletion_manifest_scopes (id, manifest_id, table_name, session_id, member_id, window_start, window_end)
         VALUES ($1::uuid,$2::uuid,$3,$4,$5,$6::timestamptz,$7::timestamptz) ON CONFLICT (id) DO NOTHING`,
        [r.id,r.manifest_id,r.table_name,r.session_id,r.member_id,r.window_start,r.window_end],
        `SELECT id::text, manifest_id::text, table_name, session_id, member_id,
                CASE WHEN window_start IS NULL THEN NULL ELSE to_char(window_start AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END AS window_start,
                CASE WHEN window_end IS NULL THEN NULL ELSE to_char(window_end AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END AS window_end
           FROM deletion_manifest_scopes WHERE id=$1::uuid`, [r.id], r as unknown as Record<string,unknown>);
    }
    for (const r of envelope.payload.tombstones) {
      await tx.query(
        `INSERT INTO provenance_tombstones (id, manifest_id, object_kind, object_id, tombstoned_at)
         VALUES ($1::uuid,$2::uuid,$3,$4,$5::timestamptz)
         ON CONFLICT (object_kind, object_id) DO NOTHING`,
        [r.id,r.manifest_id,r.object_kind,r.object_id,r.tombstoned_at],
      );
      const found = await tx.query<any>(
        `SELECT id::text, manifest_id::text, object_kind, object_id,
                to_char(tombstoned_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS tombstoned_at
           FROM provenance_tombstones WHERE object_kind=$1 AND object_id=$2`, [r.object_kind,r.object_id],
      );
      if (found.rows.length !== 1 || stableJson(found.rows[0]) !== stableJson(r)) throw new R20LedgerError('R20_LEDGER_IMPORT_CONFLICT');
    }
  });
  return {
    generation: envelope.generation, manifests: envelope.payload.manifests.length,
    scopes: envelope.payload.scopes.length, tombstones: envelope.payload.tombstones.length,
  };
}
