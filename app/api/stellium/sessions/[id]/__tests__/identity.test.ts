/**
 * A session is read, changed or cancelled only by its own member (the verified session's); a practitionerId in the
 * request is ignored and someone else's session answers as not found. Fictional ids.
 * Owner id used: member id (practitioner_sessions.practitioner_id -> members.id).
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/db/postgres', () => ({ query: jest.fn() }));
jest.mock('@/lib/stellium/sessions', () => ({
  getSession: jest.fn(), updateSession: jest.fn(), cancelSession: jest.fn(), storeMaiaPrep: jest.fn(),
  getSessionContext: jest.fn(), markFollowUpSent: jest.fn(), getClientJourney: jest.fn(),
}));

import { DELETE, GET, PUT } from '../route';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { cancelSession, getClientJourney, getSession, getSessionContext, markFollowUpSent, storeMaiaPrep, updateSession } from '@/lib/stellium/sessions';

const resolve = getMemberIdFromRequest as jest.MockedFunction<typeof getMemberIdFromRequest>;
const ME = '00000000-0000-4000-8000-0000000000a1';
const OTHER = '00000000-0000-4000-8000-0000000000b2';
const MY_SESSION = '30000000-0000-4000-8000-000000000001';
const OTHERS_SESSION = '30000000-0000-4000-8000-000000000002';
const req = (qs = '') => ({ nextUrl: new URL(`http://localhost/api/stellium/sessions/x?${qs}`), headers: new Headers() }) as never;
const putReq = (body: unknown) => ({ json: async () => body, headers: new Headers() }) as never;
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  jest.clearAllMocks();
  // The library answers only for the member that owns the session.
  (getSession as jest.Mock).mockImplementation(async (m: string, id: string) => (m === ME && id === MY_SESSION ? { id, client_id: 'c1' } : null));
  (getSessionContext as jest.Mock).mockResolvedValue({ session: { id: MY_SESSION } });
  (updateSession as jest.Mock).mockImplementation(async (m: string, id: string) => (m === ME && id === MY_SESSION ? { id } : null));
  (cancelSession as jest.Mock).mockImplementation(async (m: string, id: string) => m === ME && id === MY_SESSION);
});

it('reading naming another owner reads only the session member', async () => {
  resolve.mockResolvedValue(ME);
  expect((await GET(req(`practitionerId=${OTHER}`), ctx(MY_SESSION))).status).toBe(200);
  await GET(req(`practitionerId=${OTHER}&context=true`), ctx(MY_SESSION));
  await GET(req(`practitionerId=${OTHER}&journey=true`), ctx(MY_SESSION));
  expect(getSession).toHaveBeenCalledWith(ME, MY_SESSION);
  expect(getSession).not.toHaveBeenCalledWith(OTHER, expect.anything());
  expect(getSessionContext).toHaveBeenCalledWith(ME, MY_SESSION);
  expect(getClientJourney).toHaveBeenCalledWith(ME, 'c1');
});

it("someone else's session by id is not found, with nothing read beyond it", async () => {
  resolve.mockResolvedValue(ME);
  expect((await GET(req(`practitionerId=${OTHER}&context=true`), ctx(OTHERS_SESSION))).status).toBe(404);
  expect(getSessionContext).not.toHaveBeenCalled();
});

it("changing naming another owner changes only the member's own session; someone else's is not found and untouched", async () => {
  resolve.mockResolvedValue(ME);
  expect((await PUT(putReq({ practitionerId: OTHER, session_notes: 'fictional' }), ctx(MY_SESSION))).status).toBe(200);
  expect(updateSession).toHaveBeenCalledWith(ME, MY_SESSION, { session_notes: 'fictional' });
  expect((await PUT(putReq({ practitionerId: OTHER, session_notes: 'fictional' }), ctx(OTHERS_SESSION))).status).toBe(404);
  expect((await PUT(putReq({ practitionerId: OTHER, maiaPrep: { summary: 'x' } }), ctx(OTHERS_SESSION))).status).toBe(404);
  expect((await PUT(putReq({ practitionerId: OTHER, markFollowUpSent: true }), ctx(OTHERS_SESSION))).status).toBe(404);
  expect(updateSession).toHaveBeenCalledTimes(1);
  expect(storeMaiaPrep).not.toHaveBeenCalled();
  expect(markFollowUpSent).not.toHaveBeenCalled();
});

it('cancelling naming another owner cancels only within the session member', async () => {
  resolve.mockResolvedValue(ME);
  expect((await DELETE(req(`practitionerId=${OTHER}`), ctx(MY_SESSION))).status).toBe(200);
  expect(cancelSession).toHaveBeenCalledWith(ME, MY_SESSION, undefined);
  expect((await DELETE(req(`practitionerId=${OTHER}`), ctx(OTHERS_SESSION))).status).toBe(404);
  expect(cancelSession).not.toHaveBeenCalledWith(OTHER, expect.anything(), expect.anything());
});

it('without a verified session nothing is read or changed', async () => {
  resolve.mockResolvedValue(null);
  expect((await GET(req(`practitionerId=${OTHER}`), ctx(MY_SESSION))).status).toBe(401);
  expect((await PUT(putReq({ practitionerId: OTHER, session_notes: 'x' }), ctx(MY_SESSION))).status).toBe(401);
  expect((await DELETE(req(`practitionerId=${OTHER}`), ctx(MY_SESSION))).status).toBe(401);
  expect(getSession).not.toHaveBeenCalled();
  expect(updateSession).not.toHaveBeenCalled();
  expect(cancelSession).not.toHaveBeenCalled();
});
