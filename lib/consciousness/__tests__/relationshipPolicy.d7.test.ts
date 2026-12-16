/**
 * D7 — payment never selects MAIA's relational depth.
 *
 * Canon: docs/canon/MAIA_SANCTUARY_ECONOMY.md ("No one pays to be known. No one pays for depth.
 * No one gets a lesser MAIA."). Founder direction 2026-12-14: relational attunement, not
 * relational ranking; equal relational potential from the first meeting; depth responds to the
 * encounter, never to the account, a visit count or disclosure.
 *
 * Before D7, relationshipPolicy read members.tier / roles / override and mapped them to
 * touch / continuity / stewardship, and told free members "do not imply continuity" and
 * "writeBack=false" even when their memory was loaded.
 *
 * What is and is not proven here: account independence is proven structurally — the policy
 * module imports nothing (comment-stripped source pin), so no member attribute can reach its
 * text. Mock-based 'never consulted' checks were removed as vacuous (independent review
 * 2026-12-14). Delivery to the model is proven in relationalStance.prompt.d7.test.ts:
 * maiaService adds the stance itself on every prompt path; the route's own
 * relationshipModeAddendum is not copied into maiaService's context and is redundant.
 *
 * Why these tests are structural: the route handler cannot run without its full runtime, so tier
 * and role independence is proven by construction — the policy module imports nothing and its
 * builder takes no input, so no member attribute can reach the text — and the route call site is
 * pinned in comment-stripped source (same method as the Sanctuary boundary test).
 */
const mockQuery = jest.fn();
jest.mock('@/lib/db/postgres', () => ({ query: (...a: unknown[]) => mockQuery(...a) }));
jest.mock('@/lib/memory/ConsciousnessMemoryLattice', () => ({ lattice: {} }));

import { readFileSync } from 'fs';
import { join } from 'path';

import { buildRelationalStanceAddendum, buildRelationshipAddendumForUser } from '../relationshipPolicy';
import { loadRelationshipMemory, formatRelationshipMemoryForPrompt } from '@/lib/memory/RelationshipMemoryService';

const POLICY_SRC = readFileSync(join(__dirname, '..', 'relationshipPolicy.ts'), 'utf8');
const ROUTE_SRC = readFileSync(join(__dirname, '../../..', 'app/api/between/chat/route.ts'), 'utf8');

/** Strip comments so no pin can be satisfied by prose. */
const code = (t: string) =>
  t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '').replace(/([;{}),])[ \t]*\/\/.*$/gm, '$1');

const MEMBER_A = '11111111-1111-4111-8111-111111111111';
const MEMBER_B = '22222222-2222-4222-8222-222222222222';

