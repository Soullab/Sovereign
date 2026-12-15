/**
 * MEMORY CONSENT ENFORCEMENT: with the member's memory switch OFF, no prior material
 * from any loader that feeds MAIA's prompt reaches it, and no durable memory is written.
 *
 * Founder ruling 2026-12-14 ("Yes, enforce it"). The switch is
 * members.conversational_recall_enabled; its disclosure promises that MAIA will not
 * include prior exchanges in prompts. Before this change it governed one block only.
 *
 * Method: a sentinel database. Every row any memory table returns carries the string
 * PRIOR-SENTINEL in every text field. The consent lookup answers from `state`.
 *   - recall OFF: no loader output may contain the sentinel; no INSERT/UPDATE may run.
 *   - recall ON (control): the same loaders DO surface the sentinel and writers DO
 *     write, so the OFF assertions cannot pass vacuously (a loader that merely
 *     crashed on the fixture would fail the control).
 *
 * Scope stated honestly: this exercises every loader and writer on the live member
 * prompt paths at unit level against a fake database. It does not run a full model
 * turn; the call-site wiring in the routes is pinned by memoryConsentWiring.test.ts.
 */

const SENTINEL = 'PRIOR-SENTINEL';
const MEMBER = '11111111-2222-4333-8444-555555555555';

const state = { recall: true as boolean, defaultMode: 'continuity' as string };
const writes: string[] = [];
const reads: string[] = [];

function sentinelRow(): Record<string, unknown> {
  const now = new Date();
  const S = SENTINEL;
  return {
    id: 'row-1', role: 'user', content: S, content_text: `${S} cue; holds back first; opens slowly after`, insight: S, theme: S, pattern: S,
    summary: S, text: S, title: S, body: S, note: S, excerpt: S, signal: S, theme_key: S,
    user_message: S, maia_response: S, userMessage: S, maiaResponse: S, user_name: S,
    relationship_summary: S, key_themes: [S], themes: [S], related_themes: [S], entity_tags: [S],
    essence: S, presence_quality: S, soul_signature: MEMBER, user_id: MEMBER,
    created_at: now, createdAt: now.toISOString(), timestamp: now, formed_at: now, updated_at: now,
    first_encounter: new Date(now.getTime() - 30 * 864e5), last_encounter: now,
    first_seen: now, last_seen: now, first_mentioned: now, last_mentioned: now,
    encounter_count: '5', session_count: '3', occurrences: 3, frequency: 3, significance: 0.9,
    similarity: 0.9, composite_score: 0.9, confidence: 0.9, morphic_resonance: 0.5,
    memory_type: 'insight', facet_code: 'W1', element: 'water', integrated: false,
    session_id: 'earlier-session', sessionId: 'earlier-session', seq: 1, exchange_id: 'ex-1',
    marked_by_member: true, status: 'active',
    event_data: JSON.stringify({ type: 'insight', content: S }), facet_data: JSON.stringify({ code: 'W1' }),
  };
}

jest.mock('@/lib/db/postgres', () => {
  const query = jest.fn(async (sql: string) => {
    const s = String(sql).replace(/\s+/g, ' ').trim();
    if (/FROM members m LEFT JOIN member_settings/i.test(s)) {
      return { rows: [{ recall: state.recall, default_mode: state.defaultMode }], rowCount: 1 };
    }
    if (/SELECT conversational_recall_enabled FROM members/i.test(s)) {
      return { rows: [{ conversational_recall_enabled: state.recall }], rowCount: 1 };
    }
    if (/^(INSERT|UPDATE|DELETE|WITH .* (INSERT|UPDATE))/i.test(s)) {
      writes.push(s.slice(0, 80));
      return { rows: [{ id: 'new-id' }], rowCount: 1 };
    }
    reads.push(s.slice(0, 200));
    // The CURRENT session's own turns are this conversation, not prior material:
    // they stay available with the switch off, so they carry a different marker.
    if (/FROM conversation_turns WHERE session_id = \$1/i.test(s)) {
      return { rows: [{ id: 'cur', role: 'user', content: 'current-session turn', createdAt: new Date().toISOString(), created_at: new Date(), session_id: 'current-session' }], rowCount: 1 };
    }
    const row = sentinelRow();
    // Newest first, as ORDER BY created_at DESC returns them: assistant then user.
    return { rows: [{ ...row, id: 'row-2', role: 'assistant' }, row], rowCount: 2 };
  });
  return {
    query,
    // insertOne(table, row) is a write by construction.
    insertOne: jest.fn(async (table: string) => { writes.push(`INSERT INTO ${table}`); return { id: 'new-id' }; }),
    queryOne: jest.fn(async (sql: string, p?: unknown[]) => (await query(sql, p as any)).rows[0] ?? null),
    queryWithExpectedRefusal: jest.fn(async (sql: string, p?: unknown[]) => query(sql, p as any)),
    transaction: jest.fn(async (fn: any) => fn({ query })),
    getPool: jest.fn(),
    pool: {},
  };
});

