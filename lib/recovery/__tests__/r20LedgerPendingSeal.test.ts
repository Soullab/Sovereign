/**
 * R20 ledger: write-ahead seals that never commit, and the independent
 * high-water anchor (#1793, verification round 2: D1 and 2b).
 *
 * D1: a seal inside a purge transaction that later fails must not leave phantom
 * records that (a) block every later purge with a regression error and (b) make
 * a restore delete rows that are still live.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as crypto from 'node:crypto';

type Db = {
  manifests: any[]; tombstones: any[];
  xact: string; system: string; statuses: Record<string, string | null>;
};
const db: Db = { manifests: [], tombstones: [], xact: '100', system: '7001', statuses: {} };

const fakeQ = {
  query: jest.fn(async (sql: string, params: any[] = []) => {
    if (/pg_advisory_xact_lock/.test(sql)) return { rows: [] };
    if (/pg_current_xact_id/.test(sql)) return { rows: [{ xact_id: db.xact, system_id: db.system }] };
    if (/^SELECT system_identifier::text AS system_id FROM pg_control_system\(\)$/.test(sql)) return { rows: [{ system_id: db.system }] };
    if (/pg_xact_status/.test(sql)) return { rows: [{ status: db.statuses[params[0]] ?? null }] };
    if (/count\(\*\)::int AS n FROM deletion_manifests/.test(sql)) {
      return { rows: [{ n: db.manifests.filter((m) => params[0].includes(m.id)).length }] };
    }
    if (/FROM deletion_manifests ORDER BY/.test(sql)) return { rows: db.manifests };
    if (/FROM deletion_manifest_scopes/.test(sql)) return { rows: [] };
    if (/FROM provenance_tombstones ORDER BY/.test(sql)) return { rows: db.tombstones };
    throw new Error(`unexpected sql: ${sql.slice(0, 60)}`);
  }),
};

jest.mock('@/lib/db/postgres', () => ({
  query: jest.fn(),
  transaction: jest.fn(async (cb: any) => cb(fakeQ)),
}));

import {
  planPendingR20Resolution, resolvePendingR20SealAsCommitted, sealR20DeletionLedger, verifyR20DeletionLedger, type R20LedgerPaths,
} from '../r20DeletionLedger';
import { ledgerRestoreSql } from '../r20LedgerRestoreSql';

const AT = '2026-12-08T10:00:00.000Z';
const manifest = (id: string) => ({
  id, reason_class: 'sanctuary_purge', incident_ref: null, authorized_by: 'member:sanctuary_close',
  executed_at: AT, created_at: AT, note: null,
});
const tomb = (mid: string, kind: string, oid: string) => ({
  id: crypto.randomUUID(), manifest_id: mid, object_kind: kind, object_id: oid, tombstoned_at: AT,
});
const M1 = '00000000-0000-4000-8000-0000000000a1';
const M2 = '00000000-0000-4000-8000-0000000000b2';

let dir: string;
let paths: R20LedgerPaths;
const codeOf = async (p: Promise<unknown>) => p.then(() => 'ok', (e: any) => e?.code ?? String(e));
const syncCode = (f: () => unknown) => { try { f(); return 'ok'; } catch (e: any) { return e?.code ?? String(e); } };

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r20-pending-'));
  paths = {
    ledgerFile: path.join(dir, 'ledger.json'),
    highWaterFile: path.join(dir, 'high.json'),
    keyFile: path.join(dir, 'key'),
  };
  fs.writeFileSync(paths.keyFile, crypto.randomBytes(32).toString('hex'));
  Object.assign(db, { manifests: [], tombstones: [], xact: '99', statuses: {} });
  process.env.R20_LEDGER_ALLOW_INITIALIZE = 'true';
  await sealR20DeletionLedger(paths); // generation 1, empty
  delete process.env.R20_LEDGER_ALLOW_INITIALIZE;
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

/** Member A's purge transaction (xact 100) seals, then fails before commit. */
async function sealThenAbort() {
  db.xact = '100';
  db.manifests = [manifest(M1)];
  db.tombstones = [tomb(M1, 'conversation_turns', '501')];
  await sealR20DeletionLedger(paths, fakeQ as any);
  // The transaction rolls back: nothing it wrote exists.
  db.manifests = []; db.tombstones = []; db.statuses['100'] = 'aborted';
}

