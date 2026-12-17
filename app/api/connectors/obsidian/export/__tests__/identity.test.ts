/**
 * Exporting to Obsidian uses the verified session's own vault; an account named in the request is ignored.
 * Fictional ids.
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/connectors/connectorDb', () => ({
  getConnector: jest.fn().mockResolvedValue({ status: 'connected', config: { vaultPath: '/Users/fictional/Vault' }, metadata: {} }),
  touchLastUsed: jest.fn(), upsertConnector: jest.fn().mockResolvedValue({}),
}));
jest.mock('@/lib/connectors/obsidian/obsidianExport', () => ({ exportToObsidian: jest.fn().mockResolvedValue({ filePath: '/Users/fictional/Vault/a.md', fileName: 'a.md' }) }));

import { POST } from '../route';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { getConnector, upsertConnector } from '@/lib/connectors/connectorDb';
import { exportToObsidian } from '@/lib/connectors/obsidian/obsidianExport';

const resolve = getMemberIdFromRequest as jest.MockedFunction<typeof getMemberIdFromRequest>;
const ME = '00000000-0000-4000-8000-0000000000a1';
const OTHER = '00000000-0000-4000-8000-0000000000b2';
const post = (b: unknown) => ({ json: async () => b, headers: new Headers() }) as never;

beforeEach(() => jest.clearAllMocks());

it("an export naming another account uses only the session account's vault", async () => {
  resolve.mockResolvedValue(ME);
  expect((await POST(post({ userId: OTHER, type: 'note', title: 'Fictional' }))).status).toBe(200);
  expect(getConnector).toHaveBeenCalledWith(ME, 'obsidian');
  expect(getConnector).not.toHaveBeenCalledWith(OTHER, expect.anything());
  expect((upsertConnector as jest.Mock).mock.calls[0][0]).toBe(ME);
  // the claimed account never travels into what is written
  expect(JSON.stringify((exportToObsidian as jest.Mock).mock.calls[0][1])).not.toContain(OTHER);
});

it('without a verified session nothing is exported', async () => {
  resolve.mockResolvedValue(null);
  expect((await POST(post({ userId: OTHER, type: 'note', title: 'Fictional' }))).status).toBe(401);
  expect(getConnector).not.toHaveBeenCalled();
  expect(exportToObsidian).not.toHaveBeenCalled();
});
