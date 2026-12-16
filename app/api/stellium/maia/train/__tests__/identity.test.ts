/**
 * MAIA is trained only on a persona of the verified session's own member; a practitionerId in the request is
 * ignored and someone else's persona is not found. Fictional ids.
 * Owner id used: member id (practitioner_personas.practitioner_id -> members.id).
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/db/postgres', () => ({ query: jest.fn() }));
jest.mock('@/lib/stellium/personas', () => ({
  getPersonaById: jest.fn(), updatePersona: jest.fn(), recordTrainingSession: jest.fn(), analyzeVoicePatterns: jest.fn(),
}));
const generateSimple = jest.fn().mockResolvedValue({ text: '{"tone":"calm","insights":["fictional"]}' });
jest.mock('@/lib/consciousness/LLMProvider', () => ({ getLLMProvider: () => ({ generateSimple }) }));

import { POST } from '../route';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { getPersonaById, recordTrainingSession, updatePersona } from '@/lib/stellium/personas';

const resolve = getMemberIdFromRequest as jest.MockedFunction<typeof getMemberIdFromRequest>;
const ME = '00000000-0000-4000-8000-0000000000a1';
const OTHER = '00000000-0000-4000-8000-0000000000b2';
const MY_PERSONA = '40000000-0000-4000-8000-000000000001';
const OTHERS_PERSONA = '40000000-0000-4000-8000-000000000002';
const post = (b: unknown) => ({ json: async () => b, headers: new Headers() }) as never;

beforeEach(() => {
  jest.clearAllMocks();
  (getPersonaById as jest.Mock).mockImplementation(async (m: string, id: string) =>
    m === ME && id === MY_PERSONA ? { id, voice_patterns: {} } : null);
});

it('training naming another owner trains only the session member\'s own persona', async () => {
  resolve.mockResolvedValue(ME);
  const res = await POST(post({ practitionerId: OTHER, personaId: MY_PERSONA, trainingType: 'voice', content: 'fictional sample' }));
  expect(res.status).toBe(200);
  expect(updatePersona).toHaveBeenCalledWith(ME, MY_PERSONA, expect.anything());
  expect(recordTrainingSession).toHaveBeenCalledWith(ME, MY_PERSONA);
  expect(updatePersona).not.toHaveBeenCalledWith(OTHER, expect.anything(), expect.anything());
});

it("someone else's persona is not found: nothing is sent to the model and nothing changed", async () => {
  resolve.mockResolvedValue(ME);
  const res = await POST(post({ practitionerId: OTHER, personaId: OTHERS_PERSONA, trainingType: 'voice', content: 'fictional sample' }));
  expect(res.status).toBe(404);
  expect(generateSimple).not.toHaveBeenCalled();
  expect(updatePersona).not.toHaveBeenCalled();
  expect(recordTrainingSession).not.toHaveBeenCalled();
});

it('without a verified session nothing is trained', async () => {
  resolve.mockResolvedValue(null);
  expect((await POST(post({ practitionerId: OTHER, personaId: MY_PERSONA, trainingType: 'voice', content: 'x' }))).status).toBe(401);
  expect(getPersonaById).not.toHaveBeenCalled();
  expect(generateSimple).not.toHaveBeenCalled();
});
