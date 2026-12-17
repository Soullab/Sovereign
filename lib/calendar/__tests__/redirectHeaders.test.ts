/**
 * The calendar client's own request headers, as handed to the network on each redirect hop. No real lookups or
 * requests; fictional hosts and values.
 */
import { CalDAVService } from '../CalDAVService';
import { __setFetchForTests, __setResolverForTests } from '@/lib/net/publicOutbound';

const sent: Array<{ url: string; headers: Headers }> = [];
beforeEach(() => {
  sent.length = 0;
  __setResolverForTests((_h, _o, cb) => cb(null, [{ address: '93.184.216.34', family: 4 }]));
});
afterEach(() => { __setFetchForTests(null); __setResolverForTests(null); });

function serve(...responses: Response[]) {
  __setFetchForTests(async (url, init) => {
    sent.push({ url, headers: new Headers(init.headers as HeadersInit) });
    return responses.shift() ?? new Response('', { status: 404 });
  });
}
const svc = () => new CalDAVService({ serverUrl: 'https://calendar.example.com/dav', username: 'fictional', password: 'not-a-real-password' });

it('the client signs its first request and a hop to another server goes unsigned', async () => {
  serve(new Response(null, { status: 301, headers: { location: 'https://elsewhere.example.org/x' } }), new Response('<d:multistatus xmlns:d="DAV:"/>', { status: 207 }));
  await svc().testConnection().catch(() => undefined);
  expect(sent[0]!.headers.get('authorization')).toMatch(/^Basic /);
  expect(sent[1]!.url).toBe('https://elsewhere.example.org/x');
  expect(sent[1]!.headers.has('authorization')).toBe(false);
});

it('the client never follows a hop from https to http', async () => {
  serve(new Response(null, { status: 302, headers: { location: 'http://calendar.example.com/dav' } }));
  const result = await svc().testConnection().catch((e) => e);
  expect(sent).toHaveLength(1);
  expect(JSON.stringify(result)).not.toContain('"success":true');
});
