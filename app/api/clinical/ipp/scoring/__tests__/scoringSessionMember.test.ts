/**
 * IPP scoring (#1819): the member comes from the verified session, never from
 * the request body. Without a session the route answers 401.
 */
let sessionMember: string | null = null;
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: async () => sessionMember }));

import { POST } from '@/app/api/clinical/ipp/scoring/route';

const post = (body: unknown) =>
  new Request('http://test.local/api/clinical/ipp/scoring', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  }) as never;

// Role lookups: only the session member holds a clinical role.
const fetchSpy = jest.fn(async (url: string) => {
  const roles = String(url).includes('session-clinician') ? ['ipp_practitioner'] : ['consumer'];
  return new Response(JSON.stringify({ roles }), { status: 200 });
});

beforeEach(() => {
  sessionMember = null;
  fetchSpy.mockClear();
  (globalThis as { fetch: unknown }).fetch = fetchSpy;
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

const roleLookups = () => fetchSpy.mock.calls.map((c) => String((c as unknown[])[0]));

describe('POST /api/clinical/ipp/scoring identity', () => {
  it.each([[{}], [{ userId: 'session-clinician' }]])('no session: 401 whatever the body says (%p)', async (extra) => {
    const res = await POST(post({ assessmentId: 'a1', responses: [], ...extra }));
    expect(res.status).toBe(401);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('a body userId is ignored: roles are looked up for the session member', async () => {
    sessionMember = 'session-member-plain';
    const res = await POST(post({ userId: 'session-clinician', assessmentId: 'a1', responses: [] }));
    expect(res.status).toBe(403);
    expect(roleLookups().every((u) => u.includes('session-member-plain'))).toBe(true);
    expect(roleLookups().some((u) => u.includes('session-clinician'))).toBe(false);
  });

  it('the session member\'s own role decides access', async () => {
    sessionMember = 'session-clinician';
    const res = await POST(post({ userId: 'someone-else', assessmentId: 'a1', responses: [] }));
    expect(res.status).not.toBe(401);
    expect(res.status).not.toBe(403);
    expect(roleLookups().some((u) => u.includes('someone-else'))).toBe(false);
  });
});
