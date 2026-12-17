/**
 * Testing a calendar connection needs a signed-in member, and never reaches a non-public server.
 * No real lookups or requests. Fictional values.
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));

import { POST } from '../route';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { __setFetchForTests, __setResolverForTests } from '@/lib/net/publicOutbound';

const resolve = getMemberIdFromRequest as jest.MockedFunction<typeof getMemberIdFromRequest>;
const ME = '00000000-0000-4000-8000-0000000000a1';
const req = (serverUrl: string) => ({
  json: async () => ({ serverUrl, username: 'fictional', password: 'not-a-real-password' }),
  headers: new Headers(),
}) as never;

const fetcher = jest.fn();
// Any request that bypasses the guarded fetch is caught here and fails the test; nothing reaches the network.
const unguarded = jest.fn(async () => { throw new Error('unguarded network call in test'); });
beforeEach(() => {
  jest.clearAllMocks();
  (globalThis as { fetch: unknown }).fetch = unguarded;
  __setFetchForTests(fetcher);
  __setResolverForTests((host, _o, cb) => cb(null, [{ address: host === 'calendar.example.com' ? '93.184.216.34' : '10.0.0.9', family: 4 }]));
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { __setFetchForTests(null); __setResolverForTests(null); jest.restoreAllMocks(); });

it('without a verified session nothing is contacted', async () => {
  resolve.mockResolvedValue(null);
  expect((await POST(req('https://calendar.example.com/dav'))).status).toBe(401);
  expect(fetcher).not.toHaveBeenCalled();
  expect(unguarded).not.toHaveBeenCalled();
});

it.each(['http://127.0.0.1:5432/', 'http://169.254.169.254/latest/meta-data', 'http://maia-postgres:5432/', 'https://internal.example.org/dav'])(
  'a signed-in member still cannot make the server contact %s', async (url) => {
    resolve.mockResolvedValue(ME);
    const res = await POST(req(url));
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
    expect(unguarded).not.toHaveBeenCalled();
  });

it('a signed-in member can test a public calendar server', async () => {
  resolve.mockResolvedValue(ME);
  fetcher.mockResolvedValue(new Response('<d:multistatus xmlns:d="DAV:"></d:multistatus>', { status: 207 }));
  await POST(req('https://calendar.example.com/dav'));
  expect(fetcher).toHaveBeenCalled();
  expect(String(fetcher.mock.calls[0][0])).toMatch(/^https:\/\/calendar\.example\.com\/dav/);
});
