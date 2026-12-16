/**
 * One member's generated reply must never be served to another member.
 *
 * Drives the real DEEP local stage (consciousnessWrapper → AIIntelligenceBridge
 * → whatever sits between them and the model). Only the local models and the
 * unrelated orchestrator are stubbed. Members and their words are fictional.
 */

// The stub model repeats the member's marker words, the way a real reply
// reflects what was said to it.
const MARKERS = ['ORCHID-LANTERN', 'COPPER-HERON'];
const modelCalls: string[] = [];

jest.mock('../../ai/multiEngineOrchestrator', () => ({
  generateWithMultipleEngines: jest.fn(async ({ userInput }: { userInput: string }) => {
    modelCalls.push(userInput);
    const seen = MARKERS.filter((m) => userInput.includes(m)).join(' ');
    const reply = `I hear you speaking about ${seen}.`;
    return {
      primaryResponse: reply,
      consensus: reply,
      confidence: 0.9,
      engineResponses: new Map([['stub', reply]]),
    };
  }),
}));
jest.mock('../../ai/modelService', () => ({ generateText: jest.fn() }));
jest.mock('../../orchestration/consciousness-orchestrator', () => ({
  consciousnessOrchestrator: { processRequest: jest.fn() },
}));

import { consciousnessWrapper, type ConsciousnessContext } from '../../consciousness/consciousness-layer-wrapper';
import { AIIntelligenceBridge } from '../ai-intelligence-bridge';

const contextFor = (member: string): ConsciousnessContext => ({
  sessionId: `session-${member}`,
  userId: `member-${member}`,
  conversationHistory: [],
  currentDepth: 'surface' as ConsciousnessContext['currentDepth'],
  elementalResonance: {} as ConsciousnessContext['elementalResonance'],
  observerLevel: 1,
  temporalWindow: 'present',
  metaAwareness: false,
});

// Ordinary wording picks the temporal window: "now" → present, "always" → eternal.
const FIRST = 'Right now my marriage is ending, ORCHID-LANTERN, and I have told nobody';
const SECOND = 'Why do I always end up alone in the evenings, COPPER-HERON';

beforeAll(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  global.fetch = jest.fn(async () => ({ ok: false })) as unknown as typeof fetch;
});

it('nothing from one member\'s turn reaches the models or the reply of another', async () => {
  const first = await consciousnessWrapper.processConsciousnessEvolution(FIRST, contextFor('a'));
  expect(first.response).toContain('ORCHID-LANTERN');

  modelCalls.length = 0;
  const second = await consciousnessWrapper.processConsciousnessEvolution(SECOND, contextFor('b'));

  expect(modelCalls.filter((p) => p.includes('ORCHID-LANTERN'))).toEqual([]);
  expect(second.response).not.toContain('ORCHID-LANTERN');
  expect(second.response).toContain('COPPER-HERON');
});

it('a layer never hands one member the text generated for another', async () => {
  const bridge = new AIIntelligenceBridge();
  // "help" is one of the words that made an entry eligible for reuse.
  await bridge.generateLayerWisdom('earth', 'I need help, ORCHID-LANTERN, my marriage is ending');
  const other = await bridge.generateLayerWisdom('earth', 'I need help, COPPER-HERON, my garden is dying');
  expect(other).not.toContain('ORCHID-LANTERN');
});

it('nothing said is kept for reuse: an identical repeat asks the model again', async () => {
  // A Sanctuary turn reaches this layer with no marker of its own (neither the
  // context nor the bridge carries one), so the only safe rule is to keep nothing.
  const bridge = new AIIntelligenceBridge();
  for (const layer of ['consciousness', 'water', 'fire', 'earth', 'air', 'aether', 'shadow', 'anamnesis', 'witnessing']) {
    modelCalls.length = 0;
    await bridge.generateLayerWisdom(layer, FIRST);
    await bridge.generateLayerWisdom(layer, FIRST);
    expect({ layer, calls: modelCalls.length }).toEqual({ layer, calls: 2 });
  }
});
