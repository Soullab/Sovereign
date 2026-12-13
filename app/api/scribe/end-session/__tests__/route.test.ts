/**
 * Scribe end-session — actor resolution and purge eligibility.
 *
 * The defect: `{ sessionId, userId, sanctuary }` came from the request body with
 * no session resolution. The target session's member_id was SELECTed and never
 * compared to anyone, and the caller-supplied `sanctuary` flag could select an
 * irreversible `DELETE FROM conversation_turns` against a caller-named session.
 *
 * Handler called directly — upstream routing contributes nothing to the proof.
 */
jest.mock('@/lib/db/postgres', () => ({ query: jest.fn(), transaction: jest.fn() }));
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/recovery/r20DeletionLedger', () => ({ sealR20DeletionLedger: jest.fn(async () => ({ sealed: true })) }));

import { POST, GET } from '../route';
import { query, transaction } from '@/lib/db/postgres';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { sealR20DeletionLedger } from '@/lib/recovery/r20DeletionLedger';

const mockQuery = query as jest.MockedFunction<typeof query>;
const mockTx = transaction as jest.MockedFunction<typeof transaction>;
const mockActor = getMemberIdFromRequest as jest.MockedFunction<typeof getMemberIdFromRequest>;

const ME = 'member-me';
const OTHER = 'member-other';
const SID = 'session-1';

const post = (body: unknown) => ({ json: async () => body }) as never;
const get = (qs: string) => ({ url: `https://x/api/scribe/end-session?${qs}` }) as never;

