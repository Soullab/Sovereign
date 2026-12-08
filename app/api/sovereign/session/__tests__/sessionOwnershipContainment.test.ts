/**
 * Session ownership containment: session/start and session/finalize act only
 * for the server-verified member. A known session id never lets one member
 * re-assign, finalize or purge another member's session.
 */

const mockRequireMemberId = jest.fn();
const mockQuery = jest.fn();
const mockFinalizeSession = jest.fn();

jest.mock('@/lib/auth/session', () => ({
  requireMemberId: () => mockRequireMemberId(),
}));
jest.mock('@/lib/db/postgres', () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));
jest.mock('@/lib/sovereign/sessionFinalizer', () => ({
  finalizeSession: (...args: unknown[]) => mockFinalizeSession(...args),
}));

import { POST as startPOST } from '@/app/api/maia/session/start/route';
import { POST as finalizePOST } from '@/app/api/sovereign/session/finalize/route';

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
    // A new row is never created over another member's turns.
    expect(sql).toMatch(/NOT EXISTS \(SELECT 1 FROM conversation_turns/);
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

  it("refuses a Sanctuary close of another member's session; nothing is purged", async () => {
    mockRequireMemberId.mockResolvedValue(OTHER);
    mockQuery
      .mockResolvedValueOnce({ rows: [{ owner: OWNER, foreign_turns: true }] })
      .mockResolvedValueOnce({ rowCount: 1 });
    const res = await finalizePOST(req(url, { sessionId: 's1', isSanctuary: true }));
    // Only the caller's own words are erased; nothing of the owner's is touched.
    expect(res.status).toBe(200);
    expect(mockFinalizeSession).not.toHaveBeenCalled();
    const [sql, params] = mockQuery.mock.calls[1];
    expect(sql).toMatch(/WHERE session_id = \$1 AND user_id = \$2/);
    expect(params).toEqual(['s1', OTHER]);
  });

  it("refuses a continuity close of another member's session", async () => {
    mockRequireMemberId.mockResolvedValue(OTHER);
    mockQuery.mockResolvedValueOnce({ rows: [{ owner: OWNER, foreign_turns: true }] });
    const res = await finalizePOST(req(url, { sessionId: 's1', isSanctuary: false }));
    expect(res.status).toBe(404);
    expect(mockFinalizeSession).not.toHaveBeenCalled();
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it("refuses a continuity close of the caller's own row when it holds another member's turns", async () => {
    mockRequireMemberId.mockResolvedValue(OTHER);
    mockQuery.mockResolvedValueOnce({ rows: [{ owner: OTHER, foreign_turns: true }] });
    const res = await finalizePOST(req(url, { sessionId: 'squatted', isSanctuary: false }));
    expect(res.status).toBe(404);
    expect(mockFinalizeSession).not.toHaveBeenCalled();
  });

  it("refuses to adopt an unowned session that holds another member's turns", async () => {
    mockRequireMemberId.mockResolvedValue(OTHER);
    mockQuery.mockResolvedValueOnce({ rows: [{ owner: null, foreign_turns: true }] });
    const res = await finalizePOST(req(url, { sessionId: 'victim_only', isSanctuary: false }));
    expect(res.status).toBe(404);
    expect(mockFinalizeSession).not.toHaveBeenCalled();
  });

  it('finalizes the owner\'s own session as the verified member', async () => {
    mockRequireMemberId.mockResolvedValue(OWNER);
    mockQuery.mockResolvedValue({ rows: [{ owner: OWNER, foreign_turns: false }] });
    mockFinalizeSession.mockResolvedValue({ ok: true, sanctuary: true, turnsDeleted: 2 });
    const res = await finalizePOST(req(url, { sessionId: 's1', memberId: OWNER, isSanctuary: true }));
    expect(res.status).toBe(200);
    expect(mockFinalizeSession).toHaveBeenCalledWith(
      expect.objectContaining({ memberId: OWNER, sessionId: 's1', isSanctuary: true })
    );
  });
});

describe('Sanctuary purge is scoped to the member', () => {
  it('deletes only the given member\'s turns in the session', async () => {
    const { TurnsStore } = jest.requireActual('@/lib/memory/stores/TurnsStore') as any;
    mockQuery.mockResolvedValue({ rowCount: 3 });
    const n = await TurnsStore.deleteBySessionIdForMember('s1', OWNER);
    expect(n).toBe(3);
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toMatch(/WHERE session_id = \$1 AND user_id = \$2/);
    expect(params).toEqual(['s1', OWNER]);
  });
});
