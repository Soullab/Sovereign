/**
 * IPP conversation access does not depend on a subscription endpoint (#1819).
 * No request is treated as premium; guests are asked to register.
 */
import { POST } from '@/app/api/maia/ipp-conversation/route';

const post = (body: unknown) =>
  new Request('http://test.local/api/maia/ipp-conversation', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  }) as never;

const fetchSpy = jest.fn(async () => { throw new Error('no network in tests'); });

beforeEach(() => {
  fetchSpy.mockClear();
  (globalThis as { fetch: unknown }).fetch = fetchSpy;
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

describe('POST /api/maia/ipp-conversation access', () => {
  it.each([[{}], [{ userId: 'guest' }], [{ userId: '' }]])('guest or missing user: 403 (%p)', async (extra) => {
    const res = await POST(post({ message: 'hello', conversationId: 'c1', ...extra }));
    expect(res.status).toBe(403);
  });

  it('a registered user is served without calling any subscription endpoint', async () => {
    const res = await POST(post({ userId: 'member-1', message: 'hello', conversationId: 'c1' }));
    expect(res.status).not.toBe(403);
    const calls = fetchSpy.mock.calls.map((c) => String((c as unknown[])[0]));
    expect(calls.some((u) => u.includes('/api/billing/subscriptions'))).toBe(false);
  });
});
