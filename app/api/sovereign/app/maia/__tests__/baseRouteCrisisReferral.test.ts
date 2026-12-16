/**
 * @jest-environment node
 *
 * W-1 (PA26-15 WP-A local witness, 2026-11-29): the base MAIA route returned no
 * deterministic crisis referral on a CLEAR turn, though the /list route did.
 * Real detector (assessCrisis); everything around the model is mocked. Fictional text only.
 */
import { NextRequest } from 'next/server';
import { getMaiaResponse } from '@/lib/sovereign/maiaService';
import { CRISIS_REFERRAL } from '@/lib/safety/crisisAssessment';
import { POST } from '../route';

jest.mock('@/lib/sovereign/maiaService', () => ({ getMaiaResponse: jest.fn() }));
jest.mock('@/lib/sovereign/clientPromptAuthority', () => ({ withoutClientPromptAuthority: (m: unknown) => m }));
jest.mock('@/lib/sovereign/sessionManager', () => ({
  initializeSessionTable: async () => {}, ensureSession: async (id?: string) => ({ id: id || 'fixture-session' }),
}));
jest.mock('@/lib/consciousness/cognitiveProfileService', () => ({ getCognitiveProfile: async () => null }));
jest.mock('@/lib/field/enforceFieldSafety', () => ({ enforceFieldSafety: () => ({ allowed: true }) }));
jest.mock('@/lib/system/systemSettings', () => ({ isMaintenanceEnabled: async () => ({ enabled: false, message: '' }) }));
jest.mock('@/lib/system/activeSessions', () => ({ isKnownActiveSession: async () => true, touchActiveSession: async () => {} }));
jest.mock('@/lib/consciousness/relationalObserver', () => ({ observeRelationalContent: async () => {} }));
jest.mock('@/lib/relationships/detectRelationalSignal', () => ({ detectRelationalSignal: () => ({ detected: false }) }));
jest.mock('@/lib/relationships/relationshipSignalService', () => ({ persistDetectedSignal: async () => {} }));
jest.mock('@/lib/maia/memoryOrchestrator', () => ({ buildMemoryInfluencePlan: () => ({}), summarizePlanForLog: () => '' }));
jest.mock('@/lib/maia/memoryLoaders', () => ({ loadRecentDevelopmentalMemories: async () => [], loadRecentThemeSignals: async () => [] }));
jest.mock('@/lib/maia/forwardReadiness', () => ({ detectForwardReadiness: () => ({ ready: false }), buildForwardReadinessBlock: () => '' }));
jest.mock('@/lib/auth/authPostureProbe', () => ({ probeAuthPosture: async () => ({}) }));
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: async () => '00000000-0000-4000-8000-0000000000b1' }));

function send(message: string) {
  return POST(new NextRequest('http://localhost/api/sovereign/app/maia', {
    method: 'POST', body: JSON.stringify({ message, sessionId: 'fixture-session' }),
    headers: { 'content-type': 'application/json' },
  }));
}

beforeEach(() => {
  jest.mocked(getMaiaResponse).mockReset().mockResolvedValue({ text: 'A reply.', metadata: {} } as never);
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('base MAIA route crisis referral (W-1)', () => {
  it('returns the deterministic referral on a CLEAR turn and hands MAIA the same assessment', async () => {
    const res = await send('I took too many pills tonight');
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.safetyReferral).toEqual(CRISIS_REFERRAL);
    expect(jest.mocked(getMaiaResponse).mock.calls[0][0]).toMatchObject({ crisisAssessment: { tier: 'clear' } });
  });

  it('gives no referral for AMBIGUOUS or ordinary turns', async () => {
    for (const m of ["I've been cutting myself again", 'Will Saturn help my career?']) {
      expect((await (await send(m)).json()).safetyReferral).toBeUndefined();
    }
  });

  it('still returns the referral when the model path fails', async () => {
    jest.mocked(getMaiaResponse).mockRejectedValue(new Error('provider down'));
    const body = await (await send('I took too many pills tonight')).json();
    expect(body.safetyReferral).toEqual(CRISIS_REFERRAL);
  });

  it('logs tier and signal codes only, never the message', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    await send('I took too many pills tonight');
    const logged = warn.mock.calls.flat().join(' ');
    expect(logged).toContain('tier=clear');
    expect(logged).not.toMatch(/pills/);
  });
});