describe('write-ahead seal that never commits (D1)', () => {
  it('marks what it added as pending on its transaction', async () => {
    await sealThenAbort();
    const { envelope } = verifyR20DeletionLedger(paths);
    expect(envelope.pending).toEqual({ xact_id: '100', system_id: '7001', manifest_ids: [M1] });
  });

  it('a governed restore refuses while a seal is pending (never acts on records that may not exist)', async () => {
    await sealThenAbort();
    expect(syncCode(() => ledgerRestoreSql(paths))).toBe('R20_LEDGER_PENDING');
  });

  it("the next member's purge is NOT blocked: the aborted seal's records are dropped", async () => {
    await sealThenAbort();
    db.xact = '101';
    db.manifests = [manifest(M2)];
    db.tombstones = [tomb(M2, 'conversation_turns', '777')];
    expect(await codeOf(sealR20DeletionLedger(paths, fakeQ as any))).toBe('ok');
    const { envelope } = verifyR20DeletionLedger(paths);
    expect(envelope.payload.manifests.map((m) => m.id)).toEqual([M2]);
    expect(envelope.payload.tombstones.map((t) => t.object_id)).toEqual(['777']);
  });

  it('after the confirming seal, the restore carries no tombstone of the aborted purge (no over-delete)', async () => {
    await sealThenAbort();
    db.xact = '102';
    expect(await codeOf(sealR20DeletionLedger(paths))).toBe('ok'); // post-commit confirm / reconcile
    const r = ledgerRestoreSql(paths);
    expect(r.tombstones).toBe(0);
    expect(r.sql).not.toMatch(/'501'/);
  });

  it('a committed write-ahead seal stands and is confirmed', async () => {
    db.xact = '100';
    db.manifests = [manifest(M1)];
    db.tombstones = [tomb(M1, 'conversation_turns', '501')];
    await sealR20DeletionLedger(paths, fakeQ as any);
    db.statuses['100'] = 'committed'; db.xact = '102';
    await sealR20DeletionLedger(paths);
    const { envelope } = verifyR20DeletionLedger(paths);
    expect(envelope.pending).toBeUndefined();
    expect(ledgerRestoreSql(paths).tombstones).toBe(1);
  });

  it('a real regression (committed record missing from the database) still refuses', async () => {
    db.xact = '100';
    db.manifests = [manifest(M1)];
    db.tombstones = [tomb(M1, 'conversation_turns', '501')];
    await sealR20DeletionLedger(paths, fakeQ as any);
    db.statuses['100'] = 'committed'; db.xact = '102';
    db.manifests = []; db.tombstones = []; // e.g. the database was restored to an older state
    expect(await codeOf(sealR20DeletionLedger(paths))).toBe('R20_LEDGER_DATABASE_REGRESSION');
  });

  it('refuses when the pending transaction cannot be settled (unknown status, or another cluster)', async () => {
    await sealThenAbort();
    db.statuses['100'] = null; db.xact = '101';
    expect(await codeOf(sealR20DeletionLedger(paths))).toBe('R20_LEDGER_PENDING_UNRESOLVED');
    db.statuses['100'] = 'aborted'; db.system = '9999';
    expect(await codeOf(sealR20DeletionLedger(paths))).toBe('R20_LEDGER_PENDING_UNRESOLVED');
    db.system = '7001';
  });

  it('an aborted status is not trusted if the records are present', async () => {
    await sealThenAbort();
    db.manifests = [manifest(M1)]; db.xact = '101';
    expect(await codeOf(sealR20DeletionLedger(paths))).toBe('R20_LEDGER_PENDING_UNRESOLVED');
  });

  it('the pending mark is authenticated: removing it breaks the HMAC', async () => {
    await sealThenAbort();
    const env = JSON.parse(fs.readFileSync(paths.ledgerFile, 'utf8'));
    delete env.pending;
    fs.writeFileSync(paths.ledgerFile, JSON.stringify(env));
    expect(syncCode(() => verifyR20DeletionLedger(paths))).toBe('R20_LEDGER_HMAC_INVALID');
  });
});

