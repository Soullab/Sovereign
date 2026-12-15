/**
 * D7 — payment never selects MAIA's relational depth.
 *
 * Canon: docs/canon/MAIA_SANCTUARY_ECONOMY.md ("No one pays to be known. No one pays for depth.
 * No one gets a lesser MAIA."). Founder direction 2026-12-14: equal relational potential from the
 * first meeting; depth comes from what is particular to the relationship, never from a hidden
 * score of payment, visit count or disclosure. The person may change, withdraw or start again.
 *
 * Before D7, relationshipPolicy mapped members.tier (and the Studio `steward` role) to
 * touch / continuity / stewardship, and the addendum told free members "do not imply continuity"
 * and "writeBack=false" even when their memory was loaded.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const mockQuery = jest.fn();
jest.mock('@/lib/db/postgres', () => ({ query: (...args: unknown[]) => mockQuery(...args) }));

import { buildRelationshipAddendumForUser, relationalMemoryIsPresent } from '../relationshipPolicy';

const MEMBER_A = '11111111-1111-4111-8111-111111111111';
const MEMBER_B = '22222222-2222-4222-8222-222222222222';

/** Rows a members lookup could return; none of them may change the addendum. */
const MEMBER_ROWS = [
  { tier: 'free', roles: [], relationship_mode_override: null },
  { tier: 'personal', roles: [], relationship_mode_override: null },
  { tier: 'pro', roles: [], relationship_mode_override: null },
  { tier: 'vip', roles: [], relationship_mode_override: null },
  { tier: 'free', roles: ['steward'], relationship_mode_override: null },
  { tier: 'free', roles: ['beta_stewardship'], relationship_mode_override: null },
  { tier: 'pro', roles: [], relationship_mode_override: 'touch' },
];

/** Interaction-count signals that must not act as a hidden score. */
const VISIT_SIGNALS = [
  { encounters: 0, relationshipPhase: 'new', durationDays: 0 },
  { encounters: 50, relationshipPhase: 'deep', durationDays: 400, morphicResonance: 0.95 },
];

async function addendumFor(userId: string, memoryPresent: boolean, extra: Record<string, unknown> = {}) {
  const result = await buildRelationshipAddendumForUser(userId, { memoryPresent, ...extra } as { memoryPresent: boolean });
  return result?.addendum ?? '';
}

beforeEach(() => mockQuery.mockReset());

