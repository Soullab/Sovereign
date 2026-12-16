/**
 * Disconnecting acts on the verified session's own account only; an account named in the request is ignored.
 * Fictional ids.
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/connectors/connectorDb', () => ({ deleteConnector: jest.fn().mockResolvedValue(true), upsertConnector: jest.fn() }));

jest.mock('@/lib/connectors/obsidian/obsidianExport', () => ({ validateVaultPath: jest.fn() }));

import { DELETE } from '../route';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { deleteConnector } from '@/lib/connectors/connectorDb';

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