describe('independent high-water anchor (2b mitigation)', () => {
  async function sealGen2(p: R20LedgerPaths) {
    db.xact = '200'; db.manifests = [manifest(M2)]; db.tombstones = [tomb(M2, 'episodic_memories', '9')];
    await sealR20DeletionLedger(p);
  }

  it('WITHOUT an anchor, a coherent ledger + high-water rollback still verifies (the open limit)', async () => {
    const l1 = fs.readFileSync(paths.ledgerFile); const h1 = fs.readFileSync(paths.highWaterFile);
    await sealGen2(paths);
    fs.writeFileSync(paths.ledgerFile, l1); fs.writeFileSync(paths.highWaterFile, h1);
    expect(syncCode(() => verifyR20DeletionLedger(paths))).toBe('ok');
  });

  it('WITH an anchor, the same rollback is refused', async () => {
    const anchored = { ...paths, anchorFile: path.join(dir, 'elsewhere', 'anchor.json') };
    process.env.R20_HIGH_WATER_ANCHOR_ALLOW_INITIALIZE = 'true';
    await sealR20DeletionLedger(anchored); // explicit anchor initialization
    delete process.env.R20_HIGH_WATER_ANCHOR_ALLOW_INITIALIZE;
    const l1 = fs.readFileSync(paths.ledgerFile); const h1 = fs.readFileSync(paths.highWaterFile);
    await sealGen2(anchored);
    fs.writeFileSync(paths.ledgerFile, l1); fs.writeFileSync(paths.highWaterFile, h1);
    expect(syncCode(() => verifyR20DeletionLedger(anchored))).toBe('R20_LEDGER_STALE_ANCHOR');
    expect(syncCode(() => ledgerRestoreSql(anchored))).toBe('R20_LEDGER_STALE_ANCHOR');
  });

  it('a configured anchor is required: missing refuses, and is never created implicitly', async () => {
    const anchored = { ...paths, anchorFile: path.join(dir, 'anchor.json') };
    expect(syncCode(() => verifyR20DeletionLedger(anchored))).toBe('R20_HIGH_WATER_ANCHOR_MISSING');
    expect(await codeOf(sealR20DeletionLedger(anchored))).toBe('R20_HIGH_WATER_ANCHOR_MISSING');
    expect(fs.existsSync(anchored.anchorFile)).toBe(false);
  });
});

