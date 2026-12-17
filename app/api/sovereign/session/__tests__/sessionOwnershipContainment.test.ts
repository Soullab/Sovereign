/**
 * Session ownership containment: session/start and session/finalize act only
 * for the server-verified member. A known session id never lets one member
 * re-assign, finalize or purge another member's session.
 */

const mockRequireMemberId = jest.fn();
const mockQuery = jest.fn();
const mockFinalizeSession = jest.fn();
const mockEraseOwnWords = jest.fn();

jest.mock('@/lib/auth/session', () => ({
  requireMemberId: () => mockRequireMemberId(),
}));
jest.mock('@/lib/db/postgres', () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));
jest.mock('@/lib/sovereign/sessionFinalizer', () => ({
  finalizeSession: (...args: unknown[]) => mockFinalizeSession(...args),
}));
jest.mock('@/lib/memory/stores/TurnsStore', () => ({
  TurnsStore: { deleteBySessionIdForMember: (...args: unknown[]) => mockEraseOwnWords(...args) },
}));

import { POST as startPOST } from '@/app/api/maia/session/start/route';
import { POST as finalizePOST } from '@/app/api/sovereign/session/finalize/route';
import { NO_FOREIGN_SESSION_EVIDENCE_SQL, SESSION_OWNED_BY_MEMBER_SQL } from '@/lib/recovery/sessionOwnership';

const OWNER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

function req(url: string, body: unknown) {
  return new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }) as any;
}

beforeEach(() => {
  mockRequireMemberId.mockReset();
  mockQuery.mockReset();
  mockFinalizeSession.mockReset();
  mockEraseOwnWords.mockReset();
});