// The anamnesis store uses the second Postgres module (rows-array API); route it to the same fake.
jest.mock('@/lib/database/postgres', () => {
  const pg = jest.requireMock('@/lib/db/postgres') as any;
  return {
    query: jest.fn(async (sql: string, p?: unknown[]) => (await pg.query(sql, p)).rows),
    queryOne: jest.fn(async (sql: string, p?: unknown[]) => (await pg.query(sql, p)).rows[0] ?? null),
    getPool: jest.fn(),
  };
});

// Embeddings: deterministic, non-empty, so the vector bucket is exercised.
jest.mock('@/lib/memory/embeddings', () => ({
  generateLocalEmbedding: jest.fn(async () => [0.1, 0.2, 0.3]),
}), { virtual: false });

import { invalidateMemoryConsent } from '../memoryConsent';

function reset(recall: boolean) {
  state.recall = recall;
  writes.length = 0;
  reads.length = 0;
  invalidateMemoryConsent();
}

const has = (v: unknown) => JSON.stringify(v ?? null).includes(SENTINEL);

/** Every prompt-feeding loader on the live member paths, returning what reaches a prompt. */
const LOADERS: Array<[string, () => Promise<unknown>]> = [
  ['TurnsStore.getRecentTurns (cross-session turns: maiaService FAST/CORE/DEEP)', async () => {
    const { TurnsStore } = await import('../stores/TurnsStore');
    return TurnsStore.getRecentTurns(MEMBER, 6);
  }],
  ['getUserConversationHistory (between route cross-session history)', async () => {
    const { getUserConversationHistory } = await import('@/lib/sovereign/sessionManager');
    return getUserConversationHistory(MEMBER, 10, 'current-session');
  }],
  ['loadRelationshipMemory + formatRelationshipMemoryForPrompt', async () => {
    const m = await import('../RelationshipMemoryService');
    const mem = await m.loadRelationshipMemory(MEMBER, { includeThemes: true, includeBreakthroughs: true, includePatterns: true });
    return { mem, prompt: m.formatRelationshipMemoryForPrompt(mem) };
  }],
  ['MemoryBundleService.build cross_session + formatForPrompt', async () => {
    const { MemoryBundleService } = await import('../MemoryBundle');
    const b = await MemoryBundleService.build({ userId: MEMBER, currentInput: 'hello', sessionId: 'current-session', traceId: 't', scope: 'cross_session', maxBullets: 5, recordRetrievedCandidates: false } as any);
    return { b, prompt: MemoryBundleService.formatForPrompt(b) };
  }],
  ['MemoryBundleService.build scope all (no session id)', async () => {
    const { MemoryBundleService } = await import('../MemoryBundle');
    const b = await MemoryBundleService.build({ userId: MEMBER, currentInput: 'hello', traceId: 't', scope: 'all', maxBullets: 5, recordRetrievedCandidates: false } as any);
    return { b, prompt: MemoryBundleService.formatForPrompt(b) };
  }],
  ['memoryOrchestrator.getSessionRecallContext + formatRecallForPrompt (FAST fallback)', async () => {
    const { memoryOrchestrator } = await import('../MemoryOrchestrator');
    const r = await memoryOrchestrator.getSessionRecallContext(MEMBER);
    return { r, prompt: memoryOrchestrator.formatRecallForPrompt(r) };
  }],
  ['loadRecentDevelopmentalMemories', async () => (await import('@/lib/maia/memoryLoaders')).loadRecentDevelopmentalMemories(MEMBER, 3)],
  ['loadRecentThemeSignals', async () => (await import('@/lib/maia/memoryLoaders')).loadRecentThemeSignals(MEMBER, 10)],
  ['loadPriorCrossSessionExchanges', async () => (await import('@/lib/maia/memoryLoaders')).loadPriorCrossSessionExchanges(MEMBER, 'current-session', 6)],
  ['loadSignificantMoments (between route)', async () => (await import('../SignificantMomentsService')).loadSignificantMoments(MEMBER, {} as any)],
  ['buildMemberLiveContext (primary route member web)', async () => (await import('../MemberLiveContext')).buildMemberLiveContext(MEMBER, {})],
  ['lattice.resonanceRecall (maiaService lattice recall)', async () => (await import('../ConsciousnessMemoryLattice')).lattice.resonanceRecall(MEMBER, { query: 'hello', facet: { code: 'W1', element: 'water' } as any, emotion: 'grief' })],
];

