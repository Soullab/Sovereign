/**
 * Session finalize — the member is the verified actor, never the body (R20, #1793).
 * The Sanctuary purge is destructive and owner-scoped, so a caller must not be
 * able to name someone else as the owner.
 */
jest.mock('@/lib/auth/session', () => ({ requireMemberId: jest.fn() }));
jest.mock('@/lib/sovereign/sessionFinalizer', () => ({ finalizeSession: jest.fn() }));
jest.mock('@/lib/recovery/r20DeletionLedger', () => ({ sealR20DeletionLedger: jest.fn() }));
jest.mock('@/lib/db/postgres', () => ({ query: jest.fn(), transaction: jest.fn() }));

import { POST } from '../route';
import { requireMemberId } from '@/lib/auth/session';
import { query } from '@/lib/db/postgres';
import { finalizeSession } from '@/lib/sovereign/sessionFinalizer';
import { SanctuaryPurgeRefused } from '@/lib/recovery/sanctuaryPurge';

const actor = requireMemberId as jest.Mock;
const q = query as jest.Mock;
const finalize = finalizeSession as jest.Mock;
const WREN = 'aaaaaaaa-0000-4000-8000-00000000000a';
const DMITRI = 'bbbbbbbb-0000-4000-8000-00000000000b';
const SID = '11111111-2222-4333-8444-555555555555';
const post = (body: unknown) => ({ json: async () => body }) as never;

beforeEach(() => {
  jest.clearAllMocks();
  finalize.mockResolvedValue({ ok: true });
  q.mockResolvedValue({ rows: [{ owned: true }] });
});

it('refuses without a verified member', async () => {
  actor.mockRejectedValue(new Error('AUTH_REQUIRED'));
  expect((await POST(post({ sessionId: SID, isSanctuary: true }))).status).toBe(401);
  expect(finalize).not.toHaveBeenCalled();
});

it('refuses a body memberId that names someone else', async () => {
  actor.mockResolvedValue(WREN);
  expect((await POST(post({ sessionId: SID, memberId: DMITRI, isSanctuary: true }))).status).toBe(403);
  expect(finalize).not.toHaveBeenCalled();
});

it('finalizes as the verified actor', async () => {
  actor.mockResolvedValue(WREN);
  expect((await POST(post({ sessionId: SID, isSanctuary: true }))).status).toBe(200);
  expect(finalize).toHaveBeenCalledWith(expect.objectContaining({ memberId: WREN, sessionId: SID, isSanctuary: true }));
});

it("ownership refused inside the finalizer (a race) answers 404, without disclosure", async () => {
  actor.mockResolvedValue(WREN);
  finalize.mockRejectedValue(new SanctuaryPurgeRefused('NOT_OWNER'));
  const res = await POST(post({ sessionId: SID, isSanctuary: true }));
  expect(res.status).toBe(404);
});

it('a server error returns a generic message: no error detail reaches the client (F3)', async () => {
  actor.mockResolvedValue(WREN);
  const err = jest.spyOn(console, 'error').mockImplementation(() => {});
  finalize.mockRejectedValueOnce(new Error('ENOENT: /srv/fictional/secret/ledger.json'));
  const res = await POST(post({ sessionId: SID, isSanctuary: true }));
  expect(res.status).toBe(500);
  const body = await res.json();
  expect(body).toEqual({ ok: false, error: 'Session could not be finalized' });
  err.mockRestore();
});

it('refuses an unusable endedAt before anything is purged', async () => {
  actor.mockResolvedValue(WREN);
  expect((await POST(post({ sessionId: SID, isSanctuary: true, endedAt: 'not-a-date' }))).status).toBe(400);
  expect((await POST(post({ sessionId: SID, isSanctuary: true, endedAt: 42 }))).status).toBe(400);
  expect(finalize).not.toHaveBeenCalled();
  expect((await POST(post({ sessionId: SID, isSanctuary: true, endedAt: '2026-12-11T10:00:00Z' }))).status).toBe(200);
});

it('refuses an oversized sessionId', async () => {
  actor.mockResolvedValue(WREN);
  expect((await POST(post({ sessionId: 's'.repeat(101), isSanctuary: true }))).status).toBe(400);
  expect(finalize).not.toHaveBeenCalled();
});
