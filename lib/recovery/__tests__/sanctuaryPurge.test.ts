/**
 * Restore-durable Sanctuary purge (R20, #1793).
 *
 * Pins three properties:
 * 1. OWNER-SCOPED: every delete is limited to the owning member; another
 *    member's session is refused; restore records are per-row tombstones of
 *    exactly the rows deleted, never session-wide scopes.
 * 2. WRITE-AHEAD SEAL: the independent R20 ledger is sealed inside the purge
 *    transaction; a seal failure throws, so the purge rolls back.
 * 3. CONTENT-FREE: the record holds ids and table names only.
 */
jest.mock('@/lib/db/postgres', () => ({ query: jest.fn(), transaction: jest.fn() }));
jest.mock('../r20DeletionLedger', () => ({
  sealR20DeletionLedger: jest.fn(async () => ({ sealed: true })),
  r20LedgerErrorCode: (e: any) => e?.code ?? 'R20_LEDGER_UNKNOWN',
}));

import {
  purgeSanctuarySession,
  purgeAndSealSanctuarySession,
  SanctuaryPurgeRefused,
  confirmSanctuaryPurgeSeal,
  SANCTUARY_SESSION_CONTENT_CLEARED,
  SANCTUARY_TOMBSTONED_TABLES,
  SANCTUARY_PURGE_AUTHORIZED_BY,
} from '../sanctuaryPurge';
import { transaction, query } from '@/lib/db/postgres';
import { sealR20DeletionLedger } from '../r20DeletionLedger';
import { TurnsStore } from '@/lib/memory/stores/TurnsStore';

const SID = '11111111-2222-4333-8444-555555555555';
const WREN = 'aaaaaaaa-0000-4000-8000-00000000000a';
const DMITRI = 'bbbbbbbb-0000-4000-8000-00000000000b';
const MANIFEST = '00000000-0000-4000-8000-000000000001';

type Call = { sql: string; params: any[] };
type Rows = Partial<Record<'turns' | 'maia' | 'agent' | 'summaries' | 'episodic' | 'developmental', any[]>>;

/** owner: a member id (owned row), null (no session row), 'UNOWNED' (row with no member). */
function fakeTx(rows: Rows = {}, opts: { owner?: string | null; failOn?: RegExp; absent?: string[]; other?: boolean; own?: boolean } = {}) {
  const calls: Call[] = [];
  const r = (x?: any[]) => ({ rows: x ?? [], rowCount: (x ?? []).length });
  const owner = opts.owner === undefined ? WREN : opts.owner;
  return {
    calls,
    tx: {
      query: jest.fn(async (sql: string, params: any[] = []) => {
        calls.push({ sql, params });
        if (opts.failOn && opts.failOn.test(sql)) throw new Error('relation does not exist');
        if (/to_regclass/.test(sql)) {
          const t = String(params[0]).replace('public.', '');
          return { rows: [{ present: !(opts.absent ?? []).includes(t) }] };
        }
        if (/AS has_log/.test(sql)) {
          return r([{ has_log: (rows.maia ?? []).length > 0, has_own: opts.own ?? (rows.turns ?? []).length > 0, has_foreign: opts.other === true }]);
        }
        if (/SELECT member_id FROM maia_sessions/.test(sql)) return r(owner === null ? [] : [{ member_id: owner === 'UNOWNED' ? null : owner }]);
        if (/DELETE FROM conversation_turns/.test(sql)) return r(rows.turns);
        if (/DELETE FROM maia_turns/.test(sql)) return r(rows.maia);
        if (/DELETE FROM agent_runs/.test(sql)) return r(rows.agent);
        if (/DELETE FROM member_sessions/.test(sql)) return r(rows.summaries);
        if (/DELETE FROM episodic_memories/.test(sql)) return r(rows.episodic);
        if (/DELETE FROM developmental_memories/.test(sql)) return r(rows.developmental);
        if (/INSERT INTO deletion_manifests/.test(sql)) return { rows: [{ id: MANIFEST }], rowCount: 1 };
        return { rows: [], rowCount: 1 };
      }),
    },
  };
}