const CURRENT_SESSION_READ = /FROM conversation_turns WHERE session_id = \$1/i;

describe('recall OFF: no prior material reaches a prompt', () => {
  it.each(LOADERS)('%s returns nothing from the past and reads nothing from it', async (_name, run) => {
    reset(false);
    const out = await run();
    expect(has(out)).toBe(false);
    // Not merely filtered out afterwards: the past is never queried at all.
    expect(reads.filter((r) => !CURRENT_SESSION_READ.test(r))).toEqual([]);
  });
});

describe('recall OFF keeps the current conversation', () => {
  it('MemoryBundle still carries this session\'s own turns', async () => {
    reset(false);
    const { MemoryBundleService } = await import('../MemoryBundle');
    const b = await MemoryBundleService.build({ userId: MEMBER, currentInput: 'hello', sessionId: 'current-session', traceId: 't', scope: 'cross_session', maxBullets: 5, recordRetrievedCandidates: false } as any);
    expect(JSON.stringify(b)).toContain('current-session turn');
    expect(has(b)).toBe(false);
  });

  it('the current-session read is bound to the member (a foreign sessionId yields nothing)', async () => {
    reset(false);
    const { MemoryBundleService } = await import('../MemoryBundle');
    await MemoryBundleService.build({ userId: MEMBER, currentInput: 'hello', sessionId: 'current-session', traceId: 't', scope: 'cross_session', maxBullets: 5, recordRetrievedCandidates: false } as any);
    const sessionReads = reads.filter((r) => CURRENT_SESSION_READ.test(r));
    expect(sessionReads.length).toBeGreaterThan(0);
    for (const r of sessionReads) expect(r).toMatch(/AND user_id = \$2/i);
  });
});

// The lattice summarises rows into a field rather than echoing them, so its control
// proves the past WAS queried; every other loader must surface the sentinel itself.
const SUMMARISING = new Set(['lattice.resonanceRecall (maiaService lattice recall)']);

describe('recall ON (control): the same loaders do surface prior material', () => {
  it.each(LOADERS)('%s surfaces the sentinel', async (name, run) => {
    reset(true);
    if (SUMMARISING.has(name)) {
      // Its synthesis step is fixture-sensitive; the claim here is only that the past was queried.
      try { await run(); } catch { /* synthesis of fake rows may fail after the reads */ }
      expect(reads.length).toBeGreaterThan(0);
      return;
    }
    expect(has(await run())).toBe(true);
  });
});

