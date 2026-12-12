/**
 * READING-DESK-01 — the astrologer's reading is owner-only, encrypted, versioned.
 * Style of app/api/astrology/pro/charts/__tests__/savedChartsOwnership.test.ts.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { query } from '@/lib/db/postgres';
import { proMemberAllowed, proPreviewEnabled } from '@/lib/astrology/proAccess';
import { generateKey, clearKeyCache } from '@/lib/security/phiEncryption';
import { encryptReadingContent } from '@/lib/security/phiAccessors/astroProReadings';
import { GET, PUT, DELETE } from '../route';

jest.mock('@/lib/auth/getMemberFromRequest', () => ({
  getMemberIdFromRequest: jest.fn(),
  getMemberIdFromSessionToken: jest.fn(),
}));
jest.mock('@/lib/db/postgres', () => ({ query: jest.fn() }));
jest.mock('@/lib/astrology/proAccess', () => ({
  proPreviewEnabled: jest.fn(() => true),
  proMemberAllowed: jest.fn(),
}));

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const CHART = '33333333-3333-4333-8333-333333333333';
const ROW = '44444444-4444-4444-8444-444444444444';
const identity = jest.mocked(getMemberIdFromRequest);
const sql = jest.mocked(query);
const allowed = jest.mocked(proMemberAllowed);
const enabled = jest.mocked(proPreviewEnabled);

const goodDoc = { v: 1, blocks: [{ id: 'a', kind: 'text', text: 'Private words.' }] };
const ORIGINAL_KEY = process.env.PHI_ENCRYPTION_KEY;

beforeAll(() => { process.env.PHI_ENCRYPTION_KEY = generateKey(); clearKeyCache(); });
afterAll(() => {
  if (ORIGINAL_KEY === undefined) delete process.env.PHI_ENCRYPTION_KEY; else process.env.PHI_ENCRYPTION_KEY = ORIGINAL_KEY;
  clearKeyCache();
});

function req(url: string, init?: { method?: string; body?: unknown; raw?: string }) {
  return new NextRequest('https://soullab.life' + url, {
    method: init?.method ?? 'GET',
    headers: { host: 'soullab.life', origin: 'https://soullab.life', 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
    body: init?.raw ?? (init?.body === undefined ? undefined : JSON.stringify(init.body)),
  });
}
const put = (body: unknown) => PUT(req('/api/astrology/pro/readings', { method: 'PUT', body }));

/** A fake database: the chart check, the reading row and writes. */
function database(opts: { chartOwner?: string; row?: { version: number; doc?: unknown; owner?: string } }) {
  const calls: Array<{ text: string; args: unknown[] }> = [];
  sql.mockImplementation((async (text: string, args: unknown[] = []) => {
    calls.push({ text, args });
    if (/FROM astrology_pro_saved_charts WHERE id = \$1 AND owner_member_id = \$2/.test(text)) {
      return { rows: opts.chartOwner && args[1] === opts.chartOwner ? [{ id: args[0] }] : [] };
    }
    if (/^SELECT .* FROM astro_pro_readings/.test(text)) {
      if (!opts.row) return { rows: [] };
      const owner = opts.row.owner ?? A; // who the ciphertext was bound to
      const enc = encryptReadingContent(JSON.stringify(opts.row.doc ?? goodDoc), { rowId: ROW, ownerMemberId: owner });
      return { rows: [{ id: ROW, owner_member_id: A, saved_chart_id: CHART, content_enc: enc.contentEnc,
        content_enc_meta: enc.contentEncMeta, version: opts.row.version, created_at: 'x', updated_at: '2026-12-06T00:00:00.000Z' }] };
    }
    if (/^UPDATE astro_pro_readings/.test(text)) return { rows: [{ version: (opts.row?.version ?? 0) + 1, updated_at: '2026-12-06T01:00:00.000Z' }] };
    if (/^INSERT INTO astro_pro_readings/.test(text)) return { rows: [{ version: 1, updated_at: '2026-12-06T01:00:00.000Z' }] };
    if (/^DELETE FROM astro_pro_readings/.test(text)) return { rows: [{ id: ROW }] };
    return { rows: [] };
  }) as never);
  return calls;
}

beforeEach(() => {
  jest.resetAllMocks();
  enabled.mockReturnValue(true);
  allowed.mockResolvedValue(true);
  identity.mockResolvedValue(A);
});

