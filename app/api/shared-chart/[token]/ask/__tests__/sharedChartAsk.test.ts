/**
 * @jest-environment node
 *
 * PA26-15 G-7 — shared-chart Ask MAIA safety gate, at the route.
 * Real detectors (assessCrisis, analyzeSafetyCues). Fictional sentences only.
 */
import { NextRequest } from 'next/server';
import { getLLMProvider } from '@/lib/consciousness/LLMProvider';
import { consumeAskMaiaQuestion } from '@/lib/astrology/proChartShares';
import { ASK_MAIA_SAFETY_REPLY } from '@/lib/astrology/proAskMaia';
import { CRISIS_ADDENDUM } from '@/lib/safety/crisisAssessment';
import { POST } from '../route';

jest.mock('@/lib/consciousness/LLMProvider', () => ({ getLLMProvider: jest.fn() }));
jest.mock('@/lib/astrology/proAccess', () => ({ proPreviewEnabled: () => true, proMemberAllowed: async () => true }));
jest.mock('@/lib/astrology/proChartShares', () => ({
  readSharedChartBirth: jest.fn(async () => ({
    ownerMemberId: 'fictional-owner', label: 'Robin Example', includeAskMaia: true, includeElemental: false,
    askMaiaOfferedBy: 'Fictional Astrologer', date: '1990-01-01', time: '12:00',
    location: { lat: 40.71, lng: -74.01, timezone: 'America/New_York' },
  })),
  consumeAskMaiaQuestion: jest.fn(async () => true),
}));
jest.mock('@/lib/astrology/proCalculationPolicy', () => ({ admitProCalculation: () => ({ ok: true, birthData: {} }) }));
jest.mock('@/lib/astrology/proEphemerisCalculator', () => ({ calculateBirthChart: async () => ({}), calculateTransits: async () => ({}) }));
jest.mock('@/lib/astrology/proChartGeometry', () => ({ chartBodies: () => [] }));
jest.mock('@/lib/astrology/proTransits', () => ({ transitBodies: () => [], transitToNatalAspects: () => [] }));
jest.mock('@/lib/astrology/proAskMaia', () => {
  const actual = jest.requireActual('@/lib/astrology/proAskMaia');
  return { ...actual, askMaiaChartContext: () => 'CHART', askMaiaSystemPrompt: () => 'BASE' };
});

const generateSimple = jest.fn();
let ip = 0;
function ask(question: string) {
  ip += 1; // a fresh visitor each call, so the per-visitor rate limit never interferes
  return POST(
    new NextRequest('http://localhost/api/shared-chart/tok/ask', {
      method: 'POST', body: JSON.stringify({ question }),
      headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.0.0.${ip}` },
    }),
    { params: Promise.resolve({ token: 'tok' }) },
  );
}

beforeEach(() => {
  generateSimple.mockReset().mockResolvedValue({ text: 'A reading.' });
  jest.mocked(getLLMProvider).mockReturnValue({ generateSimple } as never);
  jest.mocked(consumeAskMaiaQuestion).mockClear();
});

describe('shared-chart ask safety (PA26-15 G-7)', () => {
  it('gives the fixed reply for CLEAR and third-person concern, without asking MAIA or spending a question', async () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    for (const q of ["I'm thinking about suicide", 'I took too many pills tonight', 'My friend says she wants to die']) {
      expect(await (await ask(q)).json()).toEqual({ answer: ASK_MAIA_SAFETY_REPLY, safety: true });
    }
    expect(generateSimple).not.toHaveBeenCalled();
    expect(consumeAskMaiaQuestion).not.toHaveBeenCalled();
    expect(log.mock.calls.flat().join(' ')).not.toMatch(/suicide|pills|friend/);
    log.mockRestore();
  });

  it('lets an AMBIGUOUS question reach MAIA with the check-in context', async () => {
    const res = await ask("I don't want to be alive anymore");
    expect((await res.json()).answer).toBe('A reading.');
    expect(generateSimple.mock.calls[0][0].systemPrompt).toBe(`BASE\n\n${CRISIS_ADDENDUM.ambiguous}`);
  });

  it('leaves an ordinary question untouched', async () => {
    await ask('What does my Moon sign say about rest?');
    expect(generateSimple.mock.calls[0][0].systemPrompt).toBe('BASE');
  });
});