/** Every durable-memory writer reachable from a live member turn. */
const WRITERS: Array<[string, () => Promise<unknown>]> = [
  ['MemoryWritebackService.writeBack (forced longterm on the primary route)', async () => {
    const { MemoryWritebackService } = await import('../MemoryWriteback');
    return MemoryWritebackService.writeBack({
      userId: MEMBER, sessionId: 's', exchangeId: 'e',
      userMessage: 'I realised today that I always choose the quiet path and I want to change that for good.',
      assistantResponse: 'That is a real turning point.', memoryMode: 'longterm', route: 'sovereign', timestamp: new Date(),
    } as any);
  }],
  ['saveRelationshipEssence (Postgres anamnesis, primary route)', async () => {
    const { saveRelationshipEssence } = await import('@/lib/consciousness/RelationshipAnamnesisPostgres');
    return saveRelationshipEssence({ userId: MEMBER, soulSignature: MEMBER, userName: 'x', presenceQuality: SENTINEL, encounterCount: 2, firstEncounter: new Date(), lastEncounter: new Date(), morphicResonance: 0.4, relationshipField: { coherence: 0.5, sharedThemes: [], breakthroughs: [], spiralDynamics: {} } } as any);
  }],
  ['saveRelationshipEssence (storage variant)', async () => {
    const { saveRelationshipEssence } = await import('@/lib/consciousness/RelationshipAnamnesisStorage');
    return saveRelationshipEssence({ userId: MEMBER, soulSignature: MEMBER, userName: 'x', presenceQuality: SENTINEL, encounterCount: 2, firstEncounter: new Date(), lastEncounter: new Date(), morphicResonance: 0.4, relationshipField: { coherence: 0.5, sharedThemes: [], breakthroughs: [], spiralDynamics: {} } } as any);
  }],
  ['saveConversationTheme', async () => (await import('../RelationshipMemoryService')).saveConversationTheme(MEMBER, SENTINEL, 0.8)],
  ['saveBreakthroughMoment', async () => (await import('../RelationshipMemoryService')).saveBreakthroughMoment(MEMBER, SENTINEL, 'water', [])],
  ['saveRelationshipPattern', async () => (await import('../RelationshipMemoryService')).saveRelationshipPattern(MEMBER, SENTINEL)],
  ['BreakthroughStore.addBreakthrough', async () => (await import('../stores/BreakthroughStore')).BreakthroughStore.addBreakthrough({ userId: MEMBER, insight: SENTINEL, element: 'water', integrated: false, relatedThemes: [] } as any)],
  ['PatternMemoryStore.upsertByKey', async () => (await import('../stores/PatternMemoryStore')).PatternMemoryStore.upsertByKey({ userId: MEMBER, patternKey: 'k', contentText: SENTINEL, memoryType: 'pattern' } as any)],
  ['persistDetectedSignal (relational field signals)', async () => (await import('@/lib/relationships/relationshipSignalService')).persistDetectedSignal(MEMBER, { detected: true, confidence: 0.9, counterpartLabel: SENTINEL, tone: 'warm', ruptureState: null, dynamicTags: [], frameworksApplied: [], movementCue: null } as any, null, null)],
  ['observeRelationalContent (fire-and-forget)', async () => {
    (await import('@/lib/consciousness/relationalObserver')).observeRelationalContent(MEMBER, `My sister ${SENTINEL} and I talked again today about our mother.`, 'That sounds tender.', { isSanctuary: false } as any);
    await new Promise(r => setTimeout(r, 30));
  }],
  ['lattice.integrateEvent (longterm)', async () => (await import('../ConsciousnessMemoryLattice')).lattice.integrateEvent(MEMBER, { type: 'insight', content: SENTINEL, timestamp: new Date(), significance: 0.9 } as any, { code: 'W1', element: 'water', phase: 1 } as any, 'integration' as any, { memoryMode: 'longterm' })],
  ['storeThemeSignal (fire-and-forget)', async () => {
    (await import('@/lib/consciousness/participatoryRealityHelper')).storeThemeSignal(MEMBER, { theme: SENTINEL, strength: 0.9 } as any, { sessionId: 's' });
    await new Promise(r => setTimeout(r, 20));
  }],
];

describe('recall OFF: withdrawal also stops collection', () => {
  it.each(WRITERS)('%s writes nothing', async (_name, run) => {
    reset(false);
    try { await run(); } catch { /* a refusal may throw; what matters is that nothing was written */ }
    await new Promise(r => setTimeout(r, 20));
    expect(writes).toEqual([]);
  });
});

describe('recall ON (control): the same writers do write', () => {
  it.each(WRITERS)('%s writes', async (_name, run) => {
    reset(true);
    try { await run(); } catch { /* ignore downstream fixture errors after the write */ }
    await new Promise(r => setTimeout(r, 20));
    expect(writes.length).toBeGreaterThan(0);
  });
});

describe('withdrawn developmental memories are never retrieved by the vector fallback', () => {
  it('the vector SQL filters valid_to, as the non-vector SQL does', () => {
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'MemoryBundle.ts'), 'utf8');
    const vector = src.slice(src.indexOf('const vectorSql'), src.indexOf('const vectorResult'));
    expect(vector).toMatch(/valid_to IS NULL OR valid_to > NOW\(\)/);
  });
});
