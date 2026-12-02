/**
 * The conversation continues across "Use it" (founder direction 2026-12-02), at the turn runtime.
 * The REAL runEditorialTurn, providers mocked (the harness of workRevisionPauseRuntime.test.ts). `assembly` is mocked, so
 * how the standing edit is established from the Work is NOT tested here; this proves what the turn does once it is.
 *
 * Laws:
 *  - when an applied edit of this conversation stands on the page, the turn goes ahead (the conversation continues);
 *  - it is reply-only whatever the client declares, and the schema offers MAIA no proposal kind: a proposal here would
 *    replace wording that is no longer on the page and could not be used;
 *  - MAIA is told that her wording stands, and the two real ways the writer can change it again;
 *  - a proposal that comes back anyway is refused and never persisted;
 *  - NEGATIVE: with no standing edit, nothing changes: proposals are offered and the instruction is absent;
 *  - the Work-wide "MAIA asks, never rewrites" setting still outranks this and keeps its own stricter instruction.
 */
const fakeQuery = jest.fn();
const fakeAssemble = jest.fn();
const fakeBoundary = jest.fn();
const fakeStructured = jest.fn();
const fakeConfirm = jest.fn();
const fakePersist = jest.fn();

jest.mock('@/lib/db/postgres', () => ({ query: (...a: unknown[]) => fakeQuery(...a) }));
jest.mock('@/lib/ai/structured/router', () => ({ runStructured: (...a: unknown[]) => fakeStructured(...a) }));
jest.mock('@/lib/disclosure/disclosureBoundary', () => ({
  establishDisclosureBoundary: (...a: unknown[]) => fakeBoundary(...a),
  mayCrossBoundary: (r: { kind: string }) => r.kind === 'may_cross',
}));
jest.mock('@/lib/disclosure/contextDisclosureReceipt', () => ({ confirmDisclosureCrossed: (...a: unknown[]) => fakeConfirm(...a) }));
jest.mock('@/lib/maia/teaching/TeachingRuntimeBridge', () => ({ buildTeachingRuntimeBridge: () => ({ active: false }) }));
jest.mock('@/lib/writersStudio/writerUnderstandingServer', () => ({ writerUnderstandingContextForManuscript: () => Promise.resolve(null) }));
jest.mock('@/lib/writersStudio/decisionRecord', () => ({ decisionContextForManuscript: () => Promise.resolve('') }));
jest.mock('@/lib/writers-studio/canonicalWriterTurn', () => ({
  constructEditorialWriterTurn: () => ({ fictional: 'canonical-turn' }),
  renderEditorialTurn: () => ({ systemPrompt: 'canonical system prompt' }),
}));
jest.mock('../assembly', () => ({ assembleEditorialCognition: (...a: unknown[]) => fakeAssemble(...a) }));
jest.mock('../maiaOutcome', () => ({ persistMaiaEditorialOutcome: (...a: unknown[]) => fakePersist(...a) }));

import { runEditorialTurn } from '../turn';
import { WORK_REVISION_PAUSE_SQL } from '../workRevisionPause';
import { appliedEditStandsInstruction } from '../appliedEditStands';

const ORIGINAL = 'The harbour woke slowly,';
const TURN = {
  identity: { status: 'verified' as const, memberId: 'm1' },
  threadId: 'th1', currentTurnIndex: 4,
  declaredAct: 'discourse' as const, currentDirectionId: null, exchangeId: 'ex1', sanctuary: false,
  scope: { latitude: 3 as const, mayRemoveParagraphs: false },
  mayProposeImmediately: true,
  proposalPolicy: 'allow' as const,
};
const prov = { provider: 'anthropic', model: 'mdl', reportedModel: 'mdl', modelAgreement: 'agreed', latencyMs: 1 };
const reply = (input: unknown) => ({
  ok: true,
  result: { content: [{ type: 'tool_use', name: 'editorial_outcome', input }], usage: { inputTokens: 1, outputTokens: 1 }, provenance: prov },
});
const assembled = (extra: Record<string, unknown> = {}) => ({
  ok: true, chainId: 'c1', manuscriptId: 'w1', blocks: [], invokedAgainstVersionId: 'v1',
  locusText: ORIGINAL, locusScopeKind: 'passage', authorSample: '', hasPriorMaiaTurn: true, ...extra,
});
const db = (paused: boolean) => fakeQuery.mockImplementation((sql: string) => (sql === WORK_REVISION_PAUSE_SQL
  ? Promise.resolve({ rows: [{ paused }] })
  : Promise.resolve({ rows: [{ body: 'That is closer to what I mean. Let us explore it further.' }] })));