describe('readings — access', () => {
  it('refuses signed-out and non-Pro requests before any database access', async () => {
    identity.mockResolvedValue(null);
    expect((await GET(req('/api/astrology/pro/readings?chart=mine'))).status).toBe(401);
    identity.mockResolvedValue(B);
    allowed.mockResolvedValue(false);
    expect((await GET(req('/api/astrology/pro/readings?chart=mine'))).status).toBe(403);
    expect((await put({ chart: 'mine', doc: goodDoc, expectedVersion: null })).status).toBe(403);
    expect(sql).not.toHaveBeenCalled();
  });

  it('refuses a cross-site write', async () => {
    const res = await PUT(new NextRequest('https://soullab.life/api/astrology/pro/readings', {
      method: 'PUT', headers: { 'sec-fetch-site': 'cross-site', 'content-type': 'application/json' },
      body: JSON.stringify({ chart: 'mine', doc: goodDoc, expectedVersion: null }),
    }));
    expect(res.status).toBe(403);
    expect(sql).not.toHaveBeenCalled();
  });
});

describe('readings — ownership', () => {
  it('treats another member’s chart exactly as a missing chart, for read, write and delete', async () => {
    const calls = database({ chartOwner: B });
    expect((await GET(req('/api/astrology/pro/readings?chart=' + CHART))).status).toBe(404);
    expect((await put({ chart: CHART, doc: goodDoc, expectedVersion: null })).status).toBe(404);
    expect((await DELETE(req('/api/astrology/pro/readings?chart=' + CHART, { method: 'DELETE' }))).status).toBe(404);
    expect(calls.every((c) => !/astro_pro_readings/.test(c.text))).toBe(true);
    for (const c of calls) expect(c.args).toEqual([CHART, A]);
  });

  it('a malformed chart id is not found, and no query other than chart is read', async () => {
    database({});
    expect((await GET(req('/api/astrology/pro/readings?chart=not-a-uuid'))).status).toBe(404);
    expect((await GET(req('/api/astrology/pro/readings?chart=mine&owner=' + B))).status).toBe(400);
    expect((await GET(req('/api/astrology/pro/readings'))).status).toBe(400);
  });

  it('never takes an owner from the body: it is refused, and a valid save uses only the session member', async () => {
    const calls = database({ chartOwner: A });
    for (const field of ['ownerMemberId', 'owner_member_id', 'memberId']) {
      const res = await put({ chart: CHART, doc: goodDoc, expectedVersion: null, [field]: B });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('unexpected_field');
    }
    expect(sql).not.toHaveBeenCalled();
    expect((await put({ chart: CHART, doc: goodDoc, expectedVersion: null })).status).toBe(200);
    const insert = calls.find((c) => /^INSERT INTO astro_pro_readings/.test(c.text))!;
    expect(insert.args[1]).toBe(A);
    expect(JSON.stringify(calls.map((c) => c.args))).not.toContain(B);
    // The stored column is ciphertext: the text never reaches the database.
    expect(JSON.stringify(insert.args)).not.toContain('Private words');
  });

  it('keeps the astrologer’s own chart reading under the session member with a null chart', async () => {
    const calls = database({});
    expect((await put({ chart: 'mine', doc: goodDoc, expectedVersion: null })).status).toBe(200);
    const insert = calls.find((c) => /^INSERT INTO astro_pro_readings/.test(c.text))!;
    expect(insert.args[1]).toBe(A);
    expect(insert.args[2]).toBeNull();
  });
});

