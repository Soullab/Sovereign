/**
 * IPP conversation access (#1819): the member comes from the verified session,
 * never from the request body, and access does not depend on a subscription
 * endpoint. No request is treated as premium.
 */
let sessionMember: string | null = null;
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: async () => sessionMember }));

import { POST } from '@/app/api/maia/ipp-conversation/route';

const post = (body: unknown) =>
  new Request('http://test.local/api/maia/ipp-conversation', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  }) as never;

const fetchSpy = jest.fn(async () => { throw new Error('no network in tests'); });
let logs: string[];

beforeEach(() => {
  sessionMember = null;
  fetchSpy.mockClear();
  (globalThis as { fetch: unknown }).fetch = fetchSpy;
  logs = [];
  jest.spyOn(console, 'log').mockImplementation((...a: unknown[]) => { logs.push(a.map(String).join(' ')); });
});

afterEach(() => jest.restoreAllMocks());

describe('POST /api/maia/ipp-conversation access', () => {
  it.each([[{}], [{ userId: 'guest' }], [{ userId: 'member-from-body' }]])(
    'no session: 401 whatever the body says (%p)',
    async (extra) => {
      const res = await POST(post({ message: 'hello', conversationId: 'c1', ...extra }));
      expect(res.status).toBe(401);
    }
  );

  it('signed in: served (200) without calling any subscription endpoint', async () => {
    sessionMember = 'session-member-1';
    const res = await POST(post({ message: 'hello', conversationId: 'c1' }));
    expect(res.status).toBe(200);
    const calls = fetchSpy.mock.calls.map((c) => String((c as unknown[])[0]));
    expect(calls.some((u) => u.includes('/api/billing/subscriptions'))).toBe(false);
  });

  it('a userId in the body is ignored; the session member is used', async () => {
    sessionMember = 'session-member-1';
    const res = await POST(post({ userId: 'someone-else-entirely', message: 'hello', conversationId: 'c1' }));
    expect(res.status).toBe(200);
    const joined = logs.join('\n');
    expect(joined).toContain('session-memb');
    expect(joined).not.toContain('someone-else');
  });
});
