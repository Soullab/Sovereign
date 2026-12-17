/**
 * The connector list is the verified session's own; an account named in the request is ignored. Fictional ids.
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/connectors/connectorDb', () => ({ getConnectors: jest.fn().mockResolvedValue([]) }));

import { GET } from '../route';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { getConnectors } from '@/lib/connectors/connectorDb';

const resolve = getMemberIdFromRequest as jest.MockedFunction<typeof getMemberIdFromRequest>;
const ME = '00000000-0000-4000-8000-0000000000a1';
const OTHER = '00000000-0000-4000-8000-0000000000b2';
const req = (qs: string) => ({ nextUrl: new URL(`http://localhost/api/connectors/list?${qs}`), headers: new Headers() }) as never;

beforeEach(() => jest.clearAllMocks());

it('an account named in the request is never the one listed', async () => {
  resolve.mockResolvedValue(ME);
  expect((await GET(req(`userId=${OTHER}`))).status).toBe(200);
  expect(getConnectors).toHaveBeenCalledWith(ME);
  expect(getConnectors).not.toHaveBeenCalledWith(OTHER);
});

it('the owner needs no userId in the request', async () => {
  resolve.mockResolvedValue(ME);
  expect((await GET(req(''))).status).toBe(200);
  expect(getConnectors).toHaveBeenCalledWith(ME);
});

it('without a verified session nothing is listed', async () => {
  resolve.mockResolvedValue(null);
  expect((await GET(req(`userId=${OTHER}`))).status).toBe(401);
  expect(getConnectors).not.toHaveBeenCalled();
});

it('the list carries no stored settings or secret values', async () => {
  resolve.mockResolvedValue(ME);
  (getConnectors as jest.Mock).mockResolvedValueOnce([{
    id: 'c1', memberId: ME, provider: 'caldav', connectorClass: 'calendar', status: 'connected', displayName: 'Calendar',
    capabilities: ['calendar.read'], config: { serverUrl: 'https://calendar.example.com', username: 'fictional', apiKey: 'SECRET-K' },
    configEncrypted: { password: 'SECRET-P', accessToken: 'SECRET-T', refreshToken: 'SECRET-R' },
    metadata: { email: 'fictional@example.com' }, lastConnectedAt: null, lastUsedAt: null, lastError: null, isEnabled: true,
  }]);
  const body = await (await GET(req(''))).json();
  const text = JSON.stringify(body.connectors);
  expect(text).not.toMatch(/SECRET-|password|token|apiKey|configEncrypted|"config"|username|serverUrl|fictional@/i);
  expect(Object.keys(body.connectors[0]).sort()).toEqual(
    ['capabilities', 'connectorClass', 'displayName', 'id', 'isEnabled', 'lastConnectedAt', 'lastError', 'lastUsedAt', 'provider', 'status']);
});
