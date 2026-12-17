/**
 * Member-named servers are reached only on the public internet. No real lookups or requests: the resolver and
 * the network are replaced. Fictional hosts and documentation-style public addresses only.
 */
import {
  __setFetchForTests, __setResolverForTests, assertPublicUrl, BlockedDestinationError, fetchPublic,
  guardedLookup, isBlockedAddress, isBlockedHostname,
} from '../publicOutbound';

const PUBLIC_V4 = '93.184.216.34';
const PUBLIC_V6 = '2606:4700:4700::1111';

function resolveTo(map: Record<string, string[]>) {
  __setResolverForTests((host, _opts, cb) => {
    const list = map[host];
    if (!list) return cb(Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' }), []);
    cb(null, list.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })));
  });
}

const reply = (status: number, location?: string) =>
  new Response(status >= 300 && status < 400 ? null : 'ok', { status, headers: location ? { location } : {} });

afterEach(() => { __setResolverForTests(null); __setFetchForTests(null); });

describe('addresses', () => {
  it.each([
    '127.0.0.1', '10.1.2.3', '172.16.5.4', '172.31.255.255', '192.168.4.38', '169.254.169.254', '100.64.0.1',
    '0.0.0.0', '224.0.0.1', '::1', '::', 'fe80::1', 'fc00::1', 'fd12:3456::1', '::ffff:127.0.0.1',
    '::ffff:10.0.0.1', '64:ff9b::a00:1', 'ff02::1',
  ])('refuses %s', (ip) => expect(isBlockedAddress(ip)).toBe(true));

  it.each([PUBLIC_V4, '8.8.8.8', PUBLIC_V6, '::ffff:93.184.216.34'])('allows public %s', (ip) =>
    expect(isBlockedAddress(ip)).toBe(false));
});

describe('host names', () => {
  it.each(['localhost', 'calendar.localhost', 'maia-postgres', 'nas.local', 'svc.internal', 'router.lan', 'box.home.arpa', '[::1]'])(
    'refuses internal name %s', (host) => expect(isBlockedHostname(host)).toBe(true));

  it('allows a public name', () => expect(isBlockedHostname('calendar.example.com')).toBe(false));
});

describe('assertPublicUrl', () => {
  it('refuses a public-looking name that resolves to a private address', async () => {
    resolveTo({ 'calendar.example.com': ['10.0.0.5'] });
    await expect(assertPublicUrl('https://calendar.example.com/dav')).rejects.toBeInstanceOf(BlockedDestinationError);
  });

  it('refuses when any one of the resolved addresses is private', async () => {
    resolveTo({ 'calendar.example.com': [PUBLIC_V4, '127.0.0.1'] });
    await expect(assertPublicUrl('https://calendar.example.com/dav')).rejects.toBeInstanceOf(BlockedDestinationError);
  });

  it.each(['ftp://calendar.example.com/', 'file:///etc/passwd', 'https://user:pw@calendar.example.com/', 'not a url',
    'http://169.254.169.254/latest/meta-data', 'http://[::1]:5432/'])('refuses %s', async (url) => {
    resolveTo({ 'calendar.example.com': [PUBLIC_V4] });
    await expect(assertPublicUrl(url)).rejects.toBeInstanceOf(BlockedDestinationError);
  });

  it('allows a public server', async () => {
    resolveTo({ 'calendar.example.com': [PUBLIC_V4, PUBLIC_V6] });
    await expect(assertPublicUrl('https://calendar.example.com/dav')).resolves.toBeInstanceOf(URL);
  });
});