const T = (id: string, ex = 'ex-1') => ({ id, exchange_id: ex });
const tombsOf = (calls: Call[]) => calls.filter((c) => /INSERT INTO provenance_tombstones/.test(c.sql));
const govOf = (calls: Call[]) => calls.filter((c) => /deletion_manifest|provenance_tombstones/.test(c.sql));
const deletes = (calls: Call[]) => calls.filter((c) => /^\s*DELETE FROM/.test(c.sql));

beforeEach(() => jest.clearAllMocks());

describe('purgeSanctuarySession: owner scope (#1793 finding 3)', () => {
  it('every delete is limited to the owning member', async () => {
    const { tx, calls } = fakeTx({ turns: [T('1')] });
    await purgeSanctuarySession(tx, SID, WREN);
    for (const d of deletes(calls)) {
      if (/maia_turns/.test(d.sql)) continue; // no member column; gated on verified ownership below
      expect(d.sql).toMatch(/user_id = \$\d|member_id::text = \$\d/);
      expect(d.params).toContain(WREN);
    }
    expect(calls.find((c) => /DELETE FROM conversation_turns/.test(c.sql))!.params).toEqual([SID, WREN]);
  });

  it("refuses a session owned by another member, before deleting anything", async () => {
    const { tx, calls } = fakeTx({ turns: [T('1')] }, { owner: DMITRI });
    await expect(purgeSanctuarySession(tx, SID, WREN)).rejects.toMatchObject({ code: 'NOT_OWNER' });
    expect(deletes(calls)).toHaveLength(0);
    expect(govOf(calls)).toHaveLength(0);
  });

  it('refuses an owner-less session row: nobody can authorize destroying it (D2, matches end-session)', async () => {
    const { tx, calls } = fakeTx({ turns: [T('1')] }, { owner: 'UNOWNED' });
    await expect(purgeSanctuarySession(tx, SID, WREN)).rejects.toMatchObject({ code: 'NOT_OWNER' });
    expect(deletes(calls)).toHaveLength(0);
    expect(calls.some((c) => /^\s*UPDATE/.test(c.sql))).toBe(false);
  });

  it('the member-less MAIA turn log is purged only when ownership is verified', async () => {
    const a = fakeTx({ turns: [T('1')], maia: [{ id: '5' }] }, { owner: null });
    await purgeSanctuarySession(a.tx, SID, WREN);
    expect(a.calls.some((c) => /DELETE FROM maia_turns/.test(c.sql))).toBe(false);
    expect(a.calls.some((c) => /UPDATE maia_sessions/.test(c.sql))).toBe(false);

    const b = fakeTx({ turns: [T('1')], maia: [{ id: '5' }] });
    await purgeSanctuarySession(b.tx, SID, WREN);
    expect(b.calls.some((c) => /DELETE FROM maia_turns/.test(c.sql))).toBe(true);
  });

  describe('defence in depth: an owned row alone is not evidence the turn log is the member\'s (verification 4)', () => {
    it('when the member has no conversation turns of their own and a turn log exists, the whole purge refuses NOT_OWNER before any write', async () => {
      const { tx, calls } = fakeTx({ turns: [], maia: [{ id: '5' }] }, { own: false });
      await expect(purgeSanctuarySession(tx, SID, WREN)).rejects.toMatchObject({ code: 'NOT_OWNER' });
      expect(deletes(calls)).toHaveLength(0);
      expect(govOf(calls)).toHaveLength(0);
    });

    it('another member\'s turns under the same id do not block the owner\'s close (no griefing)', async () => {
      const { tx, calls } = fakeTx({ turns: [T('1')], maia: [{ id: '5' }] }, { other: true });
      await purgeSanctuarySession(tx, SID, WREN);
      expect(calls.some((c) => /DELETE FROM conversation_turns WHERE session_id = \$1 AND user_id = \$2/.test(c.sql))).toBe(true);
      expect(tombsOf(calls).length).toBeGreaterThan(0);
    });

    it('member isolation (F1): with another member in the session, only log rows carrying the member\'s own words are purged', async () => {
      const { tx, calls } = fakeTx({ turns: [T('1')], maia: [{ id: '5' }] }, { other: true });
      await purgeSanctuarySession(tx, SID, WREN);
      const del = calls.filter((c) => /DELETE FROM maia_turns/.test(c.sql));
      expect(del).toHaveLength(1);
      expect(del[0].sql).toMatch(/u\.user_id::text = \$2/);
      expect(del[0].sql).toMatch(/u\.content = mt\.user_text/);
      expect(del[0].params).toEqual([SID, WREN]);
      // matched before the member's own turns are removed
      const iLog = calls.indexOf(del[0]);
      const iTurns = calls.findIndex((c) => /DELETE FROM conversation_turns/.test(c.sql));
      expect(iLog).toBeLessThan(iTurns);
      const ev = calls.find((c) => /AS has_log/.test(c.sql))!;
      expect(ev.sql).toMatch(/AS has_foreign/);
      expect(ev.sql).toMatch(/user_id::text IS DISTINCT FROM \$2::text/);
    });

    it('with no other member in the session, the owner\'s whole turn log is purged as before', async () => {
      const { tx, calls } = fakeTx({ turns: [T('1')], maia: [{ id: '5' }] });
      await purgeSanctuarySession(tx, SID, WREN);
      expect(calls.some((c) => /DELETE FROM maia_turns WHERE session_id = \$1 RETURNING/.test(c.sql))).toBe(true);
    });

    it('with no turn log, the owner-scoped purge runs as before', async () => {
      const { tx, calls } = fakeTx({ turns: [T('1')] });
      await purgeSanctuarySession(tx, SID, WREN);
      expect(calls.some((c) => /DELETE FROM maia_turns/.test(c.sql))).toBe(false);
      expect(calls.some((c) => /DELETE FROM conversation_turns WHERE session_id = \$1 AND user_id = \$2/.test(c.sql))).toBe(true);
    });
  });

  it('records per-row tombstones only — never a session-wide scope another member could fall under', async () => {
    const { tx, calls } = fakeTx({
      turns: [T('11', 'ex-9')], maia: [{ id: '21' }], agent: [{ id: 'ag-1' }],
      summaries: [{ id: '31' }], episodic: [{ id: '41' }], developmental: [{ id: 'dev-1' }],
    });
    const out = await purgeSanctuarySession(tx, SID, WREN);
    expect(out).toEqual({ turns: 1, recorded: true });
    expect(calls.some((c) => /deletion_manifest_scopes/.test(c.sql))).toBe(false);
    expect(tombsOf(calls).map((t) => `${t.params[1]}:${t.params[2]}`).sort()).toEqual([
      'agent_runs:ag-1', 'conversation_turns:11', 'developmental_memories:dev-1',
      'episodic_memories:41', `maia_sessions:content_cleared:${SID}`, 'maia_turns:21', 'member_sessions:31',
    ]);
    expect(new Set(tombsOf(calls).map((t) => t.params[1]))).toEqual(
      new Set([...SANCTUARY_TOMBSTONED_TABLES, SANCTUARY_SESSION_CONTENT_CLEARED]),
    );
    const manifest = calls.find((c) => /INSERT INTO deletion_manifests/.test(c.sql))!;
    expect(manifest.sql).toMatch(/'sanctuary_purge'/);
    expect(manifest.params[0]).toBe(SANCTUARY_PURGE_AUTHORIZED_BY);
  });

  it('derived memory is found through this member\'s turns and exchanges', async () => {
    const { tx, calls } = fakeTx({ turns: [T('11', 'ex-9')] });
    await purgeSanctuarySession(tx, SID, WREN);
    expect(calls.find((c) => /DELETE FROM episodic_memories/.test(c.sql))!.params).toEqual([SID, ['11'], WREN]);
    expect(calls.find((c) => /DELETE FROM developmental_memories/.test(c.sql))!.params).toEqual([SID, ['ex-9'], WREN]);
    expect(calls.some((c) => /conversation_insights/.test(c.sql))).toBe(false);
  });

  it('member_sessions rows are deleted (live and restore agree), and session content cleared in place', async () => {
    const { tx, calls } = fakeTx({ turns: [T('11')], summaries: [{ id: '31' }] });
    await purgeSanctuarySession(tx, SID, WREN);
    // A: the clear is recorded for the restore to re-apply (not left as a comment).
    expect(tombsOf(calls).some((t) => t.params[1] === SANCTUARY_SESSION_CONTENT_CLEARED && t.params[2] === SID)).toBe(true);
    expect(calls.some((c) => /DELETE FROM member_sessions/.test(c.sql))).toBe(true);
    expect(calls.some((c) => /UPDATE member_sessions/.test(c.sql))).toBe(false);
    const clear = calls.find((c) => /UPDATE maia_sessions SET conversation_history = NULL, summary = NULL, themes = NULL/.test(c.sql))!;
    expect(clear.sql).toMatch(/themes IS NOT NULL/);
    expect(clear.params).toEqual([SID, WREN]);
  });

  it('refuses a missing session or member id before any query', async () => {
    const { tx, calls } = fakeTx();
    await expect(purgeSanctuarySession(tx, '', WREN)).rejects.toBeInstanceOf(SanctuaryPurgeRefused);
    await expect(purgeSanctuarySession(tx, SID, '')).rejects.toMatchObject({ code: 'MEMBER_REQUIRED' });
    expect(calls).toHaveLength(0);
  });
});

