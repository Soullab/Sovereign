/**
 * BOOK-AUTH-01 — the complete Elemental Alchemy text is served to signed-in members only,
 * and never with a cacheable response. Runs the real route against the real book file.
 */
import { NextRequest } from 'next/server';

let verified: string | null = null;
jest.mock('@/lib/auth/getMemberFromRequest', () => ({
  getMemberIdFromRequest: async () => verified,
  getMemberIdClaim: () => null,
}));

import { GET } from '../elemental-alchemy/list/route';

const get = (q = '') => new NextRequest(`https://soullab.life/api/community/elemental-alchemy/list${q}`);
const noStore = (res: Response) => expect(res.headers.get('cache-control') || '').toMatch(/no-store/);

beforeEach(() => { verified = null; jest.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => jest.restoreAllMocks());

describe.each([['full book', ''], ['one chapter', '?chapter=1'], ['by element', '?element=fire']])('%s', (_n, q) => {
  it('signed out: 401, no book text, not cacheable', async () => {
    const res = await GET(get(q));
    expect(res.status).toBe(401);
    noStore(res);
    const text = await res.text();
    expect(text.length).toBeLessThan(200);
    expect(text).not.toMatch(/chapters|content/);
  });
  it('signed in: the text, not cacheable', async () => {
    verified = '00000000-0000-4000-8000-0000000000e1';
    const res = await GET(get(q));
    expect(res.status).toBe(200);
    noStore(res);
    expect((await res.text()).length).toBeGreaterThan(1000);
  });
});

describe('/api/book-studio/manuscript/raw', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { GET: RAW } = require('../../book-studio/manuscript/raw/route');
  const req = () => new NextRequest('https://soullab.life/api/book-studio/manuscript/raw');
  it('signed out: 401, no text, not cacheable', async () => {
    const res = await RAW(req());
    expect(res.status).toBe(401);
    noStore(res);
    expect((await res.text()).length).toBeLessThan(200);
  });
  it('signed in: the manuscript', async () => {
    verified = '00000000-0000-4000-8000-0000000000e1';
    const res = await RAW(req());
    expect(res.status).toBe(200);
    expect((await res.text()).length).toBeGreaterThan(100000);
  });
});