describe('POST /api/maia/session/start', () => {
  const url = 'http://localhost/api/maia/session/start';

  it('refuses an unauthenticated request before touching the database', async () => {
    mockRequireMemberId.mockRejectedValue(new Error('AUTH_REQUIRED'));
    const res = await startPOST(req(url, { sessionId: 'session_1', memberId: OWNER }));
    expect(res.status).toBe(401);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('refuses a body memberId that differs from the verified member', async () => {
    mockRequireMemberId.mockResolvedValue(OTHER);
    const res = await startPOST(req(url, { sessionId: 'session_1', memberId: OWNER }));
    expect(res.status).toBe(403);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('writes the verified member, never re-assigns, and only updates its own row', async () => {
    mockRequireMemberId.mockResolvedValue(OWNER);
    mockQuery.mockResolvedValue({ rows: [{ id: 'session_1', started_at: 'now', status: 'active' }] });
    const res = await startPOST(req(url, { sessionId: 'session_1' }));
    expect(res.status).toBe(200);
    const [sql, params] = mockQuery.mock.calls[0];
    expect(params[1]).toBe(OWNER);
    expect(sql).toMatch(/WHERE maia_sessions\.member_id = EXCLUDED\.member_id/);
    expect(sql).not.toMatch(/member_id\s*=\s*COALESCE/);
    expect(sql).not.toMatch(/anon_id\s*=\s*COALESCE/);
    // A new row is never created over a MAIA turn log or another member's turns:
    // the one shared predicate (R20 #1793).
    expect(sql).toContain(NO_FOREIGN_SESSION_EVIDENCE_SQL);
    expect(sql).toMatch(/NOT EXISTS \(SELECT 1 FROM maia_turns WHERE session_id = \$1\)/);
  });

  it("refuses another member's existing session id (conflict, no row updated)", async () => {
    mockRequireMemberId.mockResolvedValue(OTHER);
    mockQuery.mockResolvedValue({ rows: [] });
    const res = await startPOST(req(url, { sessionId: 'session_owned_by_owner' }));
    expect(res.status).toBe(409);
  });
});

describe('POST /api/sovereign/session/finalize', () => {
  const url = 'http://localhost/api/sovereign/session/finalize';

  it('refuses an unauthenticated request; nothing is finalized or purged', async () => {
    mockRequireMemberId.mockRejectedValue(new Error('AUTH_REQUIRED'));
    const res = await finalizePOST(req(url, { sessionId: 's1', memberId: OWNER, isSanctuary: true }));
    expect(res.status).toBe(401);
    expect(mockFinalizeSession).not.toHaveBeenCalled();
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('refuses a body memberId that differs from the verified member', async () => {
    mockRequireMemberId.mockResolvedValue(OTHER);
    const res = await finalizePOST(req(url, { sessionId: 's1', memberId: OWNER, isSanctuary: true }));
    expect(res.status).toBe(403);
    expect(mockFinalizeSession).not.toHaveBeenCalled();
  });

  it("a Sanctuary close of a session that is not the caller's erases only the caller's own words", async () => {
    mockRequireMemberId.mockResolvedValue(OTHER);
    mockQuery.mockResolvedValueOnce({ rows: [{ owned: false }] });
    mockEraseOwnWords.mockResolvedValue(1);
    const res = await finalizePOST(req(url, { sessionId: 's1', isSanctuary: true }));
    expect(res.status).toBe(200);
    expect(mockFinalizeSession).not.toHaveBeenCalled();
    expect(mockEraseOwnWords).toHaveBeenCalledWith('s1', OTHER);
  });

  it("refuses a continuity close of a session that is not the caller's", async () => {
    mockRequireMemberId.mockResolvedValue(OTHER);
    mockQuery.mockResolvedValueOnce({ rows: [{ owned: false }] });
    const res = await finalizePOST(req(url, { sessionId: 's1', isSanctuary: false }));
    expect(res.status).toBe(404);
    expect(mockFinalizeSession).not.toHaveBeenCalled();
    expect(mockEraseOwnWords).not.toHaveBeenCalled();
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it('decides ownership with the one shared predicate, for the verified member', async () => {
    mockRequireMemberId.mockResolvedValue(OTHER);
    mockQuery.mockResolvedValueOnce({ rows: [{ owned: false }] });
    await finalizePOST(req(url, { sessionId: 'victim_only', isSanctuary: false }));
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain(SESSION_OWNED_BY_MEMBER_SQL);
    expect(params).toEqual(['victim_only', OTHER]);
  });

  it("refuses a continuity close of the caller's own row when it holds another member's turns", async () => {
    mockRequireMemberId.mockResolvedValue(OTHER);
    mockQuery.mockResolvedValueOnce({ rows: [{ owned: true, foreign_turns: true }] });
    const res = await finalizePOST(req(url, { sessionId: 'squatted', isSanctuary: false }));
    expect(res.status).toBe(404);
    expect(mockFinalizeSession).not.toHaveBeenCalled();
  });

  it("a Sanctuary close of the caller's own row still runs when it holds another member's turns (the purge is owner-scoped)", async () => {
    mockRequireMemberId.mockResolvedValue(OWNER);
    mockQuery.mockResolvedValueOnce({ rows: [{ owned: true, foreign_turns: true }] });
    mockFinalizeSession.mockResolvedValue({ ok: true, sanctuary: true, turnsDeleted: 1 });
    const res = await finalizePOST(req(url, { sessionId: 's1', isSanctuary: true }));
    expect(res.status).toBe(200);
    expect(mockFinalizeSession).toHaveBeenCalledWith(expect.objectContaining({ memberId: OWNER, isSanctuary: true }));
  });

  it("finalizes the owner's own session as the verified member", async () => {
    mockRequireMemberId.mockResolvedValue(OWNER);
    mockQuery.mockResolvedValue({ rows: [{ owned: true }] });
    mockFinalizeSession.mockResolvedValue({ ok: true, sanctuary: true, turnsDeleted: 2 });
    const res = await finalizePOST(req(url, { sessionId: 's1', memberId: OWNER, isSanctuary: true }));
    expect(res.status).toBe(200);
    expect(mockFinalizeSession).toHaveBeenCalledWith(
      expect.objectContaining({ memberId: OWNER, sessionId: 's1', isSanctuary: true })
    );
  });
});

describe('the one ownership predicate', () => {
  it('an existing row is owned only by its recorded member; with no row, foreign evidence (turn log or another member\'s turns) bars it', () => {
    expect(SESSION_OWNED_BY_MEMBER_SQL).toMatch(/lower\(member_id::text\) = lower\(\$2::text\)/);
    expect(SESSION_OWNED_BY_MEMBER_SQL).toContain(NO_FOREIGN_SESSION_EVIDENCE_SQL);
    expect(NO_FOREIGN_SESSION_EVIDENCE_SQL).toMatch(/maia_turns/);
    expect(NO_FOREIGN_SESSION_EVIDENCE_SQL).toMatch(/conversation_turns[\s\S]*IS DISTINCT FROM \$2::text/);
  });
});

// The durable own-words erase is tested in lib/recovery/__tests__/sanctuaryPurge.test.ts ('own_words' scope).
