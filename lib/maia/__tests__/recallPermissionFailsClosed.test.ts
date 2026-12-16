/**
 * Recall permission fails closed on recall, and never on the conversation.
 *
 * FOUNDER RULING, #1819 step 1 (2026-12-16):
 *   "If the system can't confirm permission, the affected recall stays out and the
 *    conversation can continue. Cover alternate history reads as well as the
 *    preference loaders. Verify withdrawal followed by a failed lookup."
 *
 * TWO DEFECTS, different in kind.
 *
 * 1. FAIL-OPEN DEFAULT (reliability). Both preference loaders returned `true` on a
 *    missing member id, an absent member row and a database error, commented "so the
 *    conversation never blocks on preference lookup". Not blocking the conversation is
 *    right; allowing recall is not how to achieve it. A member who had withdrawn
 *    permission got recall back for the duration of any lookup failure.
 *
 * 2. COVERAGE (worse). The preference governed only the dedicated recall block. Three
 *    tier paths in lib/sovereign/maiaService.ts loaded cross-session turns for
 *    continuity and consulted no preference at all, so a member who switched recall off
 *    still received prior-session content on FAST, CORE and DEEP.
 *
 * WHAT THIS PROVES: permission cannot be confirmed -> recall stays out, the loader
 * resolves rather than throwing, an unconfirmed lookup is never reported as a decline,
 * and the three tier reads go through the permission seam.
 * WHAT IT DOES NOT PROVE: that every memory arena is governed. Developmental, bundle,
 * orchestrator and room-specific reads are NOT covered here; tier parity is the next
 * decision under the Temporal Relational Memory programme.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { readFileSync } from 'fs';
import path from 'path';

const MEMBER = '11111111-1111-4111-8111-111111111111';

const mockQuery = jest.fn<(sql: string, p?: unknown[]) => Promise<{ rows: unknown[] }>>();
jest.mock('@/lib/db/postgres', () => ({
  __esModule: true,
  query: (s: string, p?: unknown[]) => mockQuery(s, p),
}));

const load = async () => import('@/lib/maia/memoryLoaders');

describe('a preference that cannot be confirmed withholds recall', () => {
  beforeEach(() => jest.clearAllMocks());

  it('withholds when the lookup throws', async () => {
    mockQuery.mockRejectedValue(new Error('db down'));
    const { loadConversationalRecallPref } = await load();
    expect(await loadConversationalRecallPref(MEMBER)).toEqual({
      allowed: false,
      basis: 'unconfirmed',
    });
  });

  it('withholds when the member row is absent', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    const { loadConversationalRecallPref } = await load();
    expect(await loadConversationalRecallPref(MEMBER)).toEqual({
      allowed: false,
      basis: 'unconfirmed',
    });
  });

  it('withholds when there is no member id', async () => {
    const { loadConversationalRecallPref } = await load();
    expect(await loadConversationalRecallPref('')).toEqual({
      allowed: false,
      basis: 'unconfirmed',
    });
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('does the same for episodic', async () => {
    mockQuery.mockRejectedValue(new Error('db down'));
    const { loadEpisodicRecallPref } = await load();
    expect(await loadEpisodicRecallPref(MEMBER)).toEqual({
      allowed: false,
      basis: 'unconfirmed',
    });
  });
});

describe('it fails closed on RECALL, not on the conversation', () => {
  beforeEach(() => jest.clearAllMocks());

  it('resolves rather than throwing when the lookup fails', async () => {
    mockQuery.mockRejectedValue(new Error('db down'));
    const { loadConversationalRecallPref } = await load();
    // The caller must be able to carry on composing a reply.
    await expect(loadConversationalRecallPref(MEMBER)).resolves.toBeDefined();
  });
});

describe('an unconfirmed lookup is never reported as a decline', () => {
  beforeEach(() => jest.clearAllMocks());

  it('distinguishes the two, because the member may well have allowed it', async () => {
    const { loadConversationalRecallPref } = await load();

    mockQuery.mockRejectedValue(new Error('db down'));
    const unconfirmed = await loadConversationalRecallPref(MEMBER);

    mockQuery.mockReset();
    mockQuery.mockResolvedValue({ rows: [{ conversational_recall_enabled: false }] });
    const declined = await loadConversationalRecallPref(MEMBER);

    expect({ u: unconfirmed.basis, d: declined.basis }).toEqual({
      u: 'unconfirmed',
      d: 'member_declined',
    });
    // Both withhold; only one is the member's choice.
    expect([unconfirmed.allowed, declined.allowed]).toEqual([false, false]);
  });

  it('permits recall when the member allowed it', async () => {
    mockQuery.mockResolvedValue({ rows: [{ conversational_recall_enabled: true }] });
    const { loadConversationalRecallPref } = await load();
    expect(await loadConversationalRecallPref(MEMBER)).toEqual({
      allowed: true,
      basis: 'member_allowed',
    });
  });
});

describe('⭐ withdrawal followed by a failed lookup keeps recall out', () => {
  beforeEach(() => jest.clearAllMocks());

  it('the named case: a member withdraws, then the lookup breaks', async () => {
    const { loadConversationalRecallPref, loadCrossSessionTurnsForRecall } = await load();
    const fetchTurns = jest.fn<() => Promise<string[]>>().mockResolvedValue(['prior turn']);

    // 1. The member withdraws permission. Recall stops.
    mockQuery.mockResolvedValue({ rows: [{ conversational_recall_enabled: false }] });
    const afterWithdrawal = await loadCrossSessionTurnsForRecall(MEMBER, fetchTurns, 'T');
    expect(afterWithdrawal.turns).toEqual([]);

    // 2. The lookup then fails. Recall must STILL stay out — this is where the old
    //    fail-open default handed the withdrawn permission back.
    mockQuery.mockReset();
    mockQuery.mockRejectedValue(new Error('db down'));
    const afterFailure = await loadCrossSessionTurnsForRecall(MEMBER, fetchTurns, 'T');

    expect({
      turns: afterFailure.turns,
      basis: afterFailure.permission.basis,
      historyWasRead: fetchTurns.mock.calls.length,
    }).toEqual({ turns: [], basis: 'unconfirmed', historyWasRead: 0 });
  });

  it('never reads the history it is not permitted to use', async () => {
    // Stronger than discarding it afterwards: a refusal is not an occasion to read.
    mockQuery.mockResolvedValue({ rows: [{ conversational_recall_enabled: false }] });
    const { loadCrossSessionTurnsForRecall } = await load();
    const fetchTurns = jest.fn<() => Promise<string[]>>().mockResolvedValue(['prior turn']);

    await loadCrossSessionTurnsForRecall(MEMBER, fetchTurns, 'T');
    expect(fetchTurns).not.toHaveBeenCalled();
  });

  it('reads it when permitted', async () => {
    mockQuery.mockResolvedValue({ rows: [{ conversational_recall_enabled: true }] });
    const { loadCrossSessionTurnsForRecall } = await load();
    const fetchTurns = jest.fn<() => Promise<string[]>>().mockResolvedValue(['prior turn']);

    const r = await loadCrossSessionTurnsForRecall(MEMBER, fetchTurns, 'T');
    expect({ turns: r.turns, calls: fetchTurns.mock.calls.length }).toEqual({
      turns: ['prior turn'],
      calls: 1,
    });
  });
});

// ---------------------------------------------------------------------------

describe('the alternate tier reads go through the seam', () => {
  const svc = readFileSync(
    path.resolve(__dirname, '../../..', 'lib/sovereign/maiaService.ts'),
    'utf8',
  ).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

  it('no tier calls getRecentTurns for cross-session recall unguarded', () => {
    // Each of the three cross-session continuity reads must be wrapped. Other
    // getRecentTurns callers (bundle, orchestrator, session manager) are out of scope
    // and deliberately untouched.
    const unguarded = svc
      .split('\n')
      .filter((l) => /await TurnsStore\.getRecentTurns\(/.test(l));
    expect(unguarded).toEqual([]);
  });

  it('all three tiers name the seam', () => {
    const uses = svc.match(/loadCrossSessionTurnsForRecall\(/g) ?? [];
    expect(uses.length).toBe(3);
  });

  it('each tier labels which path withheld', () => {
    for (const label of [
      'Cross-Session Recall FAST',
      'Cross-Session Recall CORE',
      'Cross-Session Recall DEEP',
    ]) {
      expect({ label, present: svc.includes(label) }).toEqual({ label, present: true });
    }
  });
});
