/**
 * Outbound requests to a server a member names (a calendar server, for example) may reach only the public
 * internet: never this machine, the local network, or internal service names.
 *
 * Three checks, all needed:
 *  - the URL: http(s) only; internal-looking host names refused before any lookup;
 *  - the addresses the name resolves to, checked again at connect time (so a name that resolves to a public
 *    address when checked and a private one when connecting is still refused);
 *  - every redirect hop, checked like the first URL (redirects are followed here, never automatically).
 */

import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { isIP } from 'node:net';
import { Agent, fetch as undiciFetch } from 'undici';

export class BlockedDestinationError extends Error {
  constructor(public readonly reason: string) {
    super('This server address is not allowed.');
    this.name = 'BlockedDestinationError';
  }
}

const BLOCKED_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home.arpa', '.intranet', '.corp', '.localdomain'];

function v4ToInt(ip: string): number {
  return ip.split('.').reduce((n, part) => (n << 8) + Number(part), 0) >>> 0;
}

const V4_BLOCKED: Array<[string, number]> = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
];

function v4Blocked(ip: string): boolean {
  const n = v4ToInt(ip);
  return V4_BLOCKED.some(([base, bits]) => {
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    return (n & mask) === (v4ToInt(base) & mask);
  });
}

/** Expand an IPv6 address to 8 groups of 16 bits. */
function v6Groups(ip: string): number[] | null {
  let addr = ip.toLowerCase().split('%')[0]!;
  // Trailing embedded IPv4 (::ffff:1.2.3.4)
  const v4 = addr.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) {
    const n = v4ToInt(v4[1]!);
    addr = addr.slice(0, -v4[1]!.length) + `${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  const [head, tail] = addr.split('::');
  const h = head ? head.split(':') : [];
  const t = tail !== undefined ? (tail ? tail.split(':') : []) : [];
  const fill = addr.includes('::') ? 8 - h.length - t.length : 0;
  const groups = [...h, ...Array(Math.max(fill, 0)).fill('0'), ...t].map((g) => parseInt(g || '0', 16));
  return groups.length === 8 && groups.every((g) => Number.isFinite(g)) ? groups : null;
}

function embeddedV4(g: number[]): string {
  return [g[6]! >> 8, g[6]! & 0xff, g[7]! >> 8, g[7]! & 0xff].join('.');
}

/** True for any address outside the public internet. */
export function isBlockedAddress(ip: string): boolean {
  const family = isIP(ip.split('%')[0]!);
  if (family === 4) return v4Blocked(ip);
  if (family !== 6) return true;
  const g = v6Groups(ip);
  if (!g) return true;
  if (g.every((x) => x === 0)) return true; // ::
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true; // ::1
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return v4Blocked(embeddedV4(g)); // ::ffff:a.b.c.d
  if (g.slice(0, 6).every((x) => x === 0)) return true; // ::a.b.c.d (deprecated compatible)
  if (g[0] === 0x64 && g[1] === 0xff9b) return v4Blocked(embeddedV4(g)); // NAT64
  if ((g[0]! & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((g[0]! & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g[0]! & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local
  if ((g[0]! & 0xff00) === 0xff00) return true; // multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // documentation
  return false;
}

/** Host names that name something internal, refused before any lookup. */
export function isBlockedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '').replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (isIP(host)) return isBlockedAddress(host);
  if (host === 'localhost') return true;
  if (!host.includes('.')) return true; // single-label names are internal (container and LAN names)
  return BLOCKED_SUFFIXES.some((s) => host.endsWith(s));
}

type LookupFn = (hostname: string, options: { all: true }, cb: (err: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void) => void;
let resolver: LookupFn = dnsLookup as unknown as LookupFn;

/** Tests only: replace name resolution so no real lookups happen. */
export function __setResolverForTests(fn: LookupFn | null): void {
  resolver = fn ?? (dnsLookup as unknown as LookupFn);
}

function resolveAll(hostname: string): Promise<LookupAddress[]> {
  return new Promise((resolve, reject) =>
    resolver(hostname, { all: true }, (err, addresses) => (err ? reject(err) : resolve(addresses))));
}

/** Refuses a URL that is not http(s), names an internal host, or resolves to any non-public address. */
export async function assertPublicUrl(raw: string | URL): Promise<URL> {
  let url: URL;
  try {
    url = new URL(String(raw));
  } catch {
    throw new BlockedDestinationError('invalid_url');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new BlockedDestinationError('scheme');
  if (url.username || url.password) throw new BlockedDestinationError('credentials_in_url');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isBlockedHostname(host)) throw new BlockedDestinationError('internal_host');
  if (!isIP(host)) {
    const addresses = await resolveAll(host).catch(() => { throw new BlockedDestinationError('unresolvable'); });
    if (addresses.length === 0 || addresses.some((a) => isBlockedAddress(a.address))) {
      throw new BlockedDestinationError('internal_address');
    }
  }
  return url;
}

/** Connect-time check: the addresses actually dialled must be public too. Exported for tests. */
export function guardedLookup(
  hostname: string,
  options: { all?: boolean; family?: number },
  cb: (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void,
): void {
  resolver(hostname, { all: true }, (err, addresses) => {
    if (err) return cb(err, '', 0);
    const usable = addresses.filter((a) => !options.family || a.family === options.family);
    if (usable.length === 0 || addresses.some((a) => isBlockedAddress(a.address))) {
      return cb(Object.assign(new BlockedDestinationError('internal_address'), { code: 'EBLOCKED' }), '', 0);
    }
    if (options.all) return cb(null, usable);
    return cb(null, usable[0]!.address, usable[0]!.family);
  });
}

let agent: Agent | null = null;
function publicAgent(): Agent {
  if (!agent) agent = new Agent({ connect: { lookup: guardedLookup as never } });
  return agent;
}

type Fetcher = (url: string, init: Record<string, unknown>) => Promise<Response>;
let fetcher: Fetcher = undiciFetch as unknown as Fetcher;

/** Tests only: replace the network so no real requests happen. */
export function __setFetchForTests(fn: Fetcher | null): void {
  fetcher = fn ?? (undiciFetch as unknown as Fetcher);
}

const MAX_REDIRECTS = 5;

/** Headers that carry credentials; never sent to a different origin than the one the caller named. */
const CREDENTIAL_HEADERS = ['authorization', 'cookie', 'proxy-authorization'];

function withoutCredentials(headers: HeadersInit | undefined): Headers {
  const out = new Headers(headers);
  for (const h of CREDENTIAL_HEADERS) out.delete(h);
  return out;
}

/**
 * fetch() for a member-named server: every hop is checked, redirects are followed here (at most five), and
 * the connection itself refuses non-public addresses. A redirect to another origin is followed without the
 * caller's credentials, and a redirect from https to http is refused.
 */
export async function fetchPublic(raw: string, init: RequestInit = {}): Promise<Response> {
  let current = await assertPublicUrl(raw);
  let headers = new Headers(init.headers);
  for (let hop = 0; ; hop++) {
    const response = await fetcher(current.toString(), {
      ...init, headers, redirect: 'manual', dispatcher: publicAgent(),
    } as Record<string, unknown>);
    const location = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null;
    if (!location) return response;
    if (hop >= MAX_REDIRECTS) throw new BlockedDestinationError('too_many_redirects');
    const next = await assertPublicUrl(new URL(location, current));
    if (current.protocol === 'https:' && next.protocol !== 'https:') throw new BlockedDestinationError('downgrade');
    if (next.origin !== current.origin) headers = withoutCredentials(headers);
    current = next;
  }
}