describe('readings — read, version, validation', () => {
  it('reads back a decrypted reading with its version, and null when there is none', async () => {
    database({ chartOwner: A, row: { version: 3 } });
    const res = await GET(req('/api/astrology/pro/readings?chart=' + CHART));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ reading: { doc: goodDoc, version: 3, updatedAt: '2026-12-06T00:00:00.000Z' } });
    database({ chartOwner: A });
    expect(await (await GET(req('/api/astrology/pro/readings?chart=' + CHART))).json()).toEqual({ reading: null });
  });

  it('reports a reading that cannot be decrypted as unavailable, never as empty', async () => {
    database({ chartOwner: A, row: { version: 1, owner: B } });
    const res = await GET(req('/api/astrology/pro/readings?chart=' + CHART));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'reading_unreadable' });
  });

  it('answers a stale save with 409 and the current version, and writes nothing', async () => {
    const calls = database({ chartOwner: A, row: { version: 3 } });
    const res = await put({ chart: CHART, doc: goodDoc, expectedVersion: 2 });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'version_conflict', version: 3 });
    expect((await put({ chart: CHART, doc: goodDoc, expectedVersion: null })).status).toBe(409);
    expect(calls.some((c) => /^(UPDATE|INSERT)/.test(c.text))).toBe(false);
  });

  it('replaces a reading at the version read, guarded in the statement itself', async () => {
    const calls = database({ chartOwner: A, row: { version: 3 } });
    const res = await put({ chart: CHART, doc: goodDoc, expectedVersion: 3 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ version: 4, updatedAt: '2026-12-06T01:00:00.000Z' });
    const update = calls.find((c) => /^UPDATE/.test(c.text))!;
    expect(update.text).toMatch(/WHERE id = \$3 AND owner_member_id = \$4 AND version = \$5/);
    expect(update.args.slice(2)).toEqual([ROW, A, 3]);
  });

  it('refuses an invalid document with 400 and an oversize one with 413', async () => {
    const calls = database({ chartOwner: A });
    expect((await put({ chart: CHART, doc: { v: 1, blocks: [{ id: 'a', kind: 'maia', text: 'x', at: '2026-12-06T00:00:00Z', edited: 1 }] }, expectedVersion: null })).status).toBe(400);
    expect((await put({ chart: CHART, doc: { v: 1, blocks: [{ id: 'a', kind: 'text', text: 'x'.repeat(4001) }] }, expectedVersion: null })).status).toBe(413);
    expect((await put({ chart: CHART, doc: goodDoc, expectedVersion: 0 })).status).toBe(400);
    expect((await put({ chart: CHART, doc: goodDoc })).status).toBe(400);
    expect((await PUT(req('/api/astrology/pro/readings', { method: 'PUT', raw: 'x'.repeat(401_000) }))).status).toBe(413);
    expect(calls).toHaveLength(0);
  });

  it('logs no content', async () => {
    const spies = (['log', 'warn', 'error', 'info'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => {}));
    database({ chartOwner: A, row: { version: 1 } });
    await GET(req('/api/astrology/pro/readings?chart=' + CHART));
    await put({ chart: CHART, doc: goodDoc, expectedVersion: 1 });
    for (const s of spies) expect(JSON.stringify(s.mock.calls)).not.toContain('Private words');
    spies.forEach((s) => s.mockRestore());
  });
});

describe('readings — storage shape', () => {
  const migration = readFileSync(path.join(__dirname, '../../../../../../database/migrations/20261206000001_astro_pro_readings.sql'), 'utf8');
  const body = migration.replace(/--[^\n]*/g, '');
  it('is encrypted from birth, with no plaintext, visibility or registry link', () => {
    expect(body).toMatch(/content_enc text NOT NULL/);
    expect(body).toMatch(/content_enc_meta jsonb NOT NULL/);
    const table = body.slice(body.indexOf('CREATE TABLE'), body.indexOf(');'));
    expect(table).not.toMatch(/\n\s*(content|body|title|notes?|summary|visibility|shared_with|client_id)\s/i);
    expect(table).not.toMatch(/practitioner_clients|studio_people/);
    expect(body).toMatch(/owner_member_id uuid NOT NULL REFERENCES members\(id\) ON DELETE CASCADE/);
    expect(body).toMatch(/saved_chart_id uuid NULL REFERENCES astrology_pro_saved_charts\(id\) ON DELETE CASCADE/);
  });
  it('allows exactly one reading per owner and chart, and one for the own chart', () => {
    expect(body).toMatch(/UNIQUE INDEX IF NOT EXISTS uq_astro_pro_readings_owner_chart\s+ON astro_pro_readings \(owner_member_id, saved_chart_id\)\s+WHERE saved_chart_id IS NOT NULL/);
    expect(body).toMatch(/UNIQUE INDEX IF NOT EXISTS uq_astro_pro_readings_owner_own\s+ON astro_pro_readings \(owner_member_id\)\s+WHERE saved_chart_id IS NULL/);
    expect(body).toMatch(/SET LOCAL lock_timeout/);
  });
});

