/**
 * Saving New Work's opening conversation reads the writing's structure only after the
 * writing is proven the member's own (Codex review CX-1, 2026-12-15).
 */
const fingerprint = jest.fn(async () => 'fp');
const txQuery = jest.fn();

jest.mock('@/lib/db/postgres', () => ({
  transaction: async (fn: (tx: unknown) => unknown) => fn({ query: txQuery }),
}));
jest.mock('@/lib/manuscript/structure/canonicalFingerprint', () => ({ canonicalFingerprint: fingerprint }));
jest.mock('@/lib/manuscript/source/workDeletionRecord', () => ({ takeRecoveryCaptureLock: jest.fn(async () => undefined) }));
jest.mock('@/lib/manuscript/ask/threadStore', () => ({
  openThreadWithClient: jest.fn(async () => undefined),
  appendTurnWithClient: jest.fn(async () => undefined),
}));
jest.mock('../openingReceipt', () => ({ readOpeningReceipt: () => ({ provenance: {} }) }));
jest.mock('../openingHistory', () => ({ historyBefore: () => [] }));

import { saveOpeningConversation } from '../openingConversationStore';

const input = {
  memberId: 'a0000000-0000-4000-8000-00000000000a',
  manuscriptId: 'b0000000-0000-4000-8000-0000000000bb',
  openingId: 'opening-1',
  exchanges: [{ words: 'Invented words.', reply: 'Invented reply.', receipt: 'r1' }],
  keep: { witness: true } as never,
};

beforeEach(() => { fingerprint.mockClear(); txQuery.mockReset(); });

test('another member’s writing: refused, and its structure is never read', async () => {
  txQuery.mockResolvedValue({ rows: [] }); // the owned-Work lookup finds nothing
  await expect(saveOpeningConversation(input)).resolves.toEqual({ ok: false, refusal: 'not_found' });
  expect(fingerprint).not.toHaveBeenCalled();
});

test('the member’s own writing: the structure is read inside the same transaction', async () => {
  txQuery.mockImplementation(async (sql: string) =>
    /FROM living_works/.test(sql) ? { rows: [{ id: 'work-1' }] } : { rows: [] });
  const saved = await saveOpeningConversation(input);
  expect(saved.ok).toBe(true);
  expect(fingerprint).toHaveBeenCalledTimes(1);
  expect(fingerprint).toHaveBeenCalledWith(input.manuscriptId, expect.objectContaining({ query: txQuery }));
});
