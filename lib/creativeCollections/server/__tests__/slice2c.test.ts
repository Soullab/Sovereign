/**
 * Creative Collections slice 2C (#2417): routes, store and the Mac worker client, end to end.
 *
 * Runs against an ISOLATED local test database only, named by CC_2C_TEST_DATABASE_URL, which
 * must be on localhost and end in "_test". Skipped when it is not set (CI has no database).
 * Synthetic files only. The route handlers are called directly; the worker client's fetch is
 * routed to them in-process, so nothing touches a network. Admin auth is replaced by a test
 * double that reads x-test-member; everything below it is real.
 *
 *   createdb maia_cc_2c_test
 *   psql maia_cc_2c_test -c "CREATE TABLE members (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), admin_role text)"
 *   psql maia_cc_2c_test -f database/migrations/20261207000001_creative_collections_2c.sql
 *   CC_2C_TEST_DATABASE_URL=postgresql://soullab@localhost:5432/maia_cc_2c_test npx jest lib/creativeCollections/server
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll, jest } from '@jest/globals';
import { randomBytes } from 'crypto';
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

import { NextRequest, NextResponse } from 'next/server';

const DB = process.env.CC_2C_TEST_DATABASE_URL;
const suite = DB ? describe : describe.skip;
if (DB && !/^postgresql:\/\/[^@]+@(localhost|127\.0\.0\.1)(:\d+)?\/[a-z0-9_]+_test$/.test(DB)) {
  throw new Error('CC_2C_TEST_DATABASE_URL must name a localhost database ending in _test');
}

// ── Auth test double: x-test-member → a personal session; x-test-password → the shared password ──
const people: Record<string, { memberId: string; role: string }> = {};
jest.mock('@/lib/admin/adminAuth', () => ({
  __esModule: true,
  checkAdminAuth: async (req: NextRequest, roles: string[]) => {
    if (req.headers.get('x-test-password')) return { authed: true, via: 'password', role: 'founder' };
    const who = people[req.headers.get('x-test-member') ?? ''];
    if (!who || !roles.includes(who.role)) return { authed: false, via: null };
    return { authed: true, via: 'member', role: who.role, memberId: who.memberId };
  },
  adminUnauthorized: () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
}));

jest.setTimeout(120_000);
const PIECE = 32 * 1024;

let root: string;
let pg: any;
let seal: typeof import('../../seal');
let worker: typeof import('../../worker');
let client: typeof import('../../workerClient');
let store: typeof import('../store');
let scan: typeof import('../../plaintextScan');
let synth: typeof import('../../__tests__/scenarios');
let vault: Awaited<ReturnType<typeof import('../../seal').generateVaultKeyPair>>;
const R: Record<string, any> = {};

suite('Creative Collections slice 2C', () => {
  beforeAll(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'cc-2c-'));
    Object.assign(process.env, {
      DATABASE_URL: DB,
      CREATIVE_COLLECTIONS_ENABLED: '1',
      CREATIVE_STAGING_PATH: path.join(root, 'prod-staging'),
      CREATIVE_REVIEW_PATH: path.join(root, 'prod-review'),
      CREATIVE_PIECE_SIZE: String(PIECE),
      CREATIVE_REVIEW_KEY: randomBytes(32).toString('base64'),
    });
    seal = require('../../seal');
    vault = await seal.generateVaultKeyPair();
    process.env.CREATIVE_VAULT_PUBLIC_KEY = Buffer.from(vault.publicKeyRaw).toString('base64');
    pg = require('@/lib/db/postgres');
    worker = require('../../worker');
    client = require('../../workerClient');
    store = require('../store');
    scan = require('../../plaintextScan');
    synth = require('../../__tests__/scenarios');
    R.collections = require('@/app/api/admin/creative-field/collections/route');
    R.collection = require('@/app/api/admin/creative-field/collections/[id]/route');
    R.vaultKey = require('@/app/api/admin/creative-field/vault-key/route');
    R.uploads = require('@/app/api/admin/creative-field/uploads/route');
    R.upload = require('@/app/api/admin/creative-field/uploads/[id]/route');
    R.piece = require('@/app/api/admin/creative-field/uploads/[id]/pieces/[index]/route');
    R.review = require('@/app/api/admin/creative-field/review/[id]/route');
    R.claim = require('@/app/api/creative-worker/claim/route');
    R.job = require('@/app/api/creative-worker/jobs/[id]/route');
    R.jobPiece = require('@/app/api/creative-worker/jobs/[id]/pieces/[index]/route');
    R.jobReview = require('@/app/api/creative-worker/jobs/[id]/review/route');
  });

  afterAll(async () => {
    await pg?.closePool?.();
    await fs.rm(root, { recursive: true, force: true });
  });

  let founder: string, ops: string, cto: string, outsider: string, token: string, tokenId: string;
  beforeEach(async () => {
    await pg.query(`TRUNCATE creative_events, creative_review_copies, creative_custody_jobs, creative_upload_pieces,
                    creative_originals, creative_collection_members, creative_collections, creative_worker_tokens CASCADE`);
    await pg.query(`DELETE FROM members`);
    const mk = async (role: string | null) => (await pg.query(`INSERT INTO members (admin_role) VALUES ($1) RETURNING id`, [role])).rows[0].id as string;
    founder = await mk('founder');
    ops = await mk('operations');
    cto = await mk('cto');
    outsider = await mk('tester');
    Object.assign(people, {
      founder: { memberId: founder, role: 'founder' },
      ops: { memberId: ops, role: 'operations' },
      cto: { memberId: cto, role: 'cto' },
      tester: { memberId: outsider, role: 'tester' },
    });
    const t = await store.createWorkerToken({ memberId: founder, role: 'founder' }, 'test worker');
    token = t.token;
    tokenId = t.id;
    for (const d of ['prod-staging', 'prod-review', 'mac']) await fs.rm(path.join(root, d), { recursive: true, force: true });
  });

  // ── helpers ────────────────────────────────────────────────────────────────
  const URLB = 'http://localhost';
  function req(method: string, url: string, opts: { as?: string; json?: unknown; bytes?: Uint8Array; headers?: Record<string, string> } = {}) {
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
    if (opts.as) headers['x-test-member'] = opts.as;
    let body: BodyInit | undefined;
    if (opts.json !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(opts.json);
    } else if (opts.bytes) body = Buffer.from(opts.bytes);
    return new NextRequest(`${URLB}${url}`, { method, headers, body });
  }
  const p = (o: Record<string, string>) => ({ params: Promise.resolve(o) });

  /** Route table for the in-process fetch the worker client and browser client use. */
  async function dispatch(url: string, init: RequestInit = {}, as?: string): Promise<Response> {
    const u = new URL(url, URLB);
    const method = (init.method ?? 'GET').toUpperCase();
    const headers = new Headers(init.headers);
    if (as) headers.set('x-test-member', as);
    const r = new NextRequest(u, { method, headers, body: init.body as BodyInit | undefined });
    const m = (re: RegExp) => re.exec(u.pathname);
    let x;
    if ((x = m(/^\/api\/admin\/creative-field\/vault-key$/))) return R.vaultKey[method](r);
    if ((x = m(/^\/api\/admin\/creative-field\/uploads$/))) return R.uploads[method](r);
    if ((x = m(/^\/api\/admin\/creative-field\/uploads\/([^/]+)$/))) return R.upload[method](r, p({ id: x[1] }));
    if ((x = m(/^\/api\/admin\/creative-field\/uploads\/([^/]+)\/pieces\/([^/]+)$/))) return R.piece[method](r, p({ id: x[1], index: x[2] }));
    if ((x = m(/^\/api\/creative-worker\/claim$/))) return R.claim[method](r);
    if ((x = m(/^\/api\/creative-worker\/jobs\/([^/]+)$/))) return R.job[method](r, p({ id: x[1] }));
    if ((x = m(/^\/api\/creative-worker\/jobs\/([^/]+)\/pieces\/([^/]+)$/))) return R.jobPiece[method](r, p({ id: x[1], index: x[2] }));
    if ((x = m(/^\/api\/creative-worker\/jobs\/([^/]+)\/review$/))) return R.jobReview[method](r, p({ id: x[1] }));
    return new Response('no route', { status: 599 });
  }

  async function newCollection(title = 'Ink studies') {
    const r = await R.collections.POST(req('POST', '/api/admin/creative-field/collections', { as: 'founder', json: { title } }));
    expect(r.status).toBe(201);
    return (await r.json()).id as string;
  }

  /** The browser path (uploadClient), as a given person. */
  async function browserUpload(file: string, collectionId: string, as = 'founder', opts: { failAfterPieces?: number; store?: any } = {}) {
    const { uploadOriginal } = require('../../uploadClient');
    const buf = await fs.readFile(file);
    const blob = new Blob([buf]);
    Object.assign(blob, { name: path.basename(file), lastModified: Date.UTC(2026, 11, 6) });
    let pieces = 0;
    const f = async (u: string, init?: RequestInit) => {
      if (opts.failAfterPieces !== undefined && /\/pieces\/\d+$/.test(u) && pieces++ >= opts.failAfterPieces) throw Object.assign(new Error('connection lost'), { status: 400 });
      return dispatch(u, init, as);
    };
    return uploadOriginal(blob, collectionId, 'none', { fetch: f, store: opts.store });
  }

  function memStore() {
    const m = new Map<string, any>();
    return { get: async (k: string) => m.get(k), put: async (k: string, v: any) => void m.set(k, v), delete: async (k: string) => void m.delete(k), m };
  }

  async function macConfig(over: Partial<import('../../workerClient').WorkerClientConfig> = {}) {
    const mac = path.join(root, 'mac');
    for (const d of ['vault', 'backup', 'tmp']) await fs.mkdir(path.join(mac, d), { recursive: true });
    return {
      baseUrl: URLB,
      token,
      vault,
      vaultDir: path.join(mac, 'vault'),
      backupDir: path.join(mac, 'backup'),
      tmpDir: path.join(mac, 'tmp'),
      eventsFile: path.join(mac, 'events.jsonl'),
      thresholds: { maxPressureLevel: 1, maxSwapOuts: 0, minFreeBytes: { internal: 35 * 2 ** 30 }, minAvailableMemoryBytes: 6 * 2 ** 30 },
      volumes: {},
      sampleSeconds: 0,
      fetchFn: ((u: string, init?: RequestInit) => dispatch(u, init)) as typeof fetch,
      checkVolume: async () => ({ ok: true }),
      driveOf: async (d: string) => (d.includes(`${path.sep}backup`) ? 'disk-backup' : 'disk-vault'),
      sample: async () => ({ pressureLevel: 1, swapOuts: 0, freeBytes: { internal: 60 * 2 ** 30 }, availableMemoryBytes: 18 * 2 ** 30, load1: 4, blocking: [] }),
      ...over,
    } as import('../../workerClient').WorkerClientConfig;
  }

  async function syntheticImage() {
    const dir = path.join(root, 'inbox');
    await fs.mkdir(dir, { recursive: true });
    return synth.syntheticJpeg(dir);
  }

  // ── The journey ──────────────────────────────────────────────────────────────

  it('journey: browser seals and uploads → worker preserves → review copy → founder sees it', async () => {
    const cid = await newCollection();
    const s = await syntheticImage();
    const up = await browserUpload(s.file, cid);
    expect(up.status).toBe('staged');

    const out = await client.runOnce(await macConfig());
    expect(out).toMatchObject({ outcome: 'preserved', id: up.id, review: 'sent' });

    const [vaultName] = await fs.readdir(path.join(root, 'mac', 'vault'));
    expect((await fs.readFile(path.join(root, 'mac', 'vault', vaultName))).equals(await fs.readFile(s.file))).toBe(true);
    expect((await fs.readFile(path.join(root, 'mac', 'backup', vaultName))).equals(await fs.readFile(s.file))).toBe(true);
    await expect(fs.access(path.join(root, 'prod-staging', up.id))).rejects.toThrow(); // staging deleted after custody

    const d = await (await R.collection.GET(req('GET', `/api/admin/creative-field/collections/${cid}`, { as: 'founder' }), p({ id: cid }))).json();
    expect(d.originals).toEqual([expect.objectContaining({ id: up.id, state: 'preserved', review: 'image' })]);
    const rv = await R.review.GET(req('GET', `/api/admin/creative-field/review/${up.id}`, { as: 'founder' }), p({ id: up.id }));
    expect(rv.status).toBe(200);
    expect(rv.headers.get('cache-control')).toContain('no-store');
    const img = Buffer.from(await rv.arrayBuffer());
    expect(img.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))).toBe(true);
    expect(img.includes(s.canary)).toBe(false);

    const ev = (await pg.query(`SELECT action FROM creative_events WHERE original_id = $1 ORDER BY id`, [up.id])).rows.map((r: any) => r.action);
    expect(ev).toEqual(['upload_started', 'upload_staged', 'job_claimed', 'vault_written', 'backup_written', 'custody_verified', 'preserved', 'review_stored', 'review_viewed']);
  });

  it('no plaintext on production: staging, database and events hold no original bytes, name or metadata', async () => {
    const cid = await newCollection();
    const s = await syntheticImage();
    const up = await browserUpload(s.file, cid);
    expect(await scan.scanForPlaintext(path.join(root, 'prod-staging'), [s.canary, s.name])).toEqual([]);
    const dump = JSON.stringify((await pg.query(`SELECT row_to_json(t) FROM (SELECT * FROM creative_originals) t UNION ALL SELECT row_to_json(e) FROM creative_events e`)).rows);
    expect(dump.includes(s.name)).toBe(false);
    expect(dump.includes(s.canary)).toBe(false);
    expect(dump.includes('image/jpeg')).toBe(false);
    expect(dump.includes(s.sha256)).toBe(false); // the plaintext fingerprint appears only after custody
    // and an unsealed upload is refused at the door
    const raw = await fs.readFile(s.file);
    const h = (await seal.createSealContext(vault.publicKeyRaw, raw.length, { pieceSize: PIECE })).header;
    await R.uploads.POST(req('POST', '/api/admin/creative-field/uploads', { as: 'founder', json: { collectionId: cid, header: h, people: 'none' } }));
    const bad = await R.piece.PUT(req('PUT', `/x`, { as: 'founder', bytes: raw.subarray(0, PIECE + 16) }), p({ id: h.id, index: '0' }));
    expect(bad.status).toBe(400);
    expect((await bad.json()).code).toBe('not_sealed');
    void up;
  });

  // ── Access ───────────────────────────────────────────────────────────────────

  it('cross-user refusal: unassigned staff, the tester role, ID guessing and the shared password are refused', async () => {
    const cid = await newCollection();
    const s = await syntheticImage();
    const up = await browserUpload(s.file, cid);
    await client.runOnce(await macConfig());

    for (const as of ['ops', 'cto']) {
      const list = await (await R.collections.GET(req('GET', '/x', { as }))).json();
      expect(list.collections).toEqual([]);
      expect((await R.collection.GET(req('GET', '/x', { as }), p({ id: cid }))).status).toBe(404);
      expect((await R.review.GET(req('GET', '/x', { as }), p({ id: up.id }))).status).toBe(404);
      expect((await R.uploads.POST(req('POST', '/x', { as, json: { collectionId: cid, header: { id: 'x' }, people: 'none' } }))).status).toBe(400);
    }
    expect((await R.collections.GET(req('GET', '/x', { as: 'tester' }))).status).toBe(401);
    expect((await R.collections.GET(req('GET', '/x'))).status).toBe(401);
    const pw = await R.collections.GET(req('GET', '/x', { headers: { 'x-test-password': '1' } }));
    expect(pw.status).toBe(403);
    // staff may not create, assign or close
    expect((await R.collections.POST(req('POST', '/x', { as: 'ops', json: { title: 'Mine' } }))).status).toBe(404);
    expect((await R.collection.POST(req('POST', '/x', { as: 'ops', json: { action: 'assign', memberId: ops } }), p({ id: cid }))).status).toBe(404);
    // a guessed id answers the same as a missing one
    const guess = randomBytes(16).toString('hex');
    expect((await R.review.GET(req('GET', '/x', { as: 'founder' }), p({ id: guess }))).status).toBe(404);
  });

  it('assignment grants exactly one collection; revoking ends access on the next request, preview links included', async () => {
    const a = await newCollection('A');
    const b = await newCollection('B');
    const s = await syntheticImage();
    const up = await browserUpload(s.file, a);
    await client.runOnce(await macConfig());
    await R.collection.POST(req('POST', '/x', { as: 'founder', json: { action: 'assign', memberId: ops } }), p({ id: a }));

    const list = await (await R.collections.GET(req('GET', '/x', { as: 'ops' }))).json();
    expect(list.collections.map((c: any) => c.id)).toEqual([a]);
    expect((await R.collection.GET(req('GET', '/x', { as: 'ops' }), p({ id: b }))).status).toBe(404);
    expect((await R.review.GET(req('GET', '/x', { as: 'ops' }), p({ id: up.id }))).status).toBe(200);

    await R.collection.POST(req('POST', '/x', { as: 'founder', json: { action: 'revoke', memberId: ops } }), p({ id: a }));
    expect((await R.review.GET(req('GET', '/x', { as: 'ops' }), p({ id: up.id }))).status).toBe(404);
    expect((await R.collection.GET(req('GET', '/x', { as: 'ops' }), p({ id: a }))).status).toBe(404);

    // revoking the copy itself, and closing the collection, end it for everyone
    await R.review.DELETE(req('DELETE', '/x', { as: 'founder' }), p({ id: up.id }));
    expect((await R.review.GET(req('GET', '/x', { as: 'founder' }), p({ id: up.id }))).status).toBe(404);
  });

  it('closing a collection expires its review copies and stops uploads', async () => {
    const cid = await newCollection();
    const s = await syntheticImage();
    const up = await browserUpload(s.file, cid);
    await client.runOnce(await macConfig());
    expect((await R.review.GET(req('GET', '/x', { as: 'founder' }), p({ id: up.id }))).status).toBe(200);
    await R.collection.POST(req('POST', '/x', { as: 'founder', json: { action: 'close' } }), p({ id: cid }));
    expect((await R.review.GET(req('GET', '/x', { as: 'founder' }), p({ id: up.id }))).status).toBe(404);
    await expect(browserUpload(s.file, cid)).rejects.toThrow();
  });

  it('worker and member credentials never cross', async () => {
    const auth = { authorization: `Bearer ${token}` };
    expect((await R.collections.GET(req('GET', '/x', { headers: auth }))).status).toBe(401);
    expect((await R.claim.POST(req('POST', '/x', { as: 'founder' }))).status).toBe(401);
    expect((await R.claim.POST(req('POST', '/x', { headers: auth }))).status).toBe(200);
    await store.revokeWorkerToken({ memberId: founder, role: 'founder' }, tokenId);
    expect((await R.claim.POST(req('POST', '/x', { headers: auth }))).status).toBe(401);
  });

  it('switched off: every route answers 404', async () => {
    process.env.CREATIVE_COLLECTIONS_ENABLED = '0';
    try {
      expect((await R.collections.GET(req('GET', '/x', { as: 'founder' }))).status).toBe(404);
      expect((await R.claim.POST(req('POST', '/x', { headers: { authorization: `Bearer ${token}` } }))).status).toBe(404);
    } finally {
      process.env.CREATIVE_COLLECTIONS_ENABLED = '1';
    }
  });

  // ── Interrupted uploads ──────────────────────────────────────────────────────

  it('an interrupted upload resumes from where it stopped and sends only what is missing', async () => {
    const cid = await newCollection();
    const s = await syntheticImage();
    const mem = memStore();
    await expect(browserUpload(s.file, cid, 'founder', { failAfterPieces: 3, store: mem })).rejects.toThrow('connection lost');
    expect(mem.m.size).toBe(1);
    const [rec] = [...mem.m.values()];
    const st = await (await R.upload.GET(req('GET', '/x', { as: 'founder' }), p({ id: rec.ctx.header.id }))).json();
    expect(st.status).toBe('uploading');
    expect(st.missing.length).toBe(rec.ctx.header.pieceCount - 3);
    // nothing to claim while it is unfinished
    expect(await client.runOnce(await macConfig())).toEqual({ outcome: 'idle' });

    const done = await browserUpload(s.file, cid, 'founder', { store: mem });
    expect(done).toEqual({ id: rec.ctx.header.id, status: 'staged' });
    expect(mem.m.size).toBe(0);
    expect(await client.runOnce(await macConfig())).toMatchObject({ outcome: 'preserved', id: done.id });
  });

  it('an abandoned upload is purged after 24 hours and can never be read', async () => {
    const cid = await newCollection();
    const s = await syntheticImage();
    const mem = memStore();
    await expect(browserUpload(s.file, cid, 'founder', { failAfterPieces: 2, store: mem })).rejects.toThrow();
    const id = [...mem.m.values()][0].ctx.header.id;
    expect(await store.purgeAbandoned(new Date(Date.now() + 23 * 3600_000))).toEqual([]);
    expect(await store.purgeAbandoned(new Date(Date.now() + 25 * 3600_000))).toEqual([id]);
    await expect(fs.access(path.join(root, 'prod-staging', id))).rejects.toThrow();
    expect((await pg.query(`SELECT status FROM creative_originals WHERE id = $1`, [id])).rows[0].status).toBe('purged');
    expect((await R.piece.PUT(req('PUT', '/x', { as: 'founder', bytes: randomBytes(PIECE + 16) }), p({ id, index: '5' }))).status).toBe(409);
  });

  it('pieces are write-once: a resent identical piece is fine, a different one is refused', async () => {
    const cid = await newCollection();
    const h = (await seal.createSealContext(vault.publicKeyRaw, PIECE * 3, { pieceSize: PIECE })).header;
    await R.uploads.POST(req('POST', '/x', { as: 'founder', json: { collectionId: cid, header: h, people: 'none' } }));
    const a = randomBytes(PIECE + 16);
    expect((await R.piece.PUT(req('PUT', '/x', { as: 'founder', bytes: a }), p({ id: h.id, index: '0' }))).status).toBe(200);
    expect((await R.piece.PUT(req('PUT', '/x', { as: 'founder', bytes: a }), p({ id: h.id, index: '0' }))).status).toBe(200);
    expect((await R.piece.PUT(req('PUT', '/x', { as: 'founder', bytes: randomBytes(PIECE + 16) }), p({ id: h.id, index: '0' }))).status).toBe(409);
    // another person cannot add to someone else's upload
    await R.collection.POST(req('POST', '/x', { as: 'founder', json: { action: 'assign', memberId: ops } }), p({ id: cid }));
    expect((await R.piece.PUT(req('PUT', '/x', { as: 'ops', bytes: a }), p({ id: h.id, index: '1' }))).status).toBe(404);
    // a header sealed to another vault is refused
    const other = await seal.generateVaultKeyPair();
    const h2 = (await seal.createSealContext(other.publicKeyRaw, PIECE, { pieceSize: PIECE })).header;
    expect((await R.uploads.POST(req('POST', '/x', { as: 'founder', json: { collectionId: cid, header: h2, people: 'none' } }))).status).toBe(400);
  });

  // ── Jobs: duplicates, leases, recovery ───────────────────────────────────────

  it('duplicate jobs: two workers never hold the same job; an expired lease can be taken over', async () => {
    const cid = await newCollection();
    const s = await syntheticImage();
    const up = await browserUpload(s.file, cid);
    const t2 = await store.createWorkerToken({ memberId: founder, role: 'founder' }, 'second worker');
    const w2 = (await pg.query(`SELECT id FROM creative_worker_tokens WHERE id = $1`, [t2.id])).rows[0].id;
    const [c1, c2] = await Promise.all([store.claimJob(tokenId), store.claimJob(w2)]);
    expect([c1, c2].filter(Boolean)).toHaveLength(1);
    const held = (c1 ?? c2)!;
    // the other worker cannot use the lease it does not hold
    expect((await R.jobPiece.GET(req('GET', '/x', { headers: { authorization: `Bearer ${t2.token}`, 'x-creative-lease': randomBytes(32).toString('hex') } }), p({ id: up.id, index: '0' }))).status).toBe(403);
    expect(await store.claimJob(w2)).toBeNull();
    // after the lease runs out, it can be claimed again, and the old lease stops working
    const later = new Date(Date.now() + 16 * 60_000);
    const again = await store.claimJob(w2, later);
    expect(again?.id).toBe(up.id);
    expect(again?.lease).not.toBe(held.lease);
    await expect(store.readSealed(up.id, held.lease, 0)).rejects.toMatchObject({ status: 403 });
  });

  it('recovery after an interruption mid-job: the next pass finishes it with one vault copy', async () => {
    const cid = await newCollection();
    const s = await syntheticImage();
    const up = await browserUpload(s.file, cid);
    // first pass dies after the vault copy is written (the backup copy fails)
    const cfg = await macConfig({ copyToBackup: async () => { throw new Error('backup drive went away'); } });
    await expect(client.runOnce(cfg)).rejects.toThrow('backup drive went away');
    expect((await fs.readdir(cfg.vaultDir)).filter((n) => !n.startsWith('.'))).toHaveLength(1);
    expect((await pg.query(`SELECT state FROM creative_custody_jobs WHERE original_id = $1`, [up.id])).rows[0].state).toBe('pending');
    // second pass completes; still exactly one vault copy, and staging is gone
    const out = await client.runOnce(await macConfig());
    expect(out).toMatchObject({ outcome: 'preserved', id: up.id });
    expect((await fs.readdir(cfg.vaultDir)).filter((n) => !n.startsWith('.'))).toHaveLength(1);
    const claims = (await pg.query(`SELECT count(*)::int AS n FROM creative_events WHERE original_id = $1 AND action = 'job_claimed'`, [up.id])).rows[0].n;
    expect(claims).toBe(2);
  });

  it('missing backup drive: nothing is claimed, nothing is written, staging is kept', async () => {
    const cid = await newCollection();
    const s = await syntheticImage();
    const up = await browserUpload(s.file, cid);
    const cfg = await macConfig({ checkVolume: async (d: string) => (d.endsWith('backup') ? { ok: false, reason: 'not mounted' } : { ok: true }) });
    expect(await client.runOnce(cfg)).toEqual({ outcome: 'refused', reasons: ['backup: not mounted'] });
    expect(await fs.readdir(cfg.vaultDir)).toEqual([]);
    expect((await pg.query(`SELECT state FROM creative_custody_jobs WHERE original_id = $1`, [up.id])).rows[0].state).toBe('pending');
    expect((await fs.readdir(path.join(root, 'prod-staging', up.id))).length).toBeGreaterThan(1);
  });

  it('the accepted limits gate every claim, and a reading that fails is a refusal', async () => {
    const cid = await newCollection();
    const s = await syntheticImage();
    await browserUpload(s.file, cid);
    const low = await macConfig({ sample: async () => ({ pressureLevel: 1, swapOuts: 0, freeBytes: { internal: 30 * 2 ** 30 }, availableMemoryBytes: 18 * 2 ** 30, blocking: [] }) });
    expect(await client.runOnce(low)).toMatchObject({ outcome: 'refused' });
    const broken = await macConfig({ sample: async () => { throw new Error('vm_stat unavailable'); } });
    expect(await client.runOnce(broken)).toEqual({ outcome: 'refused', reasons: ['reading failed: vm_stat unavailable'] });
    const busy = await macConfig({
      thresholds: { maxPressureLevel: 1, maxSwapOuts: 0, minFreeBytes: { internal: 35 * 2 ** 30 }, standAside: ['next build'] },
      sample: async () => ({ pressureLevel: 1, swapOuts: 0, freeBytes: { internal: 60 * 2 ** 30 }, blocking: ['next build'] }),
    });
    expect(await client.runOnce(busy)).toMatchObject({ outcome: 'refused', reasons: ['standing aside for next build'] });
    expect((await pg.query(`SELECT count(*)::int AS n FROM creative_events WHERE action = 'job_claimed'`)).rows[0].n).toBe(0);
  });

  it('failed verification: corrupted staging is reported and kept; a mismatched proof is refused', async () => {
    const cid = await newCollection();
    const s = await syntheticImage();
    const up = await browserUpload(s.file, cid);
    const pf = path.join(root, 'prod-staging', up.id, 'p-000001.sealed');
    const b = await fs.readFile(pf);
    b[50] ^= 1;
    await fs.writeFile(pf, b);
    expect(await client.runOnce(await macConfig())).toEqual({ outcome: 'integrity_failed', id: up.id, where: 'staging' });
    expect((await pg.query(`SELECT status FROM creative_originals WHERE id = $1`, [up.id])).rows[0].status).toBe('failed');
    expect(await fs.readdir(path.join(root, 'mac', 'vault'))).toEqual([]);
    await expect(fs.access(pf)).resolves.toBeUndefined();

    // a proof whose copies disagree can never preserve
    const s2 = await syntheticImage();
    const up2 = await browserUpload(s2.file, cid);
    const c = (await store.claimJob(tokenId))!;
    const bad = { sha256: s2.sha256, vaultSha256: s2.sha256, backupSha256: 'f'.repeat(64), bytes: s2.bytes };
    await expect(store.confirmCustody(up2.id, c.lease, tokenId, bad)).rejects.toMatchObject({ status: 409 });
    expect((await pg.query(`SELECT status FROM creative_originals WHERE id = $1`, [up2.id])).rows[0].status).toBe('staged');
  });

  it('repeating a custody report is harmless; a different fingerprint after custody is refused', async () => {
    const cid = await newCollection();
    const s = await syntheticImage();
    const up = await browserUpload(s.file, cid);
    const c = (await store.claimJob(tokenId))!;
    const proof = { sha256: s.sha256, vaultSha256: s.sha256, backupSha256: s.sha256, bytes: s.bytes };
    expect(await store.confirmCustody(up.id, c.lease, tokenId, proof)).toEqual({ status: 'preserved' });
    expect(await store.confirmCustody(up.id, c.lease, tokenId, proof)).toEqual({ status: 'preserved' });
    const other = 'a'.repeat(64);
    await expect(store.confirmCustody(up.id, c.lease, tokenId, { sha256: other, vaultSha256: other, backupSha256: other, bytes: 1 })).rejects.toMatchObject({ status: 409 });
  });

  // ── The record itself ────────────────────────────────────────────────────────

  it('the database refuses to rewrite history: events are append-only, identity and consent write-once, preserved final', async () => {
    const cid = await newCollection();
    const s = await syntheticImage();
    const up = await browserUpload(s.file, cid);
    await client.runOnce(await macConfig());
    await expect(pg.query(`UPDATE creative_events SET action = 'preserved'`)).rejects.toThrow(/append-only/);
    await expect(pg.query(`DELETE FROM creative_events`)).rejects.toThrow(/append-only/);
    await expect(pg.query(`UPDATE creative_originals SET people = 'consented' WHERE id = $1`, [up.id])).rejects.toThrow(/write-once/);
    await expect(pg.query(`UPDATE creative_originals SET uploaded_by = $2 WHERE id = $1`, [up.id, ops])).rejects.toThrow(/write-once/);
    await expect(pg.query(`UPDATE creative_originals SET status = 'staged' WHERE id = $1`, [up.id])).rejects.toThrow(/final/);
    await expect(pg.query(`DELETE FROM creative_originals WHERE id = $1`, [up.id])).rejects.toThrow(/never deleted/);
    await expect(pg.query(`INSERT INTO creative_events (action, actor, detail) VALUES ('preserved','system','{"filename":"x.jpg"}')`)).rejects.toThrow();
  });

  it('a file waiting 48 hours for the vault produces one quiet notice', async () => {
    const cid = await newCollection();
    const s = await syntheticImage();
    await browserUpload(s.file, cid);
    expect(await store.sendWaitingNotices(new Date(Date.now() + 47 * 3600_000))).toBe(0);
    expect(await store.sendWaitingNotices(new Date(Date.now() + 49 * 3600_000))).toBe(1);
    await store.sendWaitingNotices(new Date(Date.now() + 50 * 3600_000));
    expect((await pg.query(`SELECT count(*)::int AS n FROM creative_events WHERE action = 'waiting_notice'`)).rows[0].n).toBe(1);
  });

  it('vault and backup on one drive, or drives unknown: nothing is claimed', async () => {
    const cid = await newCollection();
    const s = await syntheticImage();
    const up = await browserUpload(s.file, cid);
    expect(await client.runOnce(await macConfig({ driveOf: async () => 'disk6' }))).toEqual({ outcome: 'refused', reasons: ['the vault and the backup are on the same drive'] });
    expect(await client.runOnce(await macConfig({ driveOf: async () => null }))).toEqual({ outcome: 'refused', reasons: ['could not tell which drives hold the vault and the backup'] });
    expect(await client.runOnce(await macConfig({ driveOf: async () => { throw new Error('diskutil failed'); } }))).toMatchObject({ outcome: 'refused' });
    expect((await pg.query(`SELECT state FROM creative_custody_jobs WHERE original_id = $1`, [up.id])).rows[0].state).toBe('pending');
    expect(await fs.readdir(path.join(root, 'mac', 'vault'))).toEqual([]);
  });

  // ── Time Machine custody (D3) ────────────────────────────────────────────────

  /** A Time Machine stand-in: a folder laid out as a completed backup of the vault volume. */
  async function tmMode(state: { backedUp: boolean; readable?: boolean; damage?: boolean }) {
    const { timeMachineVerifier } = require('../../timeMachine');
    const cfg = await macConfig();
    const snap = path.join(root, 'mac', 'tm', 'latest.backup');
    const verifier = timeMachineVerifier({
      volumeMount: cfg.vaultDir,
      run: async (_c: string, args: string[]) => {
        if (state.readable === false) return { code: 80, stdout: '', stderr: 'requires Full Disk Access' };
        if (args[0] !== 'latestbackup') return { code: 1, stdout: '', stderr: '' };
        await fs.mkdir(snap, { recursive: true }); // a completed, mounted backup
        if (state.backedUp) {
          const dest = path.join(snap, path.basename(cfg.vaultDir));
          await fs.mkdir(dest, { recursive: true });
          for (const n of (await fs.readdir(cfg.vaultDir)).filter((x) => !x.startsWith('.'))) {
            const b = await fs.readFile(path.join(cfg.vaultDir, n));
            if (state.damage) b[0] ^= 1;
            await fs.writeFile(path.join(dest, n), b);
          }
        }
        return { code: 0, stdout: snap + '\n', stderr: '' };
      },
    });
    return { ...cfg, backupVerifier: verifier } as import('../../workerClient').WorkerClientConfig;
  }

  it('Time Machine: staging is kept until a completed backup holds a matching copy', async () => {
    const cid = await newCollection();
    const s = await syntheticImage();
    const up = await browserUpload(s.file, cid);
    const state = { backedUp: false };
    const cfg = await tmMode(state);

    const first = await client.runOnce(cfg);
    expect(first).toMatchObject({ outcome: 'released', id: up.id, reason: 'waiting', detail: ['backup: not yet in a completed backup'] });
    expect((await fs.readdir(cfg.vaultDir)).filter((n) => !n.startsWith('.'))).toHaveLength(1);
    expect((await fs.readdir(path.join(root, 'prod-staging', up.id))).length).toBeGreaterThan(1);
    expect((await pg.query(`SELECT status FROM creative_originals WHERE id = $1`, [up.id])).rows[0].status).toBe('staged');
    expect(await fs.readdir(cfg.backupDir)).toEqual([]); // the worker writes no backup copy of its own

    state.backedUp = true;
    expect(await client.runOnce(cfg)).toMatchObject({ outcome: 'preserved', id: up.id });
    await expect(fs.access(path.join(root, 'prod-staging', up.id))).rejects.toThrow();
    expect((await fs.readdir(cfg.vaultDir)).filter((n) => !n.startsWith('.'))).toHaveLength(1);
  });

  it('Time Machine unreadable or late: nothing is released, however many passes run', async () => {
    const cid = await newCollection();
    const s = await syntheticImage();
    const up = await browserUpload(s.file, cid);
    const cfg = await tmMode({ backedUp: true, readable: false });
    for (let i = 0; i < 3; i++) {
      expect(await client.runOnce(cfg)).toMatchObject({ outcome: 'released', reason: 'waiting', detail: ['backup: backups cannot be read without Full Disk Access'] });
    }
    expect((await pg.query(`SELECT status FROM creative_originals WHERE id = $1`, [up.id])).rows[0].status).toBe('staged');
    expect((await fs.readdir(path.join(root, 'prod-staging', up.id))).length).toBeGreaterThan(1);
  });

  it('Time Machine copy damaged: reported as a backup failure, staging kept', async () => {
    const cid = await newCollection();
    const s = await syntheticImage();
    const up = await browserUpload(s.file, cid);
    const cfg = await tmMode({ backedUp: false });
    await client.runOnce(cfg); // vault copy written, waiting
    const bad = await tmMode({ backedUp: true, damage: true });
    expect(await client.runOnce(bad)).toEqual({ outcome: 'integrity_failed', id: up.id, where: 'backup' });
    expect((await fs.readdir(path.join(root, 'prod-staging', up.id))).length).toBeGreaterThan(1);
    expect((await pg.query(`SELECT status FROM creative_originals WHERE id = $1`, [up.id])).rows[0].status).not.toBe('preserved');
  });
});