describe('fetchPublic', () => {
  it('reaches a public server and follows a public redirect', async () => {
    resolveTo({ 'calendar.example.com': [PUBLIC_V4], 'p01.calendar.example.net': [PUBLIC_V4] });
    const seen: string[] = [];
    __setFetchForTests(async (url, init) => {
      expect(init.redirect).toBe('manual');
      expect(init.dispatcher).toBeDefined();
      seen.push(url);
      return seen.length === 1 ? reply(301, 'https://p01.calendar.example.net/dav/') : reply(207);
    });
    const res = await fetchPublic('https://calendar.example.com/.well-known/caldav', { method: 'PROPFIND' });
    expect(res.status).toBe(207);
    expect(seen).toEqual(['https://calendar.example.com/.well-known/caldav', 'https://p01.calendar.example.net/dav/']);
  });

  it('refuses a redirect to a private address and never requests it', async () => {
    resolveTo({ 'calendar.example.com': [PUBLIC_V4] });
    const seen: string[] = [];
    __setFetchForTests(async (url) => { seen.push(url); return reply(302, 'http://10.0.0.1/admin'); });
    await expect(fetchPublic('https://calendar.example.com/dav')).rejects.toBeInstanceOf(BlockedDestinationError);
    expect(seen).toEqual(['https://calendar.example.com/dav']);
  });

  it('refuses a redirect to an internal name or to a name that resolves privately', async () => {
    resolveTo({ 'calendar.example.com': [PUBLIC_V4], 'sneaky.example.org': ['192.168.1.10'] });
    __setFetchForTests(async () => reply(307, 'http://maia-postgres:5432/'));
    await expect(fetchPublic('https://calendar.example.com/dav')).rejects.toBeInstanceOf(BlockedDestinationError);
    __setFetchForTests(async () => reply(308, 'https://sneaky.example.org/'));
    await expect(fetchPublic('https://calendar.example.com/dav')).rejects.toBeInstanceOf(BlockedDestinationError);
  });

  it('refuses a private first address without any request', async () => {
    const fetcher = jest.fn();
    __setFetchForTests(fetcher);
    await expect(fetchPublic('http://127.0.0.1:3000/api')).rejects.toBeInstanceOf(BlockedDestinationError);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('stops after five redirects', async () => {
    resolveTo({ 'calendar.example.com': [PUBLIC_V4] });
    __setFetchForTests(async () => reply(302, 'https://calendar.example.com/again'));
    await expect(fetchPublic('https://calendar.example.com/dav')).rejects.toBeInstanceOf(BlockedDestinationError);
  });
});

describe('connect-time lookup (a name that changes its answer between check and connect)', () => {
  it('refuses at connect time when the name now resolves to a private address', (done) => {
    resolveTo({ 'calendar.example.com': ['127.0.0.1'] });
    guardedLookup('calendar.example.com', { all: true }, (err) => {
      expect(err).toBeInstanceOf(BlockedDestinationError);
      done();
    });
  });

  it('passes public addresses through, in both callback shapes', (done) => {
    resolveTo({ 'calendar.example.com': [PUBLIC_V4] });
    guardedLookup('calendar.example.com', { all: true }, (err, addresses) => {
      expect(err).toBeNull();
      expect(addresses).toEqual([{ address: PUBLIC_V4, family: 4 }]);
      guardedLookup('calendar.example.com', {}, (err2, address, family) => {
        expect(err2).toBeNull();
        expect(address).toBe(PUBLIC_V4);
        expect(family).toBe(4);
        done();
      });
    });
  });
});

describe('fetchPublic redirect hops', () => {
  const sent: Array<{ url: string; headers: Headers }> = [];
  beforeEach(() => {
    sent.length = 0;
    resolveTo({ 'calendar.example.com': [PUBLIC_V4], 'p01.calendar.example.net': [PUBLIC_V4] });
  });
  const record = (responses: Response[]) => __setFetchForTests(async (url, init) => {
    sent.push({ url, headers: new Headers(init.headers as HeadersInit) });
    return responses.shift()!;
  });
  const init = { method: 'PROPFIND', headers: { Authorization: 'Basic ZmljdGlvbmFsOm5vdC1yZWFs', Cookie: 'k=v', 'Proxy-Authorization': 'Basic eA==', Depth: '0' } };

  it('a hop to another server carries only the request headers', async () => {
    record([reply(301, 'https://p01.calendar.example.net/dav/'), reply(207)]);
    await fetchPublic('https://calendar.example.com/dav', init);
    expect(sent[0]!.headers.get('authorization')).toBe('Basic ZmljdGlvbmFsOm5vdC1yZWFs');
    expect(sent[1]!.url).toBe('https://p01.calendar.example.net/dav/');
    for (const h of ['authorization', 'cookie', 'proxy-authorization']) expect(sent[1]!.headers.has(h)).toBe(false);
    expect(sent[1]!.headers.get('depth')).toBe('0');
  });

  it('a hop within the same server keeps them', async () => {
    record([reply(302, '/dav/calendars/'), reply(207)]);
    await fetchPublic('https://calendar.example.com/dav', init);
    expect(sent[1]!.url).toBe('https://calendar.example.com/dav/calendars/');
    expect(sent[1]!.headers.get('authorization')).toBe('Basic ZmljdGlvbmFsOm5vdC1yZWFs');
  });

  it('once headers are left behind they stay behind, even on a hop back', async () => {
    record([reply(302, 'https://p01.calendar.example.net/a'), reply(302, 'https://calendar.example.com/b'), reply(207)]);
    await fetchPublic('https://calendar.example.com/dav', init);
    expect(sent[2]!.headers.has('authorization')).toBe(false);
  });

  it('a hop from https to http is not followed', async () => {
    record([reply(301, 'http://calendar.example.com/dav')]);
    await expect(fetchPublic('https://calendar.example.com/dav', init)).rejects.toBeInstanceOf(BlockedDestinationError);
    expect(sent).toHaveLength(1);
  });
});
