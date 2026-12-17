/**
 * Disconnecting acts on the verified session's own account only; an account named in the request is ignored.
 * Fictional ids.
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/connectors/connectorDb', () => ({ deleteConnector: jest.fn().mockResolvedValue(true), upsertConnector: jest.fn() }));

jest.mock('@/lib/connectors/obsidian/obsidianExport', () => ({ validateVaultPath: jest.fn().mockResolvedValue({ valid: true }) }));

import { DELETE, POST } from '../route';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { deleteConnector, upsertConnector } from '@/lib/connectors/connectorDb';

const resolve = getMemberIdFromRequest as jest.MockedFunction<typeof getMemberIdFromRequest>;
const del = deleteConnector as jest.MockedFunction<typeof deleteConnector>;
const ME = '00000000-0000-4000-8000-0000000000a1';
const OTHER = '00000000-0000-4000-8000-0000000000b2';
const req = (body: unknown) => ({ json: async () => body, headers: new Headers() }) as never;

beforeEach(() => jest.clearAllMocks());

it('an account named in the request is never the one disconnected', async () => {
  resolve.mockResolvedValue(ME);
  const res = await DELETE(req({ userId: OTHER }));
  expect(res.status).toBe(200);
  expect(del).toHaveBeenCalledTimes(1);
  expect(del).toHaveBeenCalledWith(ME, 'obsidian');
  expect(del).not.toHaveBeenCalledWith(OTHER, expect.anything());
});

it('without a verified session nothing is disconnected', async () => {
  resolve.mockResolvedValue(null);
  const res = await DELETE(req({ userId: OTHER }));
  expect(res.status).toBe(401);
  expect(del).not.toHaveBeenCalled();
});

it('configuring saves the vault for the session account, never one named in the request', async () => {
  resolve.mockResolvedValue(ME);
  const res = await POST(req({ userId: OTHER, vaultPath: '/Users/fictional/Vault' }));
  expect(res.status).toBe(200);
  expect(upsertConnector).toHaveBeenCalledTimes(1);
  expect((upsertConnector as jest.Mock).mock.calls[0][0]).toBe(ME);
});

it('configuring without a verified session saves nothing', async () => {
  resolve.mockResolvedValue(null);
  expect((await POST(req({ userId: OTHER, vaultPath: '/Users/fictional/Vault' }))).status).toBe(401);
  expect(upsertConnector).not.toHaveBeenCalled();
});
