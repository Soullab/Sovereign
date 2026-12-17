/**
 * The Obsidian test file is written into the verified session's own vault; an account named in the request is
 * ignored. Fictional ids.
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/connectors/connectorDb', () => ({
  getConnector: jest.fn().mockResolvedValue({ status: 'connected', config: { vaultPath: '/Users/fictional/Vault' } }),
  touchLastUsed: jest.fn(),
}));
jest.mock('@/lib/connectors/obsidian/obsidianExport', () => ({ writeTestFile: jest.fn().mockResolvedValue({ filePath: '/Users/fictional/Vault/t.md', fileName: 't.md' }) }));

import { POST } from '../route';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { getConnector } from '@/lib/connectors/connectorDb';
import { writeTestFile } from '@/lib/connectors/obsidian/obsidianExport';

const resolve = getMemberIdFromRequest as jest.MockedFunction<typeof getMemberIdFromRequest>;
const ME = '00000000-0000-4000-8000-0000000000a1';
const OTHER = '00000000-0000-4000-8000-0000000000b2';
const post = (b: unknown) => ({ json: async () => b, headers: new Headers() }) as never;

beforeEach(() => jest.clearAllMocks());

it("a test naming another account writes only into the session account's vault", async () => {
  resolve.mockResolvedValue(ME);
  expect((await POST(post({ userId: OTHER }))).status).toBe(200);
  expect(getConnector).toHaveBeenCalledWith(ME, 'obsidian');
  expect(getConnector).not.toHaveBeenCalledWith(OTHER, expect.anything());
});

it('the owner needs no userId in the request', async () => {
  resolve.mockResolvedValue(ME);
  expect((await POST(post({}))).status).toBe(200);
});

it('without a verified session nothing is written', async () => {
  resolve.mockResolvedValue(null);
  expect((await POST(post({ userId: OTHER }))).status).toBe(401);
  expect(getConnector).not.toHaveBeenCalled();
  expect(writeTestFile).not.toHaveBeenCalled();
});
