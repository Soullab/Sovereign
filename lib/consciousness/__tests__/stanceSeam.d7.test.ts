/**
 * D7 — behaviour at the orchestrator seam. The primary DEEP stage goes
 * wrapper → processRequest → orchestrateResponse → buildSynthesisInput. These tests run that
 * chain and read what the synthesis model is handed, so a dropped field fails here.
 */
import { consciousnessWrapper } from '../consciousness-layer-wrapper';
import { consciousnessOrchestrator } from '../../orchestration/consciousness-orchestrator';

const STANCE = 'D7-STANCE-MARKER receive this person as they are';

const context = (extra: Record<string, unknown> = {}) => ({
  sessionId: 's', userId: 'u', conversationHistory: [], currentDepth: 'medium' as const,
  elementalResonance: [], observerLevel: 3, temporalWindow: 'present' as const, ...extra,
});

describe('D7 relational stance reaches the primary DEEP synthesis', () => {
  const orchestrator = consciousnessOrchestrator as any;
  let synthesisInputs: string[];

  beforeEach(() => {
    synthesisInputs = [];
    jest.spyOn(console, 'log').mockImplementation(() => {});
    orchestrator.systems.activated = true;
    orchestrator.systems.aiBridge = {
      generateEnhancedSynthesis: jest.fn(async (_layers: unknown, input: string) => {
        synthesisInputs.push(input);
        return new Map();
      }),
    };
    for (const stage of ['assessSpiralState', 'witness', 'recallMemories', 'retrieveKnowledge',
      'analyzePsychologically', 'processElementally', 'applySpiralQuest']) {
      jest.spyOn(orchestrator, stage).mockResolvedValue({});
    }
    // No test here may reach a real model.
    jest.spyOn((consciousnessWrapper as any).aiBridge, 'generateLayerWisdom').mockResolvedValue('ok');
    jest.spyOn(orchestrator, 'calculateObserverCoherence').mockReturnValue(0);
    jest.spyOn(orchestrator, 'selectEnhancementLayers').mockReturnValue([]);
  });

  afterEach(() => jest.restoreAllMocks());

  it.each([
    ['observer path', 'hello', {}],
    ['meta path', 'are you aware of your own awareness?', {}],
  ])('%s hands the stance to the synthesis model', async (_name, input, extra) => {
    jest.spyOn(consciousnessWrapper as any, 'fallbackGeneration').mockResolvedValue('fallback');
    // Later orchestrator stages are not under test; only what synthesis was handed is.
    await consciousnessWrapper
      .processConsciousnessEvolution(input, context({ relationalStanceAddendum: STANCE, ...extra }))
      .catch(() => {});
    expect(synthesisInputs).toHaveLength(1);
    expect(synthesisInputs[0]).toContain(STANCE);
  });

  it('temporal path (meta flag without a trigger) puts the stance in the model prompts', async () => {
    const prompts: string[] = [];
    jest.spyOn((consciousnessWrapper as any).aiBridge, 'generateLayerWisdom')
      .mockImplementation(async (_layer: unknown, prompt: unknown) => {
        prompts.push(String(prompt));
        return 'ok';
      });
    await consciousnessWrapper.processConsciousnessEvolution(
      'hello', context({ relationalStanceAddendum: STANCE, metaAwareness: true }));
    expect(prompts.length).toBeGreaterThan(0);
    for (const prompt of prompts) expect(prompt).toContain(STANCE);
  });

  it('adds no stance when none is passed (Sanctuary)', async () => {
    jest.spyOn(consciousnessWrapper as any, 'fallbackGeneration').mockResolvedValue('fallback');
    await consciousnessWrapper.processConsciousnessEvolution('hello', context()).catch(() => {});
    expect(synthesisInputs).toHaveLength(1);
    expect(synthesisInputs[0]).not.toContain('Relational stance');
  });

  // The reply itself, not only the model's input: the level maiaService passes must end in
  // model-written text, never the orchestrator's placeholder.
  it('the DEEP level maiaService passes yields a model-written reply', async () => {
    const source = require('fs').readFileSync(
      require('path').join(process.cwd(), 'lib/sovereign/maiaService.ts'), 'utf8') as string;
    const block = source.slice(source.indexOf('const consciousnessContext: ConsciousnessContext'));
    const level = Number(block.match(/^\s*observerLevel: (\d+),/m)![1]);
    jest.spyOn((consciousnessWrapper as any).aiBridge, 'generateLayerWisdom')
      .mockResolvedValue('MODEL REPLY');
    const result = await consciousnessWrapper.processConsciousnessEvolution(
      'take me deeper', context({ observerLevel: level }));
    expect(result.response).toBe('MODEL REPLY');
  });
});