function sessionRow(over: Record<string, unknown> = {}) {
  return { id: SID, mode: 'continuity', status: 'active', summary: null,
           member_id: ME, completed_at: null, ...over };
}
/** First query() resolves the session; later ones are counts/updates. */
function withSession(row: unknown | null) {
  mockQuery.mockReset();
  mockQuery.mockImplementation(async (sql: string) => {
    if (/FROM maia_sessions WHERE id/.test(sql)) return { rows: row ? [row] : [] } as never;
    if (/COUNT\(\*\)/.test(sql)) return { rows: [{ turn_count: '0' }] } as never;
    return { rows: [] } as never;
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockTx.mockImplementation(async (cb: never) =>
    (cb as unknown as (c: unknown) => Promise<unknown>)({ query: async () => ({ rows: [], rowCount: 0 }) }));
});

describe('no verified session', () => {
  it('refuses POST', async () => {
    mockActor.mockResolvedValue(null);
    expect((await POST(post({ sessionId: SID }))).status).toBe(401);
    expect(mockTx).not.toHaveBeenCalled();
  });

  it('refuses GET (it returns summary content)', async () => {
    mockActor.mockResolvedValue(null);
    expect((await GET(get(`sessionId=${SID}`))).status).toBe(401);
  });
});

describe("another member's session", () => {
  beforeEach(() => mockActor.mockResolvedValue(ME));

  it('POST returns 404, not 403 — no existence oracle', async () => {
    withSession(sessionRow({ member_id: OTHER }));
    const res = await POST(post({ sessionId: SID }));
    expect(res.status).toBe(404);
    expect(mockTx).not.toHaveBeenCalled();
  });

  it('GET discloses nothing about it', async () => {
    withSession(sessionRow({ member_id: OTHER, summary: { secret: 'x' } }));
    const res = await GET(get(`sessionId=${SID}`));
    expect(res.status).toBe(404);
    expect(JSON.stringify(await res.json())).not.toContain('secret');
  });

  it('a missing session is indistinguishable from a foreign one', async () => {
    withSession(null);
    expect((await POST(post({ sessionId: SID }))).status).toBe(404);
  });
});

describe('caller-supplied fields cannot establish anything', () => {
  beforeEach(() => mockActor.mockResolvedValue(ME));

  it('a forged userId does not become the actor', async () => {
    withSession(sessionRow({ member_id: OTHER }));
    expect((await POST(post({ sessionId: SID, userId: OTHER }))).status).toBe(404);
  });

  it('a forged sanctuary flag cannot trigger the purge', async () => {
    // Persisted mode is continuity; the body says sanctuary.
    withSession(sessionRow({ mode: 'continuity' }));
    const res = await POST(post({ sessionId: SID, sanctuary: true }));
    expect((await res.json()).mode).toBe('continuity');
    expect(mockTx).not.toHaveBeenCalled(); // no destructive branch entered
  });

  it('sanctuary cannot be conjured for a session with no persisted mode', async () => {
    withSession(sessionRow({ mode: null }));
    const res = await POST(post({ sessionId: SID, sanctuary: true }));
    expect((await res.json()).mode).toBe('continuity');
    expect(mockTx).not.toHaveBeenCalled();
  });
});

describe('purge eligibility', () => {
  beforeEach(() => mockActor.mockResolvedValue(ME));

  it('an owned sanctuary session purges, transactionally', async () => {
    withSession(sessionRow({ mode: 'sanctuary' }));
    const res = await POST(post({ sessionId: SID }));
    expect(res.status).toBe(200);
    expect((await res.json()).mode).toBe('sanctuary');
    expect(mockTx).toHaveBeenCalledTimes(1);
  });

  it('the purge records its restore record AND seals the ledger in the SAME transaction (R20, #1793)', async () => {
    withSession(sessionRow({ mode: 'sanctuary' }));
    const sqls: string[] = [];
    const txClient = {
      query: async (sql: string, params: any[] = []) => {
        sqls.push(sql);
        if (/to_regclass/.test(sql)) return { rows: [{ present: true }] };
        if (/SELECT member_id FROM maia_sessions/.test(sql)) return { rows: [{ member_id: ME }] };
        if (/DELETE FROM conversation_turns/.test(sql)) {
          expect(params).toEqual([SID, ME]);
          return { rows: [{ id: 't-1', exchange_id: 'ex-1' }], rowCount: 1 };
        }
        if (/INSERT INTO deletion_manifests/.test(sql)) return { rows: [{ id: 'm-1' }], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      },
    };
    mockTx.mockImplementation(async (cb: never) =>
      (cb as unknown as (c: unknown) => Promise<unknown>)(txClient));
    (sealR20DeletionLedger as jest.Mock).mockImplementation(async (...args: unknown[]) => {
      sqls.push(args.length ? '<<SEAL in tx>>' : '<<CONFIRM after commit>>');
    });
    const res = await POST(post({ sessionId: SID }));
    // D1: the seal is the LAST statement in the transaction; nothing runs between it and commit.
    const sealAt = sqls.indexOf('<<SEAL in tx>>');
    expect(sealAt).toBeGreaterThan(sqls.findIndex((x) => /UPDATE maia_sessions\s+SET status = 'completed'/.test(x)));
    expect(sqls[sealAt + 1]).toBe('<<CONFIRM after commit>>');
    expect(sqls.length).toBe(sealAt + 2);
    expect(res.status).toBe(200);
    expect(mockTx).toHaveBeenCalledTimes(1);
    expect(sqls.some((s) => /INSERT INTO deletion_manifests/.test(s))).toBe(true);
    expect(sqls.some((s) => /INSERT INTO provenance_tombstones/.test(s))).toBe(true);
    // Per-row tombstones only: never a session-wide scope (another member may share the id).
    expect(sqls.some((s) => /deletion_manifest_scopes/.test(s))).toBe(false);
    // Sealed with the purge's own transaction client, before commit.
    expect(sealR20DeletionLedger).toHaveBeenCalledWith(undefined, txClient);
    expect(mockQuery.mock.calls.some(([s]) => /DELETE FROM conversation_turns/.test(String(s)))).toBe(false);
  });

  it('a seal failure fails the request and leaves nothing purged (rollback)', async () => {
    withSession(sessionRow({ mode: 'sanctuary' }));
    (sealR20DeletionLedger as jest.Mock).mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'R20_LEDGER_MISSING' }));
    mockTx.mockImplementation(async (cb: never) =>
      (cb as unknown as (c: unknown) => Promise<unknown>)({
        query: async (sql: string) => {
          if (/to_regclass/.test(sql)) return { rows: [{ present: true }] };
          if (/SELECT member_id FROM maia_sessions/.test(sql)) return { rows: [{ member_id: ME }] };
          if (/DELETE FROM conversation_turns/.test(sql)) return { rows: [{ id: 't-1', exchange_id: 'ex-1' }], rowCount: 1 };
          if (/INSERT INTO deletion_manifests/.test(sql)) return { rows: [{ id: 'm-1' }], rowCount: 1 };
          return { rows: [], rowCount: 0 };
        },
      }));
    const res = await POST(post({ sessionId: SID }));
    expect(res.status).toBeGreaterThanOrEqual(500);
  });

  it('a server error returns a generic message: no error detail, path or stack reaches the client (F3)', async () => {
    withSession(sessionRow({ mode: 'sanctuary' }));
    const err = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockTx.mockRejectedValueOnce(new Error('ENOENT: /srv/fictional/secret/ledger.json'));
    const res = await POST(post({ sessionId: SID }));
    const body = await res.json();
    expect(res.status).toBe(500);
    expect(body).toEqual({ error: 'Failed to end session' });
    expect(JSON.stringify(body)).not.toMatch(/fictional|ENOENT|ledger/);
    err.mockRestore();
  });

  it('an ANONYMOUS sanctuary session is never purged — nobody can authorize it', async () => {
    withSession(sessionRow({ mode: 'sanctuary', member_id: null }));
    const res = await POST(post({ sessionId: SID }));
    expect(res.status).toBe(404);
    expect(mockTx).not.toHaveBeenCalled();
  });

  // Was "an anonymous continuity session still closes (live path preserved)".
  // Nothing in the app calls this route, so no caller depends on closing a
  // session that has no owner, and an owner-less row is no one's to close,
  // read or summarize (#1793 F1, member isolation).
  it('an owner-less session is not closed, read or queued', async () => {
    withSession(sessionRow({ member_id: null }));
    const res = await POST(post({ sessionId: SID }));
    expect(res.status).toBe(404);
    expect(mockTx).not.toHaveBeenCalled();
  });
});

