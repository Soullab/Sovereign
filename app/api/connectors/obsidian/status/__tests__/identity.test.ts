/**
 * Obsidian status is the verified session's own; an account named in the request is ignored. Fictional ids.
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/connectors/connectorDb', () => ({ getConnector: jest.fn().mockResolvedValue(null) }));

import { GET } from '../route';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { getConnector } from '@/lib/connectors/connectorDb';

const resolve = getMemberIdFromRequest as jest.MockedFunction<typeof getMemberIdFromRequest>;
const ME = '00000000-0000-4000-8000-0000000000a1';
const OTHER = '00000000-0000-4000-8000-0000000000b2';
const req = (qs: string) => ({ nextUrl: new URL(`http://localhost/api/connectors/obsidian/status?${qs}`), headers: new Headers() }) as never;

beforeEach(() => jest.clearAllMocks());

it('an account named in the request is never the one read', async () => {
  resolve.mockResolvedValue(ME);
  expect((await GET(req(`userId=${OTHER}`))).status).toBe(200);
  expect(getConnector).toHaveBeenCalledWith(ME, 'obsidian');
  expect(getConnector).not.toHaveBeenCalledWith(OTHER, expect.anything());
});

it('without a verified session nothing is read', async () => {
  resolve.mockResolvedValue(null);
  expect((await GET(req(`userId=${OTHER}`))).status).toBe(401);
  expect(getConnector).not.toHaveBeenCalled();
});
