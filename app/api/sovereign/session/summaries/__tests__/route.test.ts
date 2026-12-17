/**
 * Session summaries read: only the signed-in member's own (R20 #1793).
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/memory/stores/SessionSummaryStore', () => ({
  SessionSummaryStore: { getRecentSummaries: jest.fn(async () => []) },
}));

import { GET } from '../route';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { SessionSummaryStore } from '@/lib/memory/stores/SessionSummaryStore';

const actor = getMemberIdFromRequest as jest.Mock;
const read = SessionSummaryStore.getRecentSummaries as jest.Mock;
const WREN = 'aaaaaaaa-0000-4000-8000-00000000000a';
const DMITRI = 'bbbbbbbb-0000-4000-8000-00000000000b';
const get = (qs: string) => ({ url: `https://x/api/sovereign/session/summaries?${qs}` }) as never;

beforeEach(() => jest.clearAllMocks());

it('refuses without a verified member', async () => {
  actor.mockResolvedValue(null);
  expect((await GET(get(`memberId=${DMITRI}`))).status).toBe(401);
  expect(read).not.toHaveBeenCalled();
});

it("refuses to read another member's summaries", async () => {
  actor.mockResolvedValue(WREN);
  expect((await GET(get(`memberId=${DMITRI}`))).status).toBe(403);
  expect(read).not.toHaveBeenCalled();
});

it('reads only the verified member, with or without a memberId parameter', async () => {
  actor.mockResolvedValue(WREN);
  expect((await GET(get('limit=50'))).status).toBe(200);
  expect(read).toHaveBeenLastCalledWith(WREN, 10);
  expect((await GET(get(`memberId=${WREN}&limit=3`))).status).toBe(200);
  expect(read).toHaveBeenLastCalledWith(WREN, 3);
});
