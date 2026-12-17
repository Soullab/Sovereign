/**
 * MAIA generates and saves content only for the verified session's own member; a practitionerId in the request is
 * ignored. Fictional ids.
 * Owner id used: member id (practitioner_personas, email_templates, social_content -> members.id).
 */
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn() }));
jest.mock('@/lib/db/postgres', () => ({ query: jest.fn(), queryOne: jest.fn() }));
jest.mock('@/lib/stellium/marketing', () => ({ createEmailTemplate: jest.fn(), createSocialContent: jest.fn() }));
const generateSimple = jest.fn().mockResolvedValue({ text: 'CONTENT: Fictional words\nHASHTAGS: #fictional' });
jest.mock('@/lib/consciousness/LLMProvider', () => ({ getLLMProvider: () => ({ generateSimple }) }));

import { POST } from '../route';
import { getMemberIdFromRequest } from '@/lib/auth/getMemberFromRequest';
import { queryOne } from '@/lib/db/postgres';
import { createSocialContent } from '@/lib/stellium/marketing';

const resolve = getMemberIdFromRequest as jest.MockedFunction<typeof getMemberIdFromRequest>;
const qo = queryOne as jest.MockedFunction<typeof queryOne>;
const ME = '00000000-0000-4000-8000-0000000000a1';
const OTHER = '00000000-0000-4000-8000-0000000000b2';
const post = (b: unknown) => ({ json: async () => b, headers: new Headers() }) as never;

beforeEach(() => {
  jest.clearAllMocks();
  // Only the session member has a persona.
  qo.mockImplementation((async (_sql: string, params?: unknown[]) =>
    params?.[0] === ME ? { persona_name: 'Fictional', modality: 'astrology', voice_patterns: {}, framework: {}, boundaries: {} } : null) as never);
});

it("generating naming another owner uses only the session member's persona and saves under the session member", async () => {
  resolve.mockResolvedValue(ME);
  const res = await POST(post({ practitionerId: OTHER, type: 'social', platform: 'instagram', save: true }));
  expect(res.status).toBe(200);
  expect(qo.mock.calls[0][1]).toEqual([ME]);
  expect(createSocialContent).toHaveBeenCalledTimes(1);
  expect((createSocialContent as jest.Mock).mock.calls[0][0]).toBe(ME);
});

it("another owner's persona is never reached", async () => {
  resolve.mockResolvedValue(ME);
  await POST(post({ practitionerId: OTHER, type: 'social' }));
  expect(qo.mock.calls.every(([, params]) => (params as unknown[])[0] !== OTHER)).toBe(true);
});

it('without a verified session nothing is generated or saved', async () => {
  resolve.mockResolvedValue(null);
  expect((await POST(post({ practitionerId: OTHER, type: 'social', save: true }))).status).toBe(401);
  expect(qo).not.toHaveBeenCalled();
  expect(generateSimple).not.toHaveBeenCalled();
  expect(createSocialContent).not.toHaveBeenCalled();
});
