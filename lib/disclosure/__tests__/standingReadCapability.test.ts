/**
 * THE STANDING READ CAPABILITY — the authorization sequence, proven as behaviour.
 *
 *   ⭐⭐ Mint the receipts. Re-read the grant. Only then load the writer's text.
 *
 * `lib/manuscript/ask/__tests__/workReadScope.test.ts` used to assert this
 * ordering by reading the Ask route's source and comparing the index of
 * `establishDisclosureBoundary(` against `loadSuppliedSections(`. That instrument
 * was right to exist and right to go red when the sequence moved: a textual
 * contract is still governing until it is deliberately amended. It is amended
 * here, upward — the ordering is no longer a property of one route's source that
 * a second route could get wrong, so it is proven where it now lives, by running
 * it, against a modelled substrate that records the real statement order.
 *
 * ⛔ WHAT THESE MAY NOT BECOME: a test that passes because the sequence is
 * written in the right order. Each falsifier below must fail if the mechanism
 * changes, not if the prose does.
 */

const calls: { sql: string; params: unknown[] }[] = [];
/** The consent row, as ON CONFLICT DO NOTHING plus a read-back really behaves. */
let consentRow: Record<string, string | null> | null = null;
let receiptRefused = false;
/** The grant the substrate returns. Mutable, so revocation can land mid-act. */
let grantEvents: { id: string; event: string; level: string | null; created_at: string }[] = [];

