/**
 * MEMORY CONSENT WIRING: the routes and modules that carry the member's past into a
 * prompt, or keep new memory, are wired to the single consent check.
 *
 * Behaviour is proven in memoryConsentEnforcement.test.ts. This pins the call sites, so
 * a later edit cannot quietly route around the check. Comments are stripped first, so
 * no pin can be satisfied by prose.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const ROOT = join(__dirname, '..', '..', '..');
const code = (rel: string) =>
  readFileSync(join(ROOT, rel), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/([;{}),])[ \t]*\/\/.*$/gm, '$1');

describe('chat routes resolve Sanctuary on the server through the consent check', () => {
  it.each([
    ['app/api/sovereign/app/maia/list/route.ts', /const isSanctuary = resolveTurnSanctuary\(/],
    ['app/api/sovereign/app/maia/route.ts', /const isSanctuary = resolveTurnSanctuary\(/],
    ['app/api/between/chat/route.ts', /const isSanctuary = resolveTurnSanctuary\(/],
  ])('%s', (rel, re) => {
    const src = code(rel);
    expect(src).toMatch(/loadMemoryConsent\(/);
    expect(src).toMatch(re);
    // Exactly one derivation: no second, device-only Sanctuary flag survives.
    expect(src.match(/const isSanctuary\s*=/g)).toHaveLength(1);
  });

  it('the resolved posture is handed on to maiaService on the sovereign routes', () => {
    for (const rel of ['app/api/sovereign/app/maia/list/route.ts', 'app/api/sovereign/app/maia/route.ts']) {
      expect(code(rel)).toMatch(/\(meta as any\)\.sanctuary = isSanctuary;/);
    }
  });
});

describe('every gated module calls the consent check', () => {
  it.each([
    // Reads: prior material into a prompt.
    ['lib/memory/stores/TurnsStore.ts', 'isRecallPermitted'],
    ['lib/memory/MemoryBundle.ts', 'isRecallPermitted'],
    ['lib/memory/RelationshipMemoryService.ts', 'isRecallPermitted'],
    ['lib/memory/MemoryOrchestrator.ts', 'isRecallPermitted'],
    ['lib/maia/memoryLoaders.ts', 'isRecallPermitted'],
    ['lib/memory/SignificantMomentsService.ts', 'isRecallPermitted'],
    ['lib/memory/MemberLiveContext.ts', 'isRecallPermitted'],
    ['lib/memory/ConsciousnessMemoryLattice.ts', 'isRecallPermitted'],
    // Writes: durable memory.
    ['lib/memory/MemoryWriteback.ts', 'isCollectionPermitted'],
    ['lib/consciousness/RelationshipAnamnesisPostgres.ts', 'isCollectionPermitted'],
    ['lib/consciousness/RelationshipAnamnesisStorage.ts', 'isCollectionPermitted'],
    ['lib/memory/RelationshipMemoryService.ts', 'isCollectionPermitted'],
    ['lib/memory/stores/BreakthroughStore.ts', 'isCollectionPermitted'],
    ['lib/memory/stores/PatternMemoryStore.ts', 'isCollectionPermitted'],
    ['lib/memory/ConsciousnessMemoryLattice.ts', 'isCollectionPermitted'],
    ['lib/consciousness/participatoryRealityHelper.ts', 'isCollectionPermitted'],
    ['lib/consciousness/relationalObserver.ts', 'isCollectionPermitted'],
    ['lib/relationships/relationshipSignalService.ts', 'isCollectionPermitted'],
  ])('%s calls %s', (rel, fn) => {
    expect(code(rel)).toMatch(new RegExp(`\\b${fn}\\(`));
  });

  it('the conversational recall preference is the same fail-closed answer', () => {
    const src = code('lib/maia/memoryLoaders.ts');
    const fn = src.slice(src.indexOf('export async function loadConversationalRecallPref'));
    expect(fn.slice(0, fn.indexOf('\n}\n'))).toMatch(/return isRecallPermitted\(userId\);/);
  });

  it('maiaService keeps an exchange as a semantic vector only with consent', () => {
    const src = code('lib/sovereign/maiaService.ts');
    const at = src.indexOf('INSERT INTO semantic_memory_vectors');
    expect(at).toBeGreaterThan(-1);
    const before = src.slice(Math.max(0, at - 2500), at);
    expect(before).toMatch(/const consentToKeep = await isCollectionPermitted\(memoryKey\);/);
    expect(before).toMatch(/if \(!consentToKeep\) \{/);
  });

  it('the consent endpoint clears the cached answer when the member changes it', () => {
    expect(code('app/api/members/recall-preferences/route.ts')).toMatch(/invalidateMemoryConsent\(memberId\)/);
  });
});