describe('D7 · relationship addendum is independent of payment and visit count', () => {
  it.each([true, false])('tier, roles and overrides never change the addendum (memoryPresent=%s)', async (memoryPresent) => {
    const seen = new Set<string>();
    for (const row of MEMBER_ROWS) {
      mockQuery.mockResolvedValue({ rows: [row] });
      seen.add(await addendumFor(MEMBER_A, memoryPresent));
    }
    expect(seen.size).toBe(1);
  });

  it('never reads the members record (no tier, role or override lookup)', async () => {
    mockQuery.mockResolvedValue({ rows: [MEMBER_ROWS[2]] });
    await addendumFor(MEMBER_A, true);
    await addendumFor(MEMBER_B, false);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it.each([true, false])('visit count, phase and resonance never change the addendum (memoryPresent=%s)', async (memoryPresent) => {
    const outputs = await Promise.all(VISIT_SIGNALS.map((s) => addendumFor(MEMBER_A, memoryPresent, s)));
    expect(new Set(outputs).size).toBe(1);
  });

  it('two different members receive the same stance', async () => {
    expect(await addendumFor(MEMBER_A, true)).toBe(await addendumFor(MEMBER_B, true));
    expect(await addendumFor(MEMBER_A, false)).toBe(await addendumFor(MEMBER_B, false));
  });
});

describe('D7 · one reception stance from the first meeting', () => {
  it.each([true, false])('reception lines are identical with or without memory (memoryPresent=%s)', async (memoryPresent) => {
    const text = await addendumFor(MEMBER_A, memoryPresent);
    expect(text).toMatch(/receive (this person|them) fully/i);
    expect(text).toMatch(/most careful/i); // strictest ethical care for everyone
    expect(text).toMatch(/free to change, step back or start again/i);
    // Attunement, not ranking: modes of accompaniment are fluid and chosen by the moment.
    expect(text).toMatch(/full relational intelligence is available to every person/i);
    expect(text).toMatch(/never categories a person belongs to/i);
  });

  it('the reception block does not depend on memory presence; only the history block does', async () => {
    const withMemory = await addendumFor(MEMBER_A, true);
    const without = await addendumFor(MEMBER_A, false);
    const reception = (t: string) => t.split('SHARED HISTORY')[0];
    expect(reception(withMemory)).toBe(reception(without));
    expect(withMemory).not.toBe(without);
  });

  it.each([true, false])('carries no tier ladder, false memory claims or clinical posture (memoryPresent=%s)', async (memoryPresent) => {
    const text = await addendumFor(MEMBER_A, memoryPresent);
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

describe('D7 · history claims follow only what is true this turn', () => {
  it('with memory present: draw on it, claim nothing beyond it', async () => {
    const text = await addendumFor(MEMBER_A, true);
    expect(text).toMatch(/relational memory for this person is present/i);
    expect(text).toMatch(/only what is actually there/i);
  });

  it('without memory: claim no shared history, and this is not a lesser meeting', async () => {
    const text = await addendumFor(MEMBER_A, false);
    expect(text).toMatch(/no relational memory for this person is present/i);
    expect(text).toMatch(/do not claim or imply shared history/i);
    expect(text).toMatch(/not a lesser meeting/i);
  });
});

describe('D7 · memory presence is a fact about the prompt, not a count', () => {
  // Shape loadRelationshipMemory returns on a first meeting (RelationshipMemoryService:
  // essence null, summary "First encounter with this person."). The formatter emits nothing.
  const FIRST_MEETING = {
    essence: null,
    summary: 'First encounter with this person.',
    themes: [],
    breakthroughs: [],
    relationshipPhase: 'new',
    totalEncounters: 0,
  };

  it('a first meeting is not reported as shared memory (reviewer + security-auditor M1)', () => {
    expect(relationalMemoryIsPresent(FIRST_MEETING)).toBe(false);
  });

  it('encounter counts, phase or themes without an essence never count as memory', () => {
    expect(relationalMemoryIsPresent({ ...FIRST_MEETING, totalEncounters: 500, relationshipPhase: 'deep', themes: ['x'] })).toBe(false);
  });

  it('memory the prompt formatter would actually emit counts as present', () => {
    expect(relationalMemoryIsPresent({ ...FIRST_MEETING, essence: { userId: MEMBER_A } })).toBe(true);
  });

  it.each([null, undefined, 'x', 0])('non-objects are not memory (%p)', (v) => {
    expect(relationalMemoryIsPresent(v)).toBe(false);
  });
});

describe('D7 · source pins', () => {
  const POLICY = readFileSync(join(__dirname, '..', 'relationshipPolicy.ts'), 'utf8');
  const ROUTE = readFileSync(join(__dirname, '../../..', 'app/api/between/chat/route.ts'), 'utf8');
  const bare = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');

  it('the policy module has no tier, role or members-table input', () => {
    const src = bare(POLICY);
    expect(src).not.toMatch(/\btier\b/i);
    expect(src).not.toMatch(/\broles?\b/);
    expect(src).not.toMatch(/FROM\s+members/i);
    expect(src).not.toMatch(/@\/lib\/db/);
  });

  it('the route passes only memory presence, from the memory already loaded for this turn', () => {
    expect(bare(ROUTE)).toMatch(
      /buildRelationshipAddendumForUser\(\s*effectiveUserId\s*,\s*\{\s*memoryPresent:\s*relationalMemoryIsPresent\(relationshipMemory\)\s*\}\s*\)/,
    );
  });
});