describe('purgeSanctuarySession: record shape', () => {
  it('records no content: only ids and table names', async () => {
    const { tx, calls } = fakeTx({ turns: [T('11')], episodic: [{ id: '7' }] });
    await purgeSanctuarySession(tx, SID, WREN);
    for (const c of govOf(calls)) {
      expect(c.sql).not.toMatch(/content|user_id|member_id|summary|text/i);
      expect(c.params).not.toContain(WREN);
      // The session id appears only as the re-apply record's object id.
      if (c.params.includes(SID)) expect(c.params[1]).toBe(SANCTUARY_SESSION_CONTENT_CLEARED);
    }
  });

  it('writes nothing when there was nothing to purge', async () => {
    const { tx, calls } = fakeTx({}, { owner: null });
    expect(await purgeSanctuarySession(tx, SID, WREN)).toEqual({ turns: 0, recorded: false });
    expect(govOf(calls)).toHaveLength(0);
  });

  it('fails closed when the tombstones cannot be recorded', async () => {
    const { tx } = fakeTx({ turns: [T('11')] }, { failOn: /provenance_tombstones/ });
    await expect(purgeSanctuarySession(tx, SID, WREN)).rejects.toThrow();
  });

  it('tolerates absent optional tables', async () => {
    const { tx, calls } = fakeTx({ turns: [T('11')] }, { absent: ['maia_turns', 'developmental_memories', 'agent_runs'] });
    await purgeSanctuarySession(tx, SID, WREN);
    expect(calls.some((c) => /DELETE FROM (maia_turns|developmental_memories|agent_runs)/.test(c.sql))).toBe(false);
  });
});

