/**
 * #1819: reading-library search, Jeeves and stats are for signed-in members.
 *
 * Two layers: the access matrix requires a verified session at the edge, and each
 * handler refuses on its own without a verified member, before any library or model work.
 * Handler level, library service mocked, fictional ids.
 */
import { NextRequest } from 'next/server';
import { checkAccess, matchRule } from '../config/accessMatrix';

let signedIn: string | null = null;
jest.mock('@/lib/auth/getMemberFromRequest', () => ({
  getMemberIdFromRequest: async () => signedIn,
}));

const mockSearch = jest.fn(async () => []);
const mockAsk = jest.fn(async () => null);
const mockStats = jest.fn(async () => ({ sources: 0 }));
jest.mock('@/lib/library/LibraryService', () => ({
  LibraryService: jest.fn().mockImplementation(() => ({
    search: mockSearch,
    askJeeves: mockAsk,
    getStats: mockStats,
    getLibraryStats: mockStats,
  })),
}));
jest.mock('@/lib/ai/kimiClient', () => ({ isKimiAvailable: () => true }));

const PATHS = ['/api/library/search', '/api/library/ask-jeeves', '/api/library/stats'];

beforeEach(() => {
  signedIn = null;
  mockSearch.mockClear();
  mockAsk.mockClear();
  mockStats.mockClear();
});

describe('access matrix', () => {
  it.each(PATHS)('%s has its own row and refuses an unauthenticated caller', (p) => {
    const rule = matchRule(p);
    expect(rule?.exact).toBe(p);
    expect(rule?.public).not.toBe(true);
    expect(checkAccess(p, 'free', [], false).allowed).toBe(false);
    expect(checkAccess(p, 'free', [], true).allowed).toBe(true);
  });
});

const post = (url: string, body: unknown) =>
  new NextRequest(`http://localhost${url}`, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  });
const get = (url: string) => new NextRequest(`http://localhost${url}`);

describe('handlers refuse without a verified member', () => {
  it('search: 401 and no library call', async () => {
    const { POST } = await import('@/app/api/library/search/route');
    const res = await POST(post('/api/library/search', { query: 'fictional question' }));
    expect(res.status).toBe(401);
    expect(mockSearch).not.toHaveBeenCalled();
  });

  it('ask-jeeves POST: 401 and no synthesis', async () => {
    const { POST } = await import('@/app/api/library/ask-jeeves/route');
    const res = await POST(post('/api/library/ask-jeeves', { query: 'fictional question' }));
    expect(res.status).toBe(401);
    expect(mockAsk).not.toHaveBeenCalled();
  });

  it('ask-jeeves GET: 401', async () => {
    const { GET } = await import('@/app/api/library/ask-jeeves/route');
    expect((await GET(get('/api/library/ask-jeeves'))).status).toBe(401);
  });

  it('stats: 401 and no library call', async () => {
    const { GET } = await import('@/app/api/library/stats/route');
    expect((await GET(get('/api/library/stats'))).status).toBe(401);
    expect(mockStats).not.toHaveBeenCalled();
  });

  it('a signed-in member reaches the search', async () => {
    signedIn = 'member-fictional-a';
    const { POST } = await import('@/app/api/library/search/route');
    const res = await POST(post('/api/library/search', { query: 'fictional question' }));
    expect(res.status).not.toBe(401);
    expect(mockSearch).toHaveBeenCalled();
  });
});