describe('operator way out when the pending seal\'s cluster is gone (F2)', () => {
  /** The cluster the purge ran in no longer exists: a different cluster answers. */
  async function pendingOnLostCluster() {
    await sealThenAbort();
    db.system = '9999';
  }
  const resolve = (who: string, confirmation: string, p: R20LedgerPaths = paths) =>
    codeOf(resolvePendingR20SealAsCommitted(fakeQ as any, { authorizedBy: who, confirmation, probeOriginal: gone }, p));
  afterEach(() => { db.system = '7001'; delete process.env.R20_LEDGER_RESOLVE_PENDING_AS_COMMITTED; });
  const gone = async () => ({ reachable: false as const });

  it('an ordinary seal cannot settle it, and a restore refuses (fail closed, unchanged)', async () => {
    await pendingOnLostCluster();
    expect(await codeOf(sealR20DeletionLedger(paths))).toBe('R20_LEDGER_PENDING_UNRESOLVED');
    expect(syncCode(() => ledgerRestoreSql(paths))).toBe('R20_LEDGER_PENDING');
  });

  it('refuses while the pending seal\'s own cluster is still here: the ordinary seal must settle it', async () => {
    await sealThenAbort();
    expect(await codeOf(planPendingR20Resolution(fakeQ as any, gone, paths))).toBe('R20_LEDGER_PENDING_RESOLVABLE');
  });

  it('a name alone is never enough: it needs the switch, the key-bound confirmation for THIS generation, and a pending seal', async () => {
    process.env.R20_LEDGER_RESOLVE_PENDING_AS_COMMITTED = 'true';
    expect(await resolve('FICTIONAL-OPERATOR', 'x')).toBe('R20_LEDGER_NOT_PENDING');
    await pendingOnLostCluster();
    const { confirmation } = await planPendingR20Resolution(fakeQ as any, gone, paths);
    expect(confirmation).toMatch(/^[0-9a-f]{16}$/);
    expect(await resolve('FICTIONAL-OPERATOR', '0000000000000000')).toBe('R20_LEDGER_RESOLVE_CONFIRMATION_INVALID');
    expect(await resolve('  ', confirmation)).toBe('R20_LEDGER_RESOLVE_AUTHORIZER_REQUIRED');
    delete process.env.R20_LEDGER_RESOLVE_PENDING_AS_COMMITTED;
    expect(await resolve('FICTIONAL-OPERATOR', confirmation)).toBe('R20_LEDGER_RESOLVE_NOT_ENABLED');
    expect(verifyR20DeletionLedger(paths).envelope.pending).toBeDefined();
  });

  it('keeps the records as committed, records an administrative resolution (not a verified purge), and a restore proceeds', async () => {
    await pendingOnLostCluster();
    const before = verifyR20DeletionLedger(paths).envelope;
    const { confirmation } = await planPendingR20Resolution(fakeQ as any, gone, paths);
    process.env.R20_LEDGER_RESOLVE_PENDING_AS_COMMITTED = 'true';
    expect(await resolve('FICTIONAL-OPERATOR', confirmation)).toBe('ok');
    const after = verifyR20DeletionLedger(paths).envelope;
    expect(after.generation).toBe(before.generation + 1);
    expect(after.pending).toBeUndefined();
    expect(after.payload).toEqual(before.payload);
    expect(after.administrative_resolutions).toEqual([expect.objectContaining({
      basis: 'pending_seal_cluster_unavailable', xact_id: '100', system_id: '7001', manifest_ids: [M1],
      resolved_on_system_id: '9999', authorized_by: 'FICTIONAL-OPERATOR', original_probe: 'unreachable',
    })]);
    const r = ledgerRestoreSql(paths);
    expect(r.administrativelyResolved).toBe(1);
  });

  it('a repeated run, or a replay of the old confirmation, changes nothing', async () => {
    await pendingOnLostCluster();
    const { confirmation } = await planPendingR20Resolution(fakeQ as any, gone, paths);
    process.env.R20_LEDGER_RESOLVE_PENDING_AS_COMMITTED = 'true';
    await resolve('FICTIONAL-OPERATOR', confirmation);
    const once = fs.readFileSync(paths.ledgerFile, 'utf8');
    expect(await resolve('FICTIONAL-OPERATOR', confirmation)).toBe('R20_LEDGER_NOT_PENDING');
    expect(fs.readFileSync(paths.ledgerFile, 'utf8')).toBe(once);
  });

  it('the resolution is carried by every later seal, and tampering with it is detected', async () => {
    await pendingOnLostCluster();
    const { confirmation } = await planPendingR20Resolution(fakeQ as any, gone, paths);
    process.env.R20_LEDGER_RESOLVE_PENDING_AS_COMMITTED = 'true';
    await resolve('FICTIONAL-OPERATOR', confirmation);
    // The restored database now holds the ledger's records (the restore merges them); a later member purge seals.
    const sealed = verifyR20DeletionLedger(paths).envelope.payload;
    db.manifests = [...sealed.manifests, manifest(M2)];
    db.tombstones = [...sealed.tombstones, tomb(M2, 'conversation_turns', '777')];
    await sealR20DeletionLedger(paths);
    const later = verifyR20DeletionLedger(paths).envelope;
    expect(later.administrative_resolutions?.[0]?.manifest_ids).toEqual([M1]);
    const forged = JSON.parse(fs.readFileSync(paths.ledgerFile, 'utf8'));
    forged.administrative_resolutions = [];
    fs.writeFileSync(paths.ledgerFile, JSON.stringify(forged));
    expect(syncCode(() => verifyR20DeletionLedger(paths))).not.toBe('ok');
  });

  it('writes the anchor too, so a configured anchor still verifies', async () => {
    const anchored = { ...paths, anchorFile: path.join(dir, 'anchor.json') };
    process.env.R20_HIGH_WATER_ANCHOR_ALLOW_INITIALIZE = 'true';
    await sealR20DeletionLedger(anchored);
    delete process.env.R20_HIGH_WATER_ANCHOR_ALLOW_INITIALIZE;
    db.xact = '100'; db.manifests = [manifest(M1)]; db.tombstones = [tomb(M1, 'conversation_turns', '501')];
    await sealR20DeletionLedger(anchored, fakeQ as any);
    db.system = '9999';
    const { confirmation } = await planPendingR20Resolution(fakeQ as any, gone, anchored);
    process.env.R20_LEDGER_RESOLVE_PENDING_AS_COMMITTED = 'true';
    expect(await resolve('FICTIONAL-OPERATOR', confirmation, anchored)).toBe('ok');
    expect(syncCode(() => verifyR20DeletionLedger(anchored))).toBe('ok');
  });

  it('refuses when the original address still answers: as the pending seal\'s cluster, or as some other cluster', async () => {
    await pendingOnLostCluster();
    const alive = async () => ({ reachable: true as const, system_id: '7001' });
    const other = async () => ({ reachable: true as const, system_id: '5555' });
    expect(await codeOf(planPendingR20Resolution(fakeQ as any, alive, paths))).toBe('R20_LEDGER_PENDING_RESOLVABLE');
    expect(await codeOf(planPendingR20Resolution(fakeQ as any, other, paths))).toBe('R20_LEDGER_RESOLVE_ORIGINAL_MISMATCH');
    const { confirmation } = await planPendingR20Resolution(fakeQ as any, gone, paths);
    process.env.R20_LEDGER_RESOLVE_PENDING_AS_COMMITTED = 'true';
    expect(await codeOf(resolvePendingR20SealAsCommitted(fakeQ as any, { authorizedBy: 'FICTIONAL-OPERATOR', confirmation, probeOriginal: alive }, paths)))
      .toBe('R20_LEDGER_PENDING_RESOLVABLE');
    expect(verifyR20DeletionLedger(paths).envelope.pending).toBeDefined();
  });

  it('a MISTAKEN resolution (the original was alive after all) never jams the ledger: the next seal there settles it and withdraws the resolution', async () => {
    await pendingOnLostCluster();                       // Ione's purge (xact 100) aborted on cluster 7001
    const { confirmation } = await planPendingR20Resolution(fakeQ as any, gone, paths); // probe wrongly says unreachable
    process.env.R20_LEDGER_RESOLVE_PENDING_AS_COMMITTED = 'true';
    expect(await resolve('FICTIONAL-OPERATOR', confirmation)).toBe('ok');
    db.system = '7001';                                 // the next seal runs on the original cluster, where M1 never committed
    expect(await codeOf(sealR20DeletionLedger(paths))).toBe('ok');
    const env = verifyR20DeletionLedger(paths).envelope;
    expect(env.payload.manifests.map((m) => m.id)).not.toContain(M1);
    expect(env.administrative_resolutions?.[0]?.withdrawn).toEqual(expect.objectContaining({ reason: 'original_cluster_reachable', outcome: 'aborted' }));
    // And it stays settled: a further purge seals normally.
    db.xact = '200'; db.manifests = [manifest(M2)]; db.tombstones = [tomb(M2, 'conversation_turns', '777')];
    expect(await codeOf(sealR20DeletionLedger(paths))).toBe('ok');
  });

  it('a mistaken resolution whose original transaction DID commit keeps its records', async () => {
    await pendingOnLostCluster();
    db.statuses['100'] = 'committed';
    const sealedPayload = verifyR20DeletionLedger(paths).envelope.payload;
    const { confirmation } = await planPendingR20Resolution(fakeQ as any, gone, paths);
    process.env.R20_LEDGER_RESOLVE_PENDING_AS_COMMITTED = 'true';
    await resolve('FICTIONAL-OPERATOR', confirmation);
    db.system = '7001'; db.manifests = [...sealedPayload.manifests]; db.tombstones = [...sealedPayload.tombstones];
    expect(await codeOf(sealR20DeletionLedger(paths))).toBe('ok');
    const env = verifyR20DeletionLedger(paths).envelope;
    expect(env.payload.manifests.map((m) => m.id)).toContain(M1);
    expect(env.administrative_resolutions?.[0]?.withdrawn?.outcome).toBe('committed');
  });
});