describe('purgeAndSealSanctuarySession: write-ahead seal (#1793 finding 2a)', () => {
  it('seals the ledger with the purge transaction, after the record is written', async () => {
    const { tx, calls } = fakeTx({ turns: [T('11')] });
    const seal = jest.fn(async (t: any) => {
      expect(t).toBe(tx);
      expect(tombsOf(calls).length).toBeGreaterThan(0);
    });
    await purgeAndSealSanctuarySession(tx as any, SID, WREN, seal);
    expect(seal).toHaveBeenCalledTimes(1);
  });

  it('a seal failure throws, so the caller transaction rolls back — no "seal owed" state', async () => {
    const { tx } = fakeTx({ turns: [T('11')] });
    const seal = jest.fn(async () => { throw Object.assign(new Error('x'), { code: 'R20_LEDGER_MISSING' }); });
    await expect(purgeAndSealSanctuarySession(tx as any, SID, WREN, seal)).rejects.toMatchObject({ code: 'R20_LEDGER_MISSING' });
  });

  it('does not seal when nothing was purged', async () => {
    const { tx } = fakeTx({}, { owner: null });
    const seal = jest.fn();
    await purgeAndSealSanctuarySession(tx as any, SID, WREN, seal);
    expect(seal).not.toHaveBeenCalled();
  });

  it('defaults to sealing the existing R20 ledger inside the same transaction', async () => {
    const { tx } = fakeTx({ turns: [T('11')] });
    await purgeAndSealSanctuarySession(tx as any, SID, WREN);
    expect(sealR20DeletionLedger).toHaveBeenCalledWith(undefined, tx);
  });
});