describe('idempotency', () => {
  it('an already-completed session is a no-op, not a second purge', async () => {
    mockActor.mockResolvedValue(ME);
    withSession(sessionRow({ status: 'completed', mode: 'sanctuary' }));
    const res = await POST(post({ sessionId: SID }));
    expect(res.status).toBe(200);
    expect(mockTx).not.toHaveBeenCalled();
  });
});

describe("continuity close of a session holding another member's turns (R20 #1793, review-2 N1)", () => {
  function withForeign(row: unknown, foreign: boolean) {
    mockQuery.mockReset();
    mockQuery.mockImplementation(async (sql: string) => {
      if (/FROM maia_sessions WHERE id/.test(sql)) return { rows: [row] } as never;
      if (/AS foreign_turns/.test(sql)) return { rows: [{ foreign_turns: foreign }] } as never;
      if (/COUNT\(\*\)/.test(sql)) return { rows: [{ turn_count: '4' }] } as never;
      return { rows: [] } as never;
    });
  }
  const queued = () => mockQuery.mock.calls.some(([s]) => /session_summary_queue/.test(String(s)));

  it('the recorded owner is refused (404) and nothing is queued for summary', async () => {
    mockActor.mockResolvedValue(ME);
    withForeign(sessionRow(), true);
    expect((await POST(post({ sessionId: SID }))).status).toBe(404);
    expect(queued()).toBe(false);
  });

  it('an owner-less session holding foreign turns is refused too', async () => {
    mockActor.mockResolvedValue(ME);
    withForeign(sessionRow({ member_id: null }), true);
    expect((await POST(post({ sessionId: SID }))).status).toBe(404);
    expect(queued()).toBe(false);
  });

  it('the check is made for the verified actor', async () => {
    mockActor.mockResolvedValue(ME);
    withForeign(sessionRow(), false);
    expect((await POST(post({ sessionId: SID }))).status).toBe(200);
    const call = mockQuery.mock.calls.find(([s]) => /AS foreign_turns/.test(String(s)))!;
    expect(call[1]).toEqual([SID, ME]);
    expect(queued()).toBe(true);
  });
});
