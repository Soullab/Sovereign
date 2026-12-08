/**
 * Session finalizer ownership (R20 #1793, verification round 2: D2 and D3).
 *
 * D2: finalize adopted an owner-less session (COALESCE) before the purge's owner
 * check, and set ANOTHER member's session to 'closing' before refusing.
 * D3: the member_sessions upsert keyed on session_id alone, so one member's
 * finalize overwrote another member's summary row.
 */
jest.mock('@/lib/db/postgres', () => ({ query: jest.fn(), transaction: jest.fn() }));
jest.mock('@/lib/memory/stores/TurnsStore', () => ({ TurnsStore: { deleteBySessionId: jest.fn() } }));
jest.mock('@/lib/recovery/r20DeletionLedger', () => ({ sealR20DeletionLedger: jest.fn() }));

import * as fs from 'node:fs';
import * as path from 'node:path';
import { query } from '@/lib/db/postgres';
import { TurnsStore } from '@/lib/memory/stores/TurnsStore';
import { finalizeSession } from '../sessionFinalizer';
import { SessionSummaryStore } from '@/lib/memory/stores/SessionSummaryStore';

const mockQuery = query as jest.Mock;
const WREN = 'aaaaaaaa-0000-4000-8000-00000000000a';
const SID = '11111111-2222-4333-8444-555555555555';

beforeEach(() => jest.clearAllMocks());

describe('finalize refuses before mutating (D2)', () => {
  it('when the conditional upsert changes nothing (other owner, or owner-less Sanctuary), it refuses and writes nothing else', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await expect(finalizeSession({ memberId: WREN, sessionId: SID, isSanctuary: true, endedAt: null }))
      .rejects.toMatchObject({ code: 'NOT_OWNER' });
    expect(mockQuery).toHaveBeenCalledTimes(1);
    expect(TurnsStore.deleteBySessionId).not.toHaveBeenCalled();
  });

  it.each([['sanctuary', true], ['continuity', false]])(
    'the %s upsert only ever updates the member\'s own row: ownership is never adopted or changed', async (_m, isSanctuary) => {
      mockQuery.mockResolvedValueOnce({ rows: [] });
      await finalizeSession({ memberId: WREN, sessionId: SID, isSanctuary: isSanctuary as boolean, endedAt: null }).catch(() => {});
      const sql = String(mockQuery.mock.calls[0][0]);
      expect(sql).toMatch(/DO UPDATE SET\s+last_activity_at = NOW\(\),\s+status = 'closing'\s+WHERE maia_sessions\.member_id = EXCLUDED\.member_id\s+RETURNING/);
      expect(sql).not.toMatch(/COALESCE\(maia_sessions\.member_id/);
      expect(sql).not.toMatch(/member_id IS NULL/);
    });

  it('an owned session proceeds to the purge', async () => {
    mockQuery.mockResolvedValue({ rows: [{ was_inserted: false }] });
    (TurnsStore.deleteBySessionId as jest.Mock).mockResolvedValue(3);
    const r = await finalizeSession({ memberId: WREN, sessionId: SID, isSanctuary: true, endedAt: null });
    expect(r).toMatchObject({ ok: true, sanctuary: true, turnsDeleted: 3 });
    expect(TurnsStore.deleteBySessionId).toHaveBeenCalledWith(SID, WREN);
  });
});

describe('no finalize, in any mode, creates a session row for an id that holds someone else\'s turns (F1, verification 4)', () => {
  it.each([[true], [false]])('isSanctuary=%s: a NEW row is inserted only when the id holds no MAIA turn log and no other member\'s turns', async (isSanctuary) => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await finalizeSession({ memberId: WREN, sessionId: SID, isSanctuary, endedAt: null }).catch(() => {});
    const sql = String(mockQuery.mock.calls[0][0]);
    expect(sql).toMatch(/SELECT \$1, \$2, \$3, \$4, 'closing', NOW\(\), NOW\(\)\s+WHERE EXISTS \(SELECT 1 FROM maia_sessions WHERE id = \$1\)\s+OR \(/);
    expect(sql).toContain('NOT EXISTS (SELECT 1 FROM maia_turns WHERE session_id = $1)');
    expect(sql).toMatch(/NOT EXISTS \(\s+SELECT 1 FROM conversation_turns\s+WHERE session_id = \$1 AND user_id::text IS DISTINCT FROM \$2::text/);
  });

  it.each([[true], [false]])('isSanctuary=%s: when nothing was written it refuses NOT_OWNER and purges nothing', async (isSanctuary) => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await expect(finalizeSession({ memberId: WREN, sessionId: SID, isSanctuary, endedAt: null }))
      .rejects.toMatchObject({ code: 'NOT_OWNER' });
    expect(TurnsStore.deleteBySessionId).not.toHaveBeenCalled();
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });
});

describe('end-session never adopts an owner-less session (F1, verification 4)', () => {
  it('source pin: no member_id assignment remains in the end-session route', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'app/api/scribe/end-session/route.ts'), 'utf8');
    expect(src).not.toMatch(/SET[^`]*member_id\s*=/);
  });
});

describe('member_sessions upsert is owner-scoped (D3)', () => {
  it("never overwrites another member's row under the same session id", async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    await SessionSummaryStore.writeSessionRecord({ memberId: WREN, sessionId: SID, isSanctuary: true, endedAt: null, summaryText: null });
    const sql = String(mockQuery.mock.calls[0][0]);
    expect(sql).toMatch(/ON CONFLICT \(session_id\)[\s\S]*DO UPDATE SET[\s\S]*WHERE member_sessions\.member_id = EXCLUDED\.member_id/);
  });

  it('source pin: no other session_id-only upsert of member_sessions remains in the store', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'lib/memory/stores/SessionSummaryStore.ts'), 'utf8');
    const upserts = src.match(/ON CONFLICT \(session_id\)[\s\S]*?`/g) ?? [];
    for (const u of upserts) if (/DO UPDATE/.test(u)) expect(u).toMatch(/WHERE member_sessions\.member_id = EXCLUDED\.member_id/);
  });
});
