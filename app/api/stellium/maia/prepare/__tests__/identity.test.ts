/**
 * MAIA prepares only for a session of the verified session's own member; a practitionerId in the request is ignored
 * and someone else's session is not found. Fictional ids.
 * Owner id used: member id (practitioner_sessions / practitioner_personas -> members.id).
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/db/postgres', () => ({ query: jest.fn() }));
jest.mock('@/lib/stellium/sessions', () => ({ getSessionContext: jest.fn(), storeMaiaPrep: jest.fn() }));
jest.mock('@/lib/stellium/personas', () => ({ getPersonaContext: jest.fn().mockResolvedValue({ persona: null, systemPrompt: null }), generatePersonaPrompt: jest.fn() }));
jest.mock('@/lib/stellium/clients', () => ({ resolveClientDisplayName: jest.fn().mockReturnValue('Fictional') }));
const generateSimple = jest.fn().mockResolvedValue({ text: 'Fictional preparation.' });
jest.mock('@/lib/consciousness/LLMProvider', () => ({ getLLMProvider: () => ({ generateSimple }) }));

import { POST } from '../route';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { getSessionContext, storeMaiaPrep } from '@/lib/stellium/sessions';
import { getPersonaContext } from '@/lib/stellium/personas';

const resolve = getMemberIdFromRequest as jest.MockedFunction<typeof getMemberIdFromRequest>;
const ME = '00000000-0000-4000-8000-0000000000a1';
const OTHER = '00000000-0000-4000-8000-0000000000b2';
const MY_SESSION = '30000000-0000-4000-8000-000000000001';
const OTHERS_SESSION = '30000000-0000-4000-8000-000000000002';
const post = (b: unknown) => ({ json: async () => b, headers: new Headers() }) as never;
const ctxFor = { session: { session_type: 'natal_reading', client: {}, duration_minutes: 60 }, client_history: { total_sessions: 1, recurring_themes: [], recent_sessions: [] } };

beforeEach(() => {
  jest.clearAllMocks();
  (getSessionContext as jest.Mock).mockImplementation(async (m: string, id: string) =>
    m === ME && id === MY_SESSION ? ctxFor : { session: null, client_history: { total_sessions: 0, recent_sessions: [], recurring_themes: [] } });
});

it("preparing naming another owner prepares only the session member's own session", async () => {
  resolve.mockResolvedValue(ME);
  expect((await POST(post({ practitionerId: OTHER, sessionId: MY_SESSION }))).status).toBe(200);
  expect(getSessionContext).toHaveBeenCalledWith(ME, MY_SESSION);
  expect(getPersonaContext).toHaveBeenCalledWith(ME);
  expect(storeMaiaPrep).toHaveBeenCalledWith(ME, MY_SESSION, expect.anything());
  expect(getSessionContext).not.toHaveBeenCalledWith(OTHER, expect.anything());
  expect(storeMaiaPrep).not.toHaveBeenCalledWith(OTHER, expect.anything(), expect.anything());
});

it("someone else's session is not found: nothing is read for the model and nothing stored", async () => {
  resolve.mockResolvedValue(ME);
  expect((await POST(post({ practitionerId: OTHER, sessionId: OTHERS_SESSION }))).status).toBe(404);
  expect(generateSimple).not.toHaveBeenCalled();
  expect(storeMaiaPrep).not.toHaveBeenCalled();
});

it('without a verified session nothing is prepared', async () => {
  resolve.mockResolvedValue(null);
  expect((await POST(post({ practitionerId: OTHER, sessionId: MY_SESSION }))).status).toBe(401);
  expect(getSessionContext).not.toHaveBeenCalled();
  expect(generateSimple).not.toHaveBeenCalled();
});
