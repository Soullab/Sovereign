/**
 * POST /api/team/reactions/[messageId] — channel boundary (fix unit F6, 2026-12-05).
 *
 * Before this fix the route checked sign-in only. These tests pin that a
 * reaction needs WRITE access to the message's own channel, that the channel
 * is taken from the message row and never from the request, and that an
 * unknown message and an unreachable one answer identically.
 *
 * The DB, the access check and the service are mocked: what is under test is
 * the route's ordering and wiring, not their SQL.
 */
import { NextRequest } from 'next/server';

const MEMBER = 'a0000000-0000-4000-8000-000000000001';
const MESSAGE = 'b0000000-0000-4000-8000-000000000001';
const CHANNEL = 'c0000000-0000-4000-8000-000000000001';

const mockGetMemberIdFromRequest = jest.fn();
const mockQuery = jest.fn();
const mockRequireChannelAccess = jest.fn();
const mockToggleReaction = jest.fn();

jest.mock('@/lib/auth/getMemberFromRequest', () => ({
  getMemberIdFromRequest: (...a: unknown[]) => mockGetMemberIdFromRequest(...a),
}));
jest.mock('@/lib/db/postgres', () => ({ query: (...a: unknown[]) => mockQuery(...a) }));
jest.mock('@/lib/team/permissions', () => ({
  requireChannelAccess: (...a: unknown[]) => mockRequireChannelAccess(...a),
}));
jest.mock('@/lib/team/ChannelService', () => ({
  toggleReaction: (...a: unknown[]) => mockToggleReaction(...a),
}));

import { POST } from '../route';

function post(messageId: string, body: unknown = { emoji: '👍' }) {
  const req = new NextRequest(`http://localhost/api/team/reactions/${messageId}`, {
    method: 'POST',
    body: typeof body === 'string' ? body : JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  });
  return POST(req, { params: Promise.resolve({ messageId }) });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockGetMemberIdFromRequest.mockResolvedValue(MEMBER);
  mockQuery.mockResolvedValue({ rows: [{ channel_id: CHANNEL }] });
  mockRequireChannelAccess.mockResolvedValue({ allowed: true });
  mockToggleReaction.mockResolvedValue('added');
});

describe('POST /api/team/reactions/[messageId] — channel boundary', () => {
  it('unauthenticated → 401, nothing looked up', async () => {
    mockGetMemberIdFromRequest.mockResolvedValue(null);
    expect((await post(MESSAGE)).status).toBe(401);
    expect(mockQuery).not.toHaveBeenCalled();
    expect(mockToggleReaction).not.toHaveBeenCalled();
  });

  it('asks for WRITE access to the channel the message belongs to', async () => {
    const res = await post(MESSAGE);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ action: 'added' });
    expect(mockQuery.mock.calls[0][1]).toEqual([MESSAGE]);
    expect(mockRequireChannelAccess).toHaveBeenCalledWith(CHANNEL, MEMBER, 'write');
    expect(mockToggleReaction).toHaveBeenCalledWith(MESSAGE, MEMBER, '👍');
  });

  it('no access to the channel → 404 and no reaction is written', async () => {
    mockRequireChannelAccess.mockResolvedValue({ allowed: false, reason: 'not_member' });
    const res = await post(MESSAGE);
    expect(res.status).toBe(404);
    expect(mockToggleReaction).not.toHaveBeenCalled();
  });

  it('unknown message → the same 404 body as an unreachable one, with no access check', async () => {
    mockRequireChannelAccess.mockResolvedValue({ allowed: false, reason: 'not_member' });
    const unreachable = await post(MESSAGE);
    mockQuery.mockResolvedValue({ rows: [] });
    mockRequireChannelAccess.mockClear();
    const unknown = await post(MESSAGE);
    expect(unknown.status).toBe(404);
    expect(unreachable.status).toBe(404);
    expect(await unknown.json()).toEqual(await unreachable.json());
    expect(mockRequireChannelAccess).not.toHaveBeenCalled();
    expect(mockToggleReaction).not.toHaveBeenCalled();
  });

  it('a deleted message is not reactable: the lookup excludes it; a null body is a 400', async () => {
    await post(MESSAGE);
    expect(mockQuery.mock.calls[0][0]).toMatch(/deleted_at IS NULL/);
    expect((await post(MESSAGE, 'null')).status).toBe(400);
  });

  it('a malformed message id → 404 before any query', async () => {
    expect((await post('not-a-uuid')).status).toBe(404);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('an invalid emoji → 400 before any query; an unreadable body is a 400, not a crash', async () => {
    expect((await post(MESSAGE, { emoji: '🦄' })).status).toBe(400);
    expect((await post(MESSAGE, '{not json')).status).toBe(400);
    expect(mockQuery).not.toHaveBeenCalled();
    expect(mockToggleReaction).not.toHaveBeenCalled();
  });
});
