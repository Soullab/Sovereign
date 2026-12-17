/**
 * Authorization tests for /api/scribe/export-report (fix unit F1, 2026-12-05).
 *
 * The route builds a report from client-session transcript content, so the
 * caller must own the session. Before this fix it checked only that the caller
 * was signed in. These tests pin the denial matrix and that a foreign session
 * and a nonexistent session are indistinguishable. DB and LLM are mocked:
 * what is under test is the route's authorization, not the helpers' SQL.
 *
 * Not under test: the report body itself. The legacy loader this route calls
 * (getCompletedSessionData) does not return the transcript fields the route
 * reads, which is a separate, reported defect.
 */
import { NextRequest } from 'next/server';

const OWNER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const SESSION_ID = '33333333-3333-4333-8333-333333333333';
const UNKNOWN_SESSION = '44444444-4444-4444-8444-444444444444';

const mockGetMemberIdFromRequest = jest.fn();
const mockVerifySessionOwnership = jest.fn();
const mockGetCompletedSessionData = jest.fn();
const mockGenerateSimple = jest.fn();

jest.mock('@/lib/auth/getMemberFromRequest', () => ({
  getMemberIdFromRequest: (...a: unknown[]) => mockGetMemberIdFromRequest(...a),
}));
jest.mock('@/lib/scribe/scribeAuth', () => ({
  verifySessionOwnership: (...a: unknown[]) => mockVerifySessionOwnership(...a),
  isValidUUID: (id: string) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id),
}));
jest.mock('@/lib/scribe/sessionReviewMode', () => ({
  getCompletedSessionData: (...a: unknown[]) => mockGetCompletedSessionData(...a),
}));
jest.mock('@/lib/scribe/transcriptCleaner', () => ({
  cleanForSynthesis: () => ({
    segments: [],
    removedCount: 0,
    qualityMetrics: { estimatedCleanliness: 1 },
  }),
  buildQualityHeader: () => 'QUALITY',
}));
jest.mock('@/lib/consciousness/LLMProvider', () => ({
  getLLMProvider: () => ({ generateSimple: (...a: unknown[]) => mockGenerateSimple(...a) }),
}));

import { POST } from '../route';

function post(body: unknown) {
  return new NextRequest('http://localhost/api/scribe/export-report', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  mockVerifySessionOwnership.mockImplementation(async (sessionId: string, memberId: string) =>
    sessionId === SESSION_ID && memberId === OWNER ? { id: SESSION_ID, member_id: OWNER } : null,
  );
  mockGetCompletedSessionData.mockResolvedValue({
    sessionId: SESSION_ID,
    startTime: new Date('2026-12-01T10:00:00Z'),
    endTime: new Date('2026-12-01T11:00:00Z'),
    duration: 60,
    sessionClosed: true,
    container: 'practitioner',
    transcript: [],
    markers: [],
    segmentCount: 0,
  });
  mockGenerateSimple.mockResolvedValue({ text: 'REPORT', metadata: { tokenCount: 1 } });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('POST /api/scribe/export-report — authorization', () => {
  it('unauthenticated → 401, no ownership lookup, no load, no model call', async () => {
    mockGetMemberIdFromRequest.mockResolvedValue(null);
    const res = await POST(post({ sessionId: SESSION_ID }));
    expect(res.status).toBe(401);
    expect(mockVerifySessionOwnership).not.toHaveBeenCalled();
    expect(mockGetCompletedSessionData).not.toHaveBeenCalled();
    expect(mockGenerateSimple).not.toHaveBeenCalled();
  });

  it('non-owner → 404, no load, no model call', async () => {
    mockGetMemberIdFromRequest.mockResolvedValue(OTHER);
    const res = await POST(post({ sessionId: SESSION_ID }));
    expect(res.status).toBe(404);
    expect(mockVerifySessionOwnership).toHaveBeenCalledWith(SESSION_ID, OTHER);
    expect(mockGetCompletedSessionData).not.toHaveBeenCalled();
    expect(mockGenerateSimple).not.toHaveBeenCalled();
  });

  it('foreign session and nonexistent session are indistinguishable', async () => {
    mockGetMemberIdFromRequest.mockResolvedValue(OTHER);
    const foreign = await POST(post({ sessionId: SESSION_ID }));
    const unknown = await POST(post({ sessionId: UNKNOWN_SESSION }));
    expect(foreign.status).toBe(404);
    expect(unknown.status).toBe(404);
    expect(await foreign.json()).toEqual(await unknown.json());
  });

  it('malformed session id → same 404 body, before any DB work', async () => {
    mockGetMemberIdFromRequest.mockResolvedValue(OWNER);
    const malformed = await POST(post({ sessionId: "x' OR 1=1 --" }));
    const nonString = await POST(post({ sessionId: { id: SESSION_ID } }));
    mockGetMemberIdFromRequest.mockResolvedValue(OTHER);
    const foreign = await POST(post({ sessionId: SESSION_ID }));
    const foreignBody = await foreign.json();
    expect(malformed.status).toBe(404);
    expect(nonString.status).toBe(404);
    expect(await malformed.json()).toEqual(foreignBody);
    expect(await nonString.json()).toEqual(foreignBody);
    expect(mockVerifySessionOwnership).toHaveBeenCalledTimes(1); // the foreign call only
    expect(mockGetCompletedSessionData).not.toHaveBeenCalled();
  });

  it('owner → passes the ownership gate and reaches the loader', async () => {
    mockGetMemberIdFromRequest.mockResolvedValue(OWNER);
    const res = await POST(post({ sessionId: SESSION_ID, format: 'json' }));
    expect(mockVerifySessionOwnership).toHaveBeenCalledWith(SESSION_ID, OWNER);
    expect(mockGetCompletedSessionData).toHaveBeenCalledWith(SESSION_ID);
    expect(res.status).toBe(200);
  });

  it('identity comes from the server session, never the request body', async () => {
    mockGetMemberIdFromRequest.mockResolvedValue(OTHER);
    const res = await POST(post({ sessionId: SESSION_ID, memberId: OWNER, userId: OWNER }));
    expect(res.status).toBe(404);
    expect(mockVerifySessionOwnership).toHaveBeenCalledWith(SESSION_ID, OTHER);
  });
});
