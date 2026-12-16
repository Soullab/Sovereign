/**
 * B4 turn hook (ruling F-C) and D-3 (one governed knowledge path).
 *
 * The turn hook is the only door from a conversation into the Team Library. These tests pin
 * its order: Sanctuary before anything, then the flag, then identity re-verified from the
 * session (a caller-supplied id is never enough), then the founder-only policy, then a
 * recorded read. The source-level tests pin that the orchestrator no longer reaches the
 * previous mode-wide retrieval and that its knowledge always rides the governed, server-set seam.
 */
import { describe, expect, it, jest } from '@jest/globals';
import { readFileSync } from 'fs';
import path from 'path';

jest.mock('@/lib/auth/serverSessions', () => ({ getCurrentSession: jest.fn() }));
jest.mock('@/lib/db/postgres', () => ({ query: jest.fn() }));

import { teamLibraryMaterialForTurn, type TurnDeps } from '../turnRetrieval';
import { retrieveTeamKnowledge, type RetrieveDeps } from '../retrieve';

const FOUNDER = '731362d0-9719-45f1-8f96-b6a606512f95';
const WREN = 'baa48204-cd6c-4e11-a30c-dce5745d1c07';

const citation = {
  key: 'T1', source_id: 'src-1', title: 'lantern practice', contributor_name: 'Wren',
  passage: 1, anchor: 'chunk 1 of 1', kind: 'document' as const, content: 'Three slow breaths at dusk.',
};

function deps(over: Partial<TurnDeps> = {}) {
  const calls: string[] = [];
  const d: TurnDeps = {
    enabled: () => { calls.push('enabled'); return true; },
    sessionMemberId: async () => { calls.push('session'); return FOUNDER; },
    retrieve: (async () => { calls.push('retrieve'); return { citations: [citation], block: '<team_library_material>…' }; }) as unknown as TurnDeps['retrieve'],
    record: async () => { calls.push('record'); },
    ...over,
  };
  return { d, calls };
}

describe('teamLibraryMaterialForTurn', () => {
  it('serves cited material to the signed-in founder and records which sources were read', async () => {
    const recorded: unknown[] = [];
    const { d } = deps({ record: async (m, s, t) => { recorded.push([m, s, t]); } });
    const r = await teamLibraryMaterialForTurn(
      { message: 'what happens at dusk', userId: FOUNDER, sanctuary: false, sessionId: 'sess-1', exchangeId: 'ex-1' }, d);
    expect(r.reason).toBe('retrieved');
    expect(r.citations.map((c) => c.key)).toEqual(['T1']);
    // Provenance: the recorded transcript turn is linked to the sources it drew on.
    expect(recorded).toEqual([[FOUNDER, ['src-1'], { sessionId: 'sess-1', exchangeId: 'ex-1' }]]);
  });

  it('does nothing at all on a Sanctuary turn: no flag read, no session, no database, no record', async () => {
    const { d, calls } = deps();
    const r = await teamLibraryMaterialForTurn({ message: 'anything', userId: FOUNDER, sanctuary: true }, d);
    expect(r).toEqual({ block: null, citations: [], reason: 'sanctuary' });
    expect(calls).toEqual([]);
  });

  it('does nothing while the flag is off', async () => {
    const { d, calls } = deps({ enabled: () => false });
    expect((await teamLibraryMaterialForTurn({ message: 'q', userId: FOUNDER, sanctuary: false }, d)).reason).toBe('disabled');
    expect(calls).toEqual([]);
  });

  it('refuses a founder id that no signed-in session stands behind', async () => {
    const { d, calls } = deps({ sessionMemberId: async () => null });
    const r = await teamLibraryMaterialForTurn({ message: 'q', userId: FOUNDER, sanctuary: false }, d);
    expect(r.reason).toBe('no_session');
    expect(calls).not.toContain('retrieve');
  });

  it('refuses when the turn claims the founder but the session is someone else', async () => {
    const { d, calls } = deps({ sessionMemberId: async () => WREN });
    const r = await teamLibraryMaterialForTurn({ message: 'q', userId: FOUNDER, sanctuary: false }, d);
    expect(r.reason).toBe('identity_mismatch');
    expect(calls).not.toContain('retrieve');
  });

  it('serves nothing when the material cannot be recorded (provenance is part of the grant)', async () => {
    const { d } = deps({ record: async () => { throw new Error('db down'); } });
    const r = await teamLibraryMaterialForTurn({ message: 'q', userId: FOUNDER, sanctuary: false }, d);
    expect(r).toEqual({ block: null, citations: [], reason: 'failed' });
  });

  it('fails closed when the session lookup or retrieval throws', async () => {
    const a = deps({ sessionMemberId: async () => { throw new Error('no request scope'); } });
    expect((await teamLibraryMaterialForTurn({ message: 'q', userId: FOUNDER, sanctuary: false }, a.d)).reason).toBe('failed');
    const b = deps({ retrieve: (async () => { throw new Error('boom'); }) as unknown as TurnDeps['retrieve'] });
    expect((await teamLibraryMaterialForTurn({ message: 'q', userId: FOUNDER, sanctuary: false }, b.d)).reason).toBe('failed');
  });

  it('serves a verified team member only team-scoped collections (B6), applied by role from the database', async () => {
    const rdeps: RetrieveDeps = {
      enabled: () => true,
      askerRole: async (id) => (id === FOUNDER ? 'founder' : 'admin_support'),
      // 'c1' is maia_readable but scoped 'founder': a team asker never reaches it.
      maiaReadableCollections: async (scope) => (scope === 'founder' ? ['c1'] : []),
      embed: async () => [],
      search: (async () => [{ source_id: 'src-1', title: 't', kind: 'document', uploaded_by: WREN, contributor_name: 'Wren', authority_state: 'working', chunk_index: 0, anchor: null, content: 'x', score: 1 }]) as unknown as RetrieveDeps['search'],
    };
    const real = ((ctx, q) => retrieveTeamKnowledge(ctx, q, rdeps)) as TurnDeps['retrieve'];
    const wren = deps({ sessionMemberId: async () => WREN, retrieve: real });
    expect((await teamLibraryMaterialForTurn({ message: 'q', userId: WREN, sanctuary: false }, wren.d)).reason).toBe('none_in_scope');
    const founder = deps({ retrieve: real });
    expect((await teamLibraryMaterialForTurn({ message: 'q', userId: FOUNDER, sanctuary: false }, founder.d)).reason).toBe('retrieved');
  });
});