jest.mock('@/lib/db/postgres', () => ({
  query: jest.fn(async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    if (/runtime_consent_state/.test(sql)) {
      if (/INSERT INTO/.test(sql)) {
        /* Second and later receipts under ONE requestId conflict and read back
           the identical row - `existing_exact`, which is also established. */
        if (consentRow) return { rows: [], rowCount: 0 };
        consentRow = {
          member_id: params[1] as string, session_id: params[2] as string,
          posture: params[3] as string, resolved_from: params[4] as string,
        };
        return { rows: [{ request_id: params[0] }], rowCount: 1 };
      }
      return { rows: consentRow ? [consentRow] : [], rowCount: consentRow ? 1 : 0 };
    }
    if (/context_disclosure_receipts/.test(sql)) {
      if (/INSERT INTO/.test(sql)) {
        // The FK, modelled: no receipt without its consent row.
        if (!consentRow) throw new Error('insert or update on table violates foreign key constraint');
        return receiptRefused ? { rows: [], rowCount: 0 } : { rows: [{ id: 'r-1' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }
    if (/work_reading_scope_events/.test(sql)) return { rows: grantEvents, rowCount: grantEvents.length };
    if (/manuscript_draft_sections/.test(sql)) {
      return { rows: [{ id: params[0], text: 'the harbour at dusk', heading: null }], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  }),
}));

import { TurnPosture } from '@/lib/sanctuary/turnPosture';
import {
  authorizeStandingRead, readSuppliedSectionsUnder, isMintedStandingRead,
  StandingReadCapability,
} from '../standingReadCapability';

const GRANT = { id: 'g-1', level: 'work' as const };
const args = (over: Record<string, unknown> = {}) => ({
  memberId: 'm-1', manuscriptId: 'man-1', livingWorkId: 'work-1',
  grant: GRANT, ids: ['s1', 's2'], requestId: 'req-1',
  posture: TurnPosture.resolve({}), sessionId: 'sess-1',
  ...over,
});

/** Index of the first statement matching `re`, or -1. */
const at = (re: RegExp) => calls.findIndex((c) => re.test(c.sql));
const RECEIPT = /INSERT INTO context_disclosure_receipts/;
const REREAD = /FROM work_reading_scope_events/;
const BODY = /FROM manuscript_draft_sections/;

beforeEach(() => {
  calls.length = 0; consentRow = null; receiptRefused = false;
  grantEvents = [{ id: 'g-1', event: 'grant', level: 'work', created_at: '2026-12-01T00:00:00Z' }];
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('C1 · the sequence, as statements against the substrate', () => {
  it('⭐ MUST FAIL IF saved text is read before its receipt is minted, or before the grant is re-read', async () => {
    const out = await authorizeStandingRead(args());
    expect(out.kind).toBe('authorized');
    if (out.kind !== 'authorized') return;
    await readSuppliedSectionsUnder(out.capability);

    expect(at(RECEIPT)).toBeGreaterThanOrEqual(0);
    expect(at(REREAD)).toBeGreaterThan(at(RECEIPT));
    expect(at(BODY)).toBeGreaterThan(at(REREAD));
  });

  it('mints one receipt per section, and only for the sections selected', async () => {
    const out = await authorizeStandingRead(args());
    expect(calls.filter((c) => RECEIPT.test(c.sql))).toHaveLength(2);
    if (out.kind !== 'authorized') throw new Error('expected authorization');
    expect(out.capability.ids).toEqual(['s1', 's2']);
    expect(out.capability.disclosureIds).toHaveLength(2);
    expect(out.capability.grantId).toBe('g-1');
  });

  it('nothing selected is a refusal, not an empty read: no receipt, no body', async () => {
    const out = await authorizeStandingRead(args({ ids: [] }));
    expect(out).toEqual({ kind: 'refused', reason: 'nothing_selected' });
    expect(at(RECEIPT)).toBe(-1);
    expect(at(BODY)).toBe(-1);
  });
});

describe('C2 · a refusal stops the read, it does not degrade it', () => {
  it('a receipt that cannot be minted means NO saved text is read at all', async () => {
    receiptRefused = true;
    const out = await authorizeStandingRead(args());
    expect(out).toEqual({ kind: 'refused', reason: 'receipt_unavailable' });
    expect(at(BODY)).toBe(-1);
  });

  it('⭐ MUST FAIL IF a partial mint is allowed to supply the sections it managed to cover', async () => {
    /* Receipt 1 lands, receipt 2 is refused. Accountability is per crossing, so
       the whole read stops: text crossing under no receipt is the failure. */
    let n = 0;
    const pg = require('@/lib/db/postgres');
    const real = pg.query;
    pg.query = jest.fn(async (sql: string, params: unknown[] = []) => {
      if (RECEIPT.test(sql) && ++n === 2) return { rows: [], rowCount: 0 };
      return real(sql, params);
    });
    try {
      const out = await authorizeStandingRead(args());
      expect(out).toEqual({ kind: 'refused', reason: 'receipt_unavailable' });
      expect(at(BODY)).toBe(-1);
    } finally { pg.query = real; }
  });
});

describe('C3 · the re-read is what makes revocation effective mid-act', () => {
  it('⭐ MUST FAIL IF a grant revoked after minting still supplies text', async () => {
    const pg = require('@/lib/db/postgres');
    const real = pg.query;
    pg.query = jest.fn(async (sql: string, params: unknown[] = []) => {
      const r = await real(sql, params);
      // The writer revokes the instant the receipts are minted.
      if (RECEIPT.test(sql)) {
        grantEvents = [...grantEvents, { id: 'g-2', event: 'revoke', level: null, created_at: '2026-12-02T00:00:00Z' }];
      }
      return r;
    });
    try {
      const out = await authorizeStandingRead(args());
      expect(out).toEqual({ kind: 'refused', reason: 'permission_changed' });
      expect(at(BODY)).toBe(-1);
    } finally { pg.query = real; }
  });

  it('a DIFFERENT grant is not the same grant, however recently it authorized', async () => {
    grantEvents = [{ id: 'g-9', event: 'grant', level: 'work', created_at: '2026-12-03T00:00:00Z' }];
    const out = await authorizeStandingRead(args());
    expect(out).toEqual({ kind: 'refused', reason: 'permission_changed' });
    expect(at(BODY)).toBe(-1);
  });
});

describe('C4 · the loader is unreachable without the capability', () => {
  it('⭐ MUST FAIL IF a forged capability can load saved text', async () => {
    /* Every field correct, the prototype correct — and still refused, because
       authority here is provenance, not shape. */
    const forged = Object.create(StandingReadCapability.prototype) as StandingReadCapability;
    Object.assign(forged, {
      memberId: 'm-1', manuscriptId: 'man-1', grantId: 'g-1',
      ids: ['s1'], disclosureIds: ['d-1'],
    });
    expect(isMintedStandingRead(forged)).toBe(false);
    await expect(readSuppliedSectionsUnder(forged)).rejects.toThrow(/not a minted standing-read capability/);
    expect(at(BODY)).toBe(-1);
  });

  it('a plain object, null and undefined are refused the same way', async () => {
    for (const bad of [{}, null, undefined] as unknown as StandingReadCapability[]) {
      expect(isMintedStandingRead(bad)).toBe(false);
      await expect(readSuppliedSectionsUnder(bad)).rejects.toThrow(/\[DISCLOSURE\]/);
    }
    expect(at(BODY)).toBe(-1);
  });

  it('⭐ MUST FAIL IF the capability gains an argument through which to redirect the read', () => {
    /* The member, manuscript and sections come from the capability, never from
       the call. One parameter is the whole of the contract. */
    expect(readSuppliedSectionsUnder.length).toBe(1);
  });

  it('a minted capability reads exactly the sections it names', async () => {
    const out = await authorizeStandingRead(args({ ids: ['s2'] }));
    if (out.kind !== 'authorized') throw new Error('expected authorization');
    const supplied = await readSuppliedSectionsUnder(out.capability);
    expect(supplied.map((s) => s.id)).toEqual(['s2']);
    expect(calls.filter((c) => BODY.test(c.sql)).map((c) => c.params[0])).toEqual(['s2']);
  });
});