describe('readings — delete re-checks the session like read and write', () => {
  it('refuses to delete when access changed during the work', async () => {
    database({ chartOwner: A, row: { version: 1 } });
    // First identity read admits the member; the re-check after sees someone else.
    identity.mockResolvedValueOnce(A).mockResolvedValueOnce(B);
    const res = await DELETE(req('/api/astrology/pro/readings?chart=mine', { method: 'DELETE' }));
    expect(res.status).toBe(401);
    expect(sql.mock.calls.some(([t]) => /^DELETE/.test(String(t)))).toBe(false);
  });
});

describe('readings — READING-DESK-01a: the body limit holds while the body streams', () => {
  const MB = 1024 * 1024;
  /** A body with no Content-Length (chunked), counting how much the route pulled. */
  function streamed(totalBytes: number, chunk = 64 * 1024, headers: Record<string, string> = {},
    opts: { stall?: boolean; signal?: AbortSignal } = {}) {
    let sent = 0;
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      cancel() { cancelled = true; },
      pull(controller) {
        if (opts.stall) return new Promise<void>(() => {}); // a client that sends nothing more
        if (sent >= totalBytes) { controller.close(); return; }
        const size = Math.min(chunk, totalBytes - sent);
        sent += size;
        controller.enqueue(new Uint8Array(size).fill(0x78));
      },
    });
    const request = new NextRequest('https://soullab.life/api/astrology/pro/readings', {
      method: 'PUT',
      headers: { host: 'soullab.life', origin: 'https://soullab.life', 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', ...headers },
      body,
      duplex: 'half',
      signal: opts.signal,
    } as never);
    return { request, pulled: () => sent, cancelled: () => cancelled };
  }

  it('stops a chunked body at the limit instead of buffering it whole', async () => {
    const calls = database({ chartOwner: A });
    const { request, pulled } = streamed(20 * MB);
    expect((await PUT(request)).status).toBe(413);
    expect(pulled()).toBeLessThan(1 * MB);
    expect(calls).toHaveLength(0);
  });

  it('never trusts a malformed Content-Length: the real bytes decide', async () => {
    const calls = database({ chartOwner: A });
    for (const value of ['abc', '-1', '1e9']) {
      const { request, pulled } = streamed(20 * MB, 64 * 1024, { 'content-length': value });
      expect((await PUT(request)).status).toBe(413);
      expect(pulled()).toBeLessThan(1 * MB);
    }
    expect(calls).toHaveLength(0);
  });

  it('counts bytes, not characters', async () => {
    const calls = database({ chartOwner: A });
    // 150,000 characters, 450,000 bytes in UTF-8: over the byte limit, under it in characters.
    const raw = '€'.repeat(150_000);
    expect(raw.length).toBeLessThan(400_000);
    expect((await PUT(req('/api/astrology/pro/readings', { method: 'PUT', raw }))).status).toBe(413);
    expect(calls).toHaveLength(0);
  });

  it('refuses a body that is not valid UTF-8', async () => {
    const calls = database({ chartOwner: A });
    const request = new NextRequest('https://soullab.life/api/astrology/pro/readings', {
      method: 'PUT',
      headers: { host: 'soullab.life', origin: 'https://soullab.life', 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
      body: new Uint8Array([0x7b, 0xff, 0xfe, 0x7d]),
    });
    expect((await PUT(request)).status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it('still saves a normal reading', async () => {
    database({ chartOwner: A });
    expect((await put({ chart: CHART, doc: goodDoc, expectedVersion: null })).status).toBe(200);
  });
});

describe('readings — READING-DESK-01a: a chart deleted during the save is gone, not a failure', () => {
  it('answers 404 when the foreign key refuses the first save because the chart was just deleted', async () => {
    let chartPresent = true;
    sql.mockImplementation((async (text: string, args: unknown[] = []) => {
      if (/FROM astrology_pro_saved_charts WHERE id = \$1 AND owner_member_id = \$2/.test(text)) {
        return { rows: chartPresent && args[1] === A ? [{ id: args[0] }] : [] };
      }
      if (/^SELECT .* FROM astro_pro_readings/.test(text)) return { rows: [] };
      if (/^\s*INSERT INTO astro_pro_readings/.test(text)) {
        chartPresent = false; // deleted between the check and the insert
        throw Object.assign(new Error('insert or update violates foreign key constraint'), { code: '23503' });
      }
      return { rows: [] };
    }) as never);
    const res = await put({ chart: CHART, doc: goodDoc, expectedVersion: null });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: 'saved_chart_not_found' });
  });

  it('answers 404, not a version conflict, when the chart and its reading vanished during a replace', async () => {
    let chartPresent = true;
    const enc = encryptReadingContent(JSON.stringify(goodDoc), { rowId: ROW, ownerMemberId: A });
    sql.mockImplementation((async (text: string, args: unknown[] = []) => {
      if (/FROM astrology_pro_saved_charts WHERE id = \$1 AND owner_member_id = \$2/.test(text)) {
        return { rows: chartPresent && args[1] === A ? [{ id: args[0] }] : [] };
      }
      if (/^SELECT .* FROM astro_pro_readings/.test(text)) {
        return chartPresent ? { rows: [{ id: ROW, owner_member_id: A, saved_chart_id: CHART, content_enc: enc.contentEnc,
          content_enc_meta: enc.contentEncMeta, version: 2, created_at: 'x', updated_at: 'x' }] } : { rows: [] };
      }
      if (/^UPDATE astro_pro_readings/.test(text)) { chartPresent = false; return { rows: [] }; } // cascade took the row
      return { rows: [] };
    }) as never);
    const res = await put({ chart: CHART, doc: goodDoc, expectedVersion: 2 });
    expect(res.status).toBe(404);
  });

  it('still reports any other database failure as a failed save', async () => {
    sql.mockImplementation((async (text: string, args: unknown[] = []) => {
      if (/^\s*INSERT/.test(text)) throw Object.assign(new Error('connection reset'), { code: '08006' });
      if (/FROM astrology_pro_saved_charts/.test(text)) return { rows: [{ id: args[0] }] };
      if (/^SELECT .* FROM astro_pro_readings/.test(text)) return { rows: [] };
      return { rows: [] };
    }) as never);
    expect((await put({ chart: CHART, doc: goodDoc, expectedVersion: null })).status).toBe(503);
  });
});

describe('readings — READING-DESK-01a: a slow, abandoned or crowded body cannot hold the route', () => {
  beforeEach(() => { jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] }); });
  afterEach(async () => { await jest.runOnlyPendingTimersAsync(); jest.useRealTimers(); });

  function stalled(signal?: AbortSignal) {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({ cancel() { cancelled = true; }, pull() { return new Promise<void>(() => {}); } });
    const request = new NextRequest('https://soullab.life/api/astrology/pro/readings', {
      method: 'PUT',
      headers: { host: 'soullab.life', origin: 'https://soullab.life', 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
      body, duplex: 'half', signal,
    } as never);
    return { request, cancelled: () => cancelled };
  }

  it('answers a body that stops arriving at the read deadline, and cancels it', async () => {
    const calls = database({ chartOwner: A });
    const { request, cancelled } = stalled();
    const pending = PUT(request);
    await jest.advanceTimersByTimeAsync(5_001);
    const res = await pending;
    expect(res.status).toBe(408);
    expect(await res.json()).toEqual({ error: 'reading_body_timeout' });
    expect(cancelled()).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('stops reading when the astrologer’s browser goes away', async () => {
    const calls = database({ chartOwner: A });
    const controller = new AbortController();
    const { request, cancelled } = stalled(controller.signal);
    const pending = PUT(request);
    await jest.advanceTimersByTimeAsync(10);
    controller.abort();
    const res = await pending;
    expect(res.status).toBe(400);
    expect(cancelled()).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('reads only a few bodies at once, refuses the next with Retry-After, and frees the slots afterwards', async () => {
    database({ chartOwner: A });
    const held = Array.from({ length: 4 }, () => PUT(stalled().request));
    await jest.advanceTimersByTimeAsync(10);
    const busy = await PUT(stalled().request);
    expect(busy.status).toBe(429);
    expect(busy.headers.get('retry-after')).toBe('1');
    await jest.advanceTimersByTimeAsync(5_001);
    expect((await Promise.all(held)).map((r) => r.status)).toEqual([408, 408, 408, 408]);
    // The stalled reads were cancelled and released: an ordinary save goes through.
    jest.useRealTimers();
    expect((await put({ chart: CHART, doc: goodDoc, expectedVersion: null })).status).toBe(200);
  });
});
