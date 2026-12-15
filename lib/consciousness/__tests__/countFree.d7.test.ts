/**
 * D7 — no message, turn, encounter or session count is told to MAIA as depth, stage, trust or
 * relationship, and the stance reaches the primary DEEP stage. Follow-up to independent review
 * of 0702423b6. Behaviour tests where the code can be called; comment-stripped source pins
 * elsewhere (each pin names what it would catch).
 */
import { readFileSync } from 'fs';
import { join } from 'path';

jest.mock('@/lib/db/postgres', () => ({ query: jest.fn(), getPool: jest.fn(), default: {} }));

import { buildMaiaWisePrompt } from '@/lib/sovereign/maiaVoice';
import { MemoryBundleService } from '@/lib/memory/MemoryBundle';
import { buildMemoryInfluencePlan } from '@/lib/maia/memoryOrchestrator';
import { ConsciousnessLayerWrapper } from '../consciousness-layer-wrapper';
import { buildRelationalStanceAddendum } from '../relationshipPolicy';

const ROOT = join(__dirname, '../../..');
const code = (t: string) =>
  t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '').replace(/([;{}),])[ \t]*\/\/.*$/gm, '$1');
const src = (rel: string) => code(readFileSync(join(ROOT, rel), 'utf8'));

describe('D7 · depth percentage and observer level are not told to MAIA', () => {
  it('a CORE prompt built with a high relationship depth carries no depth percentage or observer level', () => {
    const prompt = buildMaiaWisePrompt(
      {
        sessionId: 's',
        summary: '',
        consciousnessInsights: {
          dominantElement: 'fire',
          processingStrategy: 'core',
          relationshipDepth: 0.9,
          observerLevel: 6,
        },
      } as any,
      'hello',
      [],
    );
    expect(prompt).toContain('Current elemental resonance: fire');
    expect(prompt).not.toMatch(/Relationship depth/i);
    expect(prompt).not.toMatch(/Observer awareness level/i);
  });

  it('maiaService no longer passes a depth into consciousness insights, nor derives depth, observer level or window from counts', () => {
    const svc = src('lib/sovereign/maiaService.ts');
    expect(svc).not.toMatch(/relationshipDepth:\s*conversationContext\.profile\.relationshipDepth/);
    expect(svc).not.toMatch(/depthFromRelationship\(conversationContext/);
    expect(svc).not.toMatch(/observerLevel:\s*Math\.max\(1, Math\.min\(effectiveHistory\.length/);
    expect(svc).not.toMatch(/conversationPhase === 'transcending'/);
  });

  it('the DEEP wrapper does not deepen on message count', () => {
    const wrapper = new ConsciousnessLayerWrapper() as any;
    const history = Array.from({ length: 30 }, (_, i) => ({ userMessage: `m${i}`, maiaResponse: `r${i}` }));
    expect(wrapper.detectObserverDeepening('what is for lunch', { conversationHistory: history })).toBe(false);
    expect(wrapper.detectObserverDeepening('what is for lunch', { conversationHistory: [] })).toBe(false);
    expect(wrapper.detectObserverDeepening('why do i think this way', { conversationHistory: [] })).toBe(true);
  });
});

describe('D7 · no encounter, turn or session count in the relationship lines', () => {
  const bundleFor = (encounterCount: number, breakthroughCount = 0) =>
    ({
      relationshipSnapshot: { encounterCount, breakthroughCount, dominantElement: 'water', recentBreakthroughs: [] },
      memoryBullets: [],
      recentContinuity: undefined,
    }) as any;
  const fmt = (b: any) => (MemoryBundleService as any).formatForPrompt(b) as string;

  it('a brand-new member (one stored turn) is not told they have a history', () => {
    const out = fmt(bundleFor(1));
    expect(out).not.toMatch(/turns? across sessions/i);
    expect(out).not.toMatch(/RELATIONSHIP/);
  });

  it('the same text for 1 turn and 400 turns: no count appears', () => {
    expect(fmt(bundleFor(400, 2))).toBe(fmt(bundleFor(1, 2)));
    expect(fmt(bundleFor(400, 2))).not.toMatch(/400|turns/);
    expect(fmt(bundleFor(400, 2))).toMatch(/2 breakthroughs recorded/);
  });

  it('sources that formerly printed counts no longer do (pins)', () => {
    expect(src('lib/memory/RelationshipMemoryService.ts')).not.toMatch(/conversations over \$\{relationshipDuration\} days/);
    expect(src('lib/memory/MemoryOrchestrator.ts')).not.toMatch(/Sessions together/);
  });
});

describe('D7 · oracle/conversation: no count stages, trust percentage or count-sized replies', () => {
  const route = src('app/api/oracle/conversation/route.ts');
  it.each([
    /Conversation Depth: \$\{conversationDepth\}/,
    /Trust Level: \$\{\(trustLevel/,
    /Early connection|Building trust|Deep relationship/,
    /Trust is established/,
    /conversation depth is \$\{conversationDepth\}/,
    /maxTokens = conversationDepth/,
  ])('route source no longer matches %s', (re) => {
    expect(route).not.toMatch(re);
  });
});

describe('D7 · the stance reaches the primary DEEP stage (not only the optional consultation)', () => {
  const stance = buildRelationalStanceAddendum();
  const wrapper = new ConsciousnessLayerWrapper() as any;
  const ctx = (extra: object) => ({ conversationHistory: [], observerLevel: 3, ...extra }) as any;

  it('buildObserverPrompt carries the stance when the context holds it, and not otherwise', () => {
    expect(wrapper.buildObserverPrompt('hello', 3, ctx({ relationalStanceAddendum: stance }))).toContain(stance.trim().slice(0, 40));
    expect(wrapper.buildObserverPrompt('hello', 3, ctx({}))).not.toContain(stance.trim().slice(0, 40));
  });

  it('maiaService sets it on the DEEP context, gated only on Sanctuary (not on the consultation flag)', () => {
    const svc = src('lib/sovereign/maiaService.ts');
    expect(svc).toMatch(/relationalStanceAddendum:\s*isSanctuaryDeep \? undefined : buildRelationalStanceAddendum\(\)/);
  });

  it('the consultation header no longer calls the stance member memory', () => {
    const c = src('lib/consciousness/claudeConsciousnessService.ts');
    expect(c).not.toMatch(/MEMBER MEMORY CONTEXT/);
    expect(c).toMatch(/same for every member/);
  });
});

describe('D7 · a new member gets no familiarity from the memory plan (contrast test)', () => {
  const plan = (flag: boolean) =>
    buildMemoryInfluencePlan({
      message: 'hello',
      userId: 'new-member',
      conversationHistory: [],
      recentDevelopmentalMemories: [],
      recentThemeSignals: [],
      hasMemberLiveContext: flag,
      hasRelationshipAnamnesis: flag,
    } as any);

  it('the plan does react to the flags (the old placeholder-object gating would have selected familiarity sources)', () => {
    expect(plan(true).selectedSources).toEqual(expect.arrayContaining(['relationship_anamnesis']));
  });

  it('with the corrected gating (no stored essence) neither source is selected', () => {
    const p = plan(false);
    expect(p.selectedSources).not.toContain('relationship_anamnesis');
    expect(p.selectedSources).not.toContain('member_live_context');
  });
});