const system = () => fakeStructured.mock.calls[0]![0].system as string;
const kinds = () => fakeStructured.mock.calls[0]![0].tools[0].inputSchema.properties.kind.enum as string[];

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  db(false);
  fakeBoundary.mockResolvedValue({ kind: 'may_cross' });
  fakeConfirm.mockResolvedValue(true);
  fakePersist.mockResolvedValue({ ok: true, turnIndex: 5, reply: 'ok', direction: null, version: null });
});

describe('an applied edit stands on the page', () => {
  beforeEach(() => fakeAssemble.mockResolvedValue(assembled({ appliedStandsNow: true })));

  test('the conversation continues: the turn is answered and persisted as a reply', async () => {
    fakeStructured.mockResolvedValue(reply({ kind: 'reply_only', reply: 'Then the boats are doing the waking now. What should they lead to?' }));
    const r = await runEditorialTurn(TURN);
    expect(r).toMatchObject({ ok: true });
    expect(fakePersist).toHaveBeenCalledTimes(1);
    expect((fakePersist.mock.calls[0]![0] as { outcome: unknown }).outcome)
      .toEqual({ kind: 'reply_only', reply: 'Then the boats are doing the waking now. What should they lead to?' });
  });

  test('it is reply-only even though the client declared allow, and the schema offers no proposal kind', async () => {
    fakeStructured.mockResolvedValue(reply({ kind: 'reply_only', reply: 'Yes.' }));
    await runEditorialTurn({ ...TURN, proposalPolicy: 'allow' });
    expect(kinds()).toEqual(['reply_only']);
  });

  test('MAIA is told her wording stands and how the writer can change it again', async () => {
    fakeStructured.mockResolvedValue(reply({ kind: 'reply_only', reply: 'Yes.' }));
    await runEditorialTurn(TURN);
    expect(system()).toContain(appliedEditStandsInstruction());
    expect(system()).toContain('THE WRITER HAS TAKEN YOUR WORDING ONTO THE PAGE, AND IT STANDS THERE NOW.');
    expect(system()).toContain('press Undo to return to their original wording');
  });

  test('NEGATIVE: a proposal that comes back anyway is refused and never persisted', async () => {
    fakeStructured.mockResolvedValue(reply({
      kind: 'reply_with_proposal', reply: 'Try this.',
      proposal: { replacementText: 'The harbour woke, boat by boat,', rationale: 'Editorial purpose: Pace. Because.' },
    }));
    const r = await runEditorialTurn(TURN);
    expect(r).toMatchObject({ ok: false, reason: 'proposal_policy_reply_only' });
    expect(fakePersist).not.toHaveBeenCalled();
  });

  test('the Work-wide "MAIA asks, never rewrites" setting outranks it: that instruction is given, this one is not', async () => {
    db(true);
    fakeStructured.mockResolvedValue(reply({ kind: 'reply_only', reply: 'What do you want the reader to feel?' }));
    await runEditorialTurn(TURN);
    expect(system()).toContain('THE WRITER HAS CHOSEN "MAIA ASKS, NEVER REWRITES"');
    expect(system()).not.toContain('THE WRITER HAS TAKEN YOUR WORDING ONTO THE PAGE');
    expect(kinds()).toEqual(['reply_only']);
  });
});

describe('NEGATIVE: no applied edit stands', () => {
  test.each([
    ['the field is absent', {}],
    ['the page still reads the original', { locusPresentNow: true }],
  ])('%s: proposals are still offered and the instruction is absent', async (_n, extra) => {
    fakeAssemble.mockResolvedValue(assembled(extra));
    fakeStructured.mockResolvedValue(reply({ kind: 'reply_only', reply: 'Here is what I notice.' }));
    await runEditorialTurn(TURN);
    expect(kinds()).toContain('reply_with_proposal');
    expect(system()).not.toContain('THE WRITER HAS TAKEN YOUR WORDING ONTO THE PAGE');
  });
});