describe('D7 · no account attribute can reach the stance (structural)', () => {
  const policy = code(POLICY_SRC);

  it('the policy module imports nothing (no database, auth, tier or memory module)', () => {
    expect(policy).not.toMatch(/\bimport\s*\(/);
    expect(policy).not.toMatch(/^\s*import\s/m);
    expect(policy).not.toMatch(/\brequire\s*\(/);
  });

  it('the policy module names no tier, role, override or members table', () => {
    expect(policy).not.toMatch(/\btier\b/i);
    expect(policy).not.toMatch(/\broles?\b/);
    expect(policy).not.toMatch(/override/i);
    expect(policy).not.toMatch(/FROM\s+members/i);
  });


});

describe('D7 · route call site (comment-stripped source pins)', () => {
  const route = code(ROUTE_SRC);

  it('is reached only outside Sanctuary, with the member id as its only argument', () => {
    const calls = route.match(/buildRelationshipAddendumForUser\([^)]*\)/g) ?? [];
    expect(calls).toEqual(['buildRelationshipAddendumForUser(effectiveUserId)']);
    expect(route).toMatch(/isSanctuary\s*\?\s*null\s*:\s*await buildRelationshipAddendumForUser\(effectiveUserId\)/);
  });

  it('the route assigns it once, from the builder only (route-local; maiaService delivers the stance itself)', () => {
    expect(route.match(/\brelationshipModeAddendum\s*=/g)).toHaveLength(1);
    expect(route).toMatch(/const relationshipModeAddendum = relationshipResult\?\.addendum \?\? null;/);
    expect(route.match(/\brelationshipResult\s*=/g)).toHaveLength(1);
  });
});

describe('D7 · one reception stance from the first meeting', () => {
  const text = buildRelationalStanceAddendum();

  it('receives every person fully, with the strictest care, free to change or start again', () => {
    expect(text).toMatch(/receive this person fully/i);
    expect(text).toMatch(/most careful/i);
    expect(text).toMatch(/free to change, step back or start again/i);
  });

  it('attunement, not ranking: modes of accompaniment are fluid and chosen by the moment', () => {
    expect(text).toMatch(/full relational intelligence is available to every person/i);
    expect(text).toMatch(/never categories a person belongs to/i);
  });

  it('carries no tier ladder, false memory claims or clinical posture', () => {
    for (const banned of [
      /RELATIONSHIP MODE/i,
      /\bTOUCH\b/,
      /\bSTEWARDSHIP\b/,
      /writeBack/i,
      /do not imply deep relational continuity/i,
      /Deep memory retrieval is enabled/i,
      /clinical-adjacent/i,
      /depth=\d/i,
    ]) {
      expect(text).not.toMatch(banned);
    }
  });
});

describe('D7 · history claims are grounded in what MAIA can actually see', () => {
  const text = buildRelationalStanceAddendum();

  it('claims history only from memory or conversation actually present in context', () => {
    expect(text).toMatch(/only from what is actually present in your context/i);
    expect(text).toMatch(/never invent, embellish or extend/i);
  });

  it('a first meeting is not a lesser meeting', () => {
    expect(text).toMatch(/not a lesser meeting/i);
  });

  it('asserts nothing about whether memory exists (no flag that could contradict the prompt)', () => {
    expect(text).not.toMatch(/memory for this person is present/i);
    expect(text).not.toMatch(/no relational memory for this person is present/i);
  });

  it('does not surface sensitive memories unprompted', () => {
    expect(text).toMatch(/do not surface sensitive remembered details unprompted/i);
  });
});


describe('D7 · behaviour: a failed or empty memory load injects nothing', () => {
  beforeEach(() => mockQuery.mockReset());

  it('when every memory query fails, the prompt receives no memory block', async () => {
    mockQuery.mockRejectedValue(new Error('db down'));
    const memory = await loadRelationshipMemory(MEMBER_A);
    expect(memory.essence).toBeNull();
    expect(formatRelationshipMemoryForPrompt(memory)).toBe('');
  });

  it('a first meeting (no stored essence) injects no memory block, so nothing implies familiarity', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    const memory = await loadRelationshipMemory(MEMBER_B);
    expect(memory.summary).toBe('No earlier record of this person is available in this turn.');
    expect(formatRelationshipMemoryForPrompt(memory)).toBe('');
  });

});

describe('D7 · truthful memory references: only real remembered content signals familiarity', () => {
  const route = code(ROUTE_SRC);

  it('the between/chat memory plan gates both familiarity flags on a stored essence, not on the placeholder object', () => {
    expect(route).toMatch(/hasMemberLiveContext:\s*!!relationshipMemory\?\.essence/);
    expect(route).toMatch(/hasRelationshipAnamnesis:\s*!!relationshipMemory\?\.essence/);
    expect(route).not.toMatch(/has(MemberLiveContext|RelationshipAnamnesis):\s*!!relationshipMemory\s*,/);
  });

  it('a new member or failed load (essence null) selects no familiarity source, so no "already known" line reaches the prompt', async () => {
    const { buildMemoryInfluencePlan } = await import('@/lib/maia/memoryOrchestrator');
    mockQuery.mockRejectedValue(new Error('db down'));
    const memory = await loadRelationshipMemory(MEMBER_A);
    const plan = buildMemoryInfluencePlan({
      message: 'hello',
      userId: MEMBER_A,
      conversationHistory: [],
      recentDevelopmentalMemories: [],
      recentThemeSignals: [],
      hasMemberLiveContext: !!memory?.essence,
      hasRelationshipAnamnesis: !!memory?.essence,
    } as any);
    expect(plan.selectedSources).not.toContain('relationship_anamnesis');
    expect(plan.selectedSources).not.toContain('member_live_context');
    expect(plan.promptBlock ?? '').not.toMatch(/Relational field context is present|honor what is already known/i);
  });
});

const MAIA_SERVICE_SRC = readFileSync(join(__dirname, '../../..', 'lib/sovereign/maiaService.ts'), 'utf8');

describe('D7 · no conversation-count ranking in what MAIA is told (main member path)', () => {
  it('maiaService never writes the bead-count awareness policy into any prompt (FAST, CORE, CORE-repair, DEEP-repair)', () => {
    const svc = code(MAIA_SERVICE_SRC);
    expect(svc).not.toMatch(/adaptResponsePromptWithPolicy\s*\(/);
    expect(svc).not.toMatch(/\[AWARENESS LEVEL:/);
    expect(svc).not.toMatch(/\[SAMPLE SIZE:/);
  });
});

describe('D7 · no conversation-count ranking on between/chat', () => {
  it('the encounter-count awareness level is gone from the route', () => {
    const route = code(ROUTE_SRC);
    expect(route).not.toMatch(/inferAwarenessFromRelationship/);
    expect(route).not.toMatch(/\.awarenessLevel\s*=\s*awarenessLevel/);
  });
});