describe('confirmSanctuaryPurgeSeal (after commit)', () => {
  it('runs an ordinary (own-transaction) seal', async () => {
    expect(await confirmSanctuaryPurgeSeal()).toBe(true);
    expect(sealR20DeletionLedger).toHaveBeenCalledWith();
  });
  it('never throws; logs a bounded code', async () => {
    const err = jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(await confirmSanctuaryPurgeSeal(async () => { throw Object.assign(new Error('x'), { code: 'R20_LEDGER_PENDING_UNRESOLVED' }); })).toBe(false);
    expect(err).toHaveBeenCalledWith('[Sanctuary] R20 seal confirmation pending', { code: 'R20_LEDGER_PENDING_UNRESOLVED' });
    err.mockRestore();
  });
});

describe('TurnsStore.deleteBySessionId', () => {
  it('purges, records and seals in one transaction, scoped to the member', async () => {
    const { tx, calls } = fakeTx({ turns: [T('11')] });
    (transaction as jest.Mock).mockImplementation(async (cb: any) => cb(tx));
    expect(await TurnsStore.deleteBySessionId(SID, WREN)).toBe(1);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(query).not.toHaveBeenCalled();
    expect(calls.find((c) => /DELETE FROM conversation_turns/.test(c.sql))!.params).toEqual([SID, WREN]);
    expect(sealR20DeletionLedger).toHaveBeenNthCalledWith(1, undefined, tx);
    // After commit: the confirming seal, outside the transaction.
    expect(sealR20DeletionLedger).toHaveBeenNthCalledWith(2);
  });

  it('a seal failure propagates out of the transaction', async () => {
    const { tx } = fakeTx({ turns: [T('11')] });
    (transaction as jest.Mock).mockImplementation(async (cb: any) => cb(tx));
    (sealR20DeletionLedger as jest.Mock).mockRejectedValueOnce(new Error('seal refused'));
    await expect(TurnsStore.deleteBySessionId(SID, WREN)).rejects.toThrow('seal refused');
  });
});

describe("purgeSanctuarySession 'own_words' scope (a session that is not the member's)", () => {
  it("purges only the member's own rows, recorded; never the turn log or the session row", async () => {
    const { tx, calls } = fakeTx({ turns: [T('1')], maia: [{ id: '9' }] }, { owner: DMITRI });
    const res = await purgeSanctuarySession(tx, SID, WREN, 'own_words');
    expect(res).toEqual({ turns: 1, recorded: true });
    expect(calls.some((c) => /maia_sessions/.test(c.sql))).toBe(false);
    expect(calls.some((c) => /maia_turns/.test(c.sql))).toBe(false);
    for (const d of deletes(calls)) expect(d.params).toContain(WREN);
    const kinds = tombsOf(calls).map((c) => c.params[1]);
    expect(kinds).toEqual(['conversation_turns']);
    expect(kinds).not.toContain(SANCTUARY_SESSION_CONTENT_CLEARED);
  });

  it('writes no record when the member has nothing in the session', async () => {
    const { tx, calls } = fakeTx({}, { owner: DMITRI });
    expect(await purgeSanctuarySession(tx, SID, WREN, 'own_words')).toEqual({ turns: 0, recorded: false });
    expect(govOf(calls)).toHaveLength(0);
  });
});