describe('D-3: the orchestrator uses one governed knowledge path', () => {
  const src = readFileSync(path.resolve(__dirname, '../../consciousness/maiaOrchestrator.ts'), 'utf8');

  it('uses only the governed retrieval', () => {
    expect(src).not.toMatch(/retrieveForMode/);
    expect(src).not.toMatch(/from '@\/lib\/ain\/knowledge\/RetrievalService'/);
    expect(src).toMatch(/retrieveGovernedKnowledge\(message\)/);
  });

  it('refuses all knowledge retrieval on Sanctuary before calling anything', () => {
    const gate = src.indexOf("console.log('🛡️ [Knowledge] Skipped - Sanctuary mode')");
    const call = src.indexOf('retrieveGovernedKnowledge(message)');
    const team = src.indexOf('teamLibraryMaterialForTurn({');
    expect(gate).toBeGreaterThan(0);
    expect(call).toBeGreaterThan(gate);
    expect(team).toBeGreaterThan(gate);
  });

  it('sets only the governed prompt seam, server-side', () => {
    expect(src).toMatch(/ainKnowledgeContext: undefined,/);
    expect(src).toMatch(/ainKnowledge: undefined,/);
    expect(src).toMatch(/\n\s+governedKnowledgeAddendum,\n/);
  });
});

describe('No personal memory is derived from an answer that used Team Library material', () => {
  const orch = readFileSync(path.resolve(__dirname, '../../consciousness/maiaOrchestrator.ts'), 'utf8');
  const route = readFileSync(path.resolve(__dirname, '../../../app/api/between/chat/route.ts'), 'utf8');

  it('marks a turn as a team turn only when material was actually served', () => {
    expect(orch).toMatch(/const teamTurn = teamMaterial\?\.reason === 'retrieved';/);
  });

  it('skips the long-term writeback on a team turn, before the longterm branch', () => {
    const skip = orch.indexOf("writebackResult = { wrote: false, reason: 'team_material' }");
    const longterm = orch.indexOf("} else if (memoryMode === 'longterm') {");
    expect(skip).toBeGreaterThan(0);
    expect(longterm).toBeGreaterThan(skip);
  });

  it("never hands the service a longterm memory mode on a team turn (its memory step requires longterm)", () => {
    expect(orch).toMatch(/const turnMemoryMode: typeof memoryMode = teamTurn && memoryMode === 'longterm' \? 'continuity' : memoryMode;/);
    expect(orch).toMatch(/memoryMode: turnMemoryMode,/);
    const service = readFileSync(path.resolve(__dirname, '../../sovereign/maiaService.ts'), 'utf8');
    expect(service).toMatch(/const allowLatticeWrite = memoryMode === 'longterm';/);
  });

  it('marks the turn on the response, and the route forms no selflet from it', () => {
    expect(orch).toMatch(/teamLibrary: \{ sourceIds:/);
    expect(route).toMatch(/selfletEligible &&\n\s+!orchestratorResult\?\.teamLibrary;/);
  });

  it('turns without material keep their normal memory behaviour', () => {
    // Without material: no marker, the mode passes through unchanged, writeback runs as before.
    expect(orch).toMatch(/\.\.\.\(teamTurn && teamMaterial\n?\s*\?/);
    expect(orch).toMatch(/: memoryMode;/);
  });
});
