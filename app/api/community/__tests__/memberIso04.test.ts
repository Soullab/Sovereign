/**
 * MEMBER-ISO-04 — community user-stats and elemental-alchemy ask act only for the verified
 * member; a caller-chosen userId (query or body) is ignored. Invented members only; the
 * forwarded chat call is a mock, so no inference runs.
 */
import { NextRequest } from 'next/server';

const A = '00000000-0000-4000-8000-0000000000a4'; // verified caller
const B = '00000000-0000-4000-8000-0000000000b4'; // someone else

let verified: string | null = null;
jest.mock('@/lib/auth/getMemberFromRequest', () => ({
  getMemberIdFromRequest: async () => verified,
  getMemberIdClaim: () => null,
}));
const seen: unknown[][] = [];
jest.mock('@/lib/db/postgres', () => ({
  query: jest.fn(async (_sql: string, params: unknown[] = []) => { seen.push(params); return { rows: [{ count: '3' }] }; }),
}));
const fetchMock = jest.fn(async () => new Response(JSON.stringify({ ok: true, response: 'x' }), { status: 200 }));
(global as any).fetch = fetchMock;

beforeEach(() => { verified = null; seen.length = 0; fetchMock.mockClear(); jest.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => jest.restoreAllMocks());

const statsReq = () => new NextRequest(`https://soullab.life/api/community/user-stats?userId=${B}`);
const askReq = () => new NextRequest('https://soullab.life/api/community/elemental-alchemy/ask', {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ teaching: 't', element: 'fire', chapterNum: 1, userId: B }),
});

describe('user-stats', () => {
  it('no session: 401 and no query for the named member', async () => {
    const { GET } = await import('../user-stats/route');
    expect((await GET(statsReq())).status).toBe(401);
    expect(seen.flat()).not.toContain(B);
  });
  it('verified member: counts are their own, whatever userId is named', async () => {
    verified = A;
    const { GET } = await import('../user-stats/route');
    const body = await (await GET(statsReq())).json();
    expect(seen.flat()).toContain(A);
    expect(seen.flat()).not.toContain(B);
    expect(JSON.stringify(body)).not.toContain(B);
  });
});

describe('elemental-alchemy ask', () => {
  it('no session: 401 and nothing forwarded', async () => {
    const { POST } = await import('../elemental-alchemy/ask/route');
    expect((await POST(askReq())).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('verified member: the forwarded identity is theirs, never the body userId', async () => {
    verified = A;
    const { POST } = await import('../elemental-alchemy/ask/route');
    await POST(askReq());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const sent = String((fetchMock.mock.calls[0] as any[])[1].body);
    expect(sent).toContain(A);
    expect(sent).not.toContain(B);
    expect(String((fetchMock.mock.calls[0] as any[])[0])).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/api\/between\/chat$/);
  });
});
