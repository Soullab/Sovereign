/**
 * Personas are read and changed only for the verified session's own member; a practitionerId in the request is
 * ignored, and someone else's persona by id is not found. Fictional ids.
 * Owner id used: member id (practitioner_personas.practitioner_id -> members.id).
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/db/postgres', () => ({ query: jest.fn() }));
jest.mock('@/lib/stellium/personas', () => ({
  getPersona: jest.fn(), getPersonaById: jest.fn(), createPersona: jest.fn(), updatePersona: jest.fn(),
  recordTrainingSession: jest.fn(), addIndexedMaterial: jest.fn(), addBookReference: jest.fn(),
  getPersonaContext: jest.fn(), getPersonaTemplate: jest.fn(),
}));

import { GET, POST, PUT } from '../route';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import {
  addBookReference, addIndexedMaterial, createPersona, getPersona, getPersonaById, getPersonaContext,
  recordTrainingSession, updatePersona,
} from '@/lib/stellium/personas';

const resolve = getMemberIdFromRequest as jest.MockedFunction<typeof getMemberIdFromRequest>;
const ME = '00000000-0000-4000-8000-0000000000a1';
const OTHER = '00000000-0000-4000-8000-0000000000b2';
const MY_PERSONA = '40000000-0000-4000-8000-000000000001';
const OTHERS_PERSONA = '40000000-0000-4000-8000-000000000002';
const req = (qs: string) => ({ nextUrl: new URL(`http://localhost/api/stellium/personas?${qs}`), headers: new Headers() }) as never;
const body = (b: unknown) => ({ json: async () => b, headers: new Headers() }) as never;

beforeEach(() => {
  jest.clearAllMocks();
  (getPersonaById as jest.Mock).mockImplementation(async (m: string, id: string) => (m === ME && id === MY_PERSONA ? { id } : null));
  (getPersona as jest.Mock).mockResolvedValue({ id: MY_PERSONA });
  (getPersonaContext as jest.Mock).mockResolvedValue({ persona: null, systemPrompt: null });
  (createPersona as jest.Mock).mockResolvedValue({ id: 'p' });
  (updatePersona as jest.Mock).mockResolvedValue({ id: MY_PERSONA });
});

it('reading naming another owner reads only the session member', async () => {
  resolve.mockResolvedValue(ME);
  expect((await GET(req(`practitionerId=${OTHER}`))).status).toBe(200);
  await GET(req(`practitionerId=${OTHER}&context=true`));
  expect((await GET(req(`practitionerId=${OTHER}&personaId=${MY_PERSONA}`))).status).toBe(200);
  expect(getPersona).toHaveBeenCalledWith(ME);
  expect(getPersonaContext).toHaveBeenCalledWith(ME);
  expect(getPersonaById).toHaveBeenCalledWith(ME, MY_PERSONA);
  for (const fn of [getPersona, getPersonaContext, getPersonaById]) expect(fn).not.toHaveBeenCalledWith(OTHER, expect.anything());
  expect(getPersona).not.toHaveBeenCalledWith(OTHER);
});

it("someone else's persona by id is not found", async () => {
  resolve.mockResolvedValue(ME);
  expect((await GET(req(`practitionerId=${OTHER}&personaId=${OTHERS_PERSONA}`))).status).toBe(404);
});

it('creating naming another owner creates for the session member', async () => {
  resolve.mockResolvedValue(ME);
  const res = await POST(body({ practitionerId: OTHER, persona_name: 'Fictional', modality: 'astrology' }));
  expect(res.status).toBe(200);
  expect(createPersona).toHaveBeenCalledWith(ME, { persona_name: 'Fictional', modality: 'astrology' });
});

it("changing someone else's persona is not found and nothing is changed", async () => {
  resolve.mockResolvedValue(ME);
  for (const extra of [{ recordTraining: true }, { addMaterial: 'x' }, { addBook: 'x' }, { persona_name: 'x' }]) {
    expect((await PUT(body({ practitionerId: OTHER, personaId: OTHERS_PERSONA, ...extra }))).status).toBe(404);
  }
  expect(recordTrainingSession).not.toHaveBeenCalled();
  expect(addIndexedMaterial).not.toHaveBeenCalled();
  expect(addBookReference).not.toHaveBeenCalled();
  expect(updatePersona).not.toHaveBeenCalled();
});

it('the owner changes their own persona naming another owner', async () => {
  resolve.mockResolvedValue(ME);
  expect((await PUT(body({ practitionerId: OTHER, personaId: MY_PERSONA, persona_name: 'Fictional' }))).status).toBe(200);
  expect(updatePersona).toHaveBeenCalledWith(ME, MY_PERSONA, { persona_name: 'Fictional' });
  await PUT(body({ practitionerId: OTHER, personaId: MY_PERSONA, recordTraining: true }));
  expect(recordTrainingSession).toHaveBeenCalledWith(ME, MY_PERSONA);
});

it('without a verified session nothing is read or changed', async () => {
  resolve.mockResolvedValue(null);
  expect((await GET(req(`practitionerId=${OTHER}`))).status).toBe(401);
  expect((await POST(body({ practitionerId: OTHER, persona_name: 'x', modality: 'astrology' }))).status).toBe(401);
  expect((await PUT(body({ practitionerId: OTHER, personaId: MY_PERSONA, persona_name: 'x' }))).status).toBe(401);
  expect(createPersona).not.toHaveBeenCalled();
  expect(updatePersona).not.toHaveBeenCalled();
});