describe('Creative Collections 2C separation (static)', () => {
  it('server code reads nothing from member media, the Team Library, memory or Sanctuary', async () => {
    const files = [
      ...(await fs.readdir(path.join(__dirname, '..'))).filter((f) => f.endsWith('.ts')).map((f) => path.join(__dirname, '..', f)),
      path.join(__dirname, '../../workerClient.ts'),
      path.join(__dirname, '../../uploadClient.ts'),
    ];
    const routeDirs = ['app/api/admin/creative-field', 'app/api/creative-worker'];
    const walk = async (d: string): Promise<string[]> =>
      (await fs.readdir(d, { withFileTypes: true })).flatMap((e) => (e.isDirectory() ? [] : [path.join(d, e.name)])).concat(
        ...(await Promise.all((await fs.readdir(d, { withFileTypes: true })).filter((e) => e.isDirectory() && e.name !== '__tests__').map((e) => walk(path.join(d, e.name))))),
      );
    for (const d of routeDirs) files.push(...(await walk(path.join(process.cwd(), d))).filter((f) => f.endsWith('route.ts')));
    expect(files.length).toBeGreaterThan(12);
    for (const f of files) {
      const src = await fs.readFile(f, 'utf8');
      for (const imp of src.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
        expect([f, imp[1]]).not.toEqual([f, expect.stringMatching(/lib\/(media|teamLibrary|memory|sanctuary)|mediaStudio|Sanctuary/i)]);
      }
    }
  });
});
