/**
 * The unchanged-proposal law at runtime (founder ruling 2026-12-01, #1800 comment 7326127161).
 * The REAL runEditorialTurn, providers mocked (the harness of workRevisionPauseRuntime.test.ts).
 * No model, no database, no network: this proves the seam's behaviour, not MAIA's.
 *
 * Laws:
 *  - a proposal byte-identical to the passage under discussion is refused, and MAIA's outcome
 *    is NEVER persisted (so no "No change to your words" card can exist);
 *  - it holds for a FIRST proposal (no predecessor), where the no-op law is silent;
 *  - NEGATIVE: a real edit (a reorder of the same words) is persisted as before;
 *  - NEGATIVE: when the page is known to have moved on, wording equal to the original is a
 *    restoration and is NOT refused by this law;
 *  - an unknown page state is not "moved on": the law still applies.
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
import { UNCHANGED_PROPOSAL_DETAIL } from '../unchangedProposal';

const PASSAGE = 'When the fog lifted, the harbour was exactly as empty as she had feared.';
const REORDERED = 'The harbour was exactly as empty as she had feared when the fog lifted.';

const TURN = {
  identity: { status: 'verified' as const, memberId: 'm1' },
  threadId: 'th1', currentTurnIndex: 2,
  declaredAct: 'discourse' as const, currentDirectionId: null, exchangeId: 'ex1', sanctuary: false,
  /* Widest latitude, so the scope law is not what decides these cases. */
  scope: { latitude: 3 as const, mayRemoveParagraphs: false },
  mayProposeImmediately: true,
  proposalPolicy: 'allow' as const,
};
const prov = { provider: 'anthropic', model: 'mdl', reportedModel: 'mdl', modelAgreement: 'agreed', latencyMs: 1 };
const reply = (input: unknown) => ({
  ok: true,
  result: { content: [{ type: 'tool_use', name: 'editorial_outcome', input }], usage: { inputTokens: 1, outputTokens: 1 }, provenance: prov },
});
const proposing = (replacementText: string) => reply({
  kind: 'reply_with_proposal', reply: 'I moved the fog to the end so the emptiness lands first.',
  proposal: { replacementText, rationale: 'Editorial purpose: Emphasis. The harbour arrives first.' },
});
const assembled = (extra: Record<string, unknown> = {}) => ({
  ok: true, chainId: 'c1', manuscriptId: 'w1', blocks: [], invokedAgainstVersionId: null,
  locusText: PASSAGE, locusScopeKind: 'passage', authorSample: '', hasPriorMaiaTurn: true, ...extra,
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  fakeQuery.mockImplementation((sql: string) => (sql === WORK_REVISION_PAUSE_SQL
    ? Promise.resolve({ rows: [{ paused: false }] })
    : Promise.resolve({ rows: [{ body: 'Show me an edit.' }] })));
  fakeAssemble.mockResolvedValue(assembled());
  fakeBoundary.mockResolvedValue({ kind: 'may_cross' });
  fakeConfirm.mockResolvedValue(true);
  fakePersist.mockResolvedValue({ ok: true, turnIndex: 3, reply: 'ok', direction: null, version: { id: 'v1' } });
});

describe('unchanged-proposal law · runEditorialTurn', () => {
  test('a first proposal identical to the passage is refused in the writer’s terms and never persisted', async () => {
    fakeStructured.mockResolvedValue(proposing(PASSAGE));
    const r = await runEditorialTurn(TURN);
    expect(r).toMatchObject({ ok: false, reason: 'unchanged_editorial_proposal', detail: UNCHANGED_PROPOSAL_DETAIL });
    expect(fakePersist).not.toHaveBeenCalled();
    /* The model was asked: this is a refusal of what came back, not a pre-flight block. */
    expect(fakeStructured).toHaveBeenCalledTimes(1);
  });

  test('NEGATIVE: a reorder of the same words is a real edit and is persisted', async () => {
    fakeStructured.mockResolvedValue(proposing(REORDERED));
    const r = await runEditorialTurn(TURN);
    expect(r).not.toMatchObject({ reason: 'unchanged_editorial_proposal' });
    expect(fakePersist).toHaveBeenCalledTimes(1);
  });

  test('NEGATIVE: a whitespace-only difference is not refused by this law (exact bytes only)', async () => {
    fakeStructured.mockResolvedValue(proposing(PASSAGE + ' '));
    const r = await runEditorialTurn(TURN);
    expect(r).not.toMatchObject({ reason: 'unchanged_editorial_proposal' });
  });

  test('NEGATIVE: when the page has moved on, wording equal to the original is a restoration and is not refused', async () => {
    fakeAssemble.mockResolvedValue(assembled({ locusPresentNow: false }));
    fakeStructured.mockResolvedValue(proposing(PASSAGE));
    const r = await runEditorialTurn(TURN);
    expect(r).not.toMatchObject({ reason: 'unchanged_editorial_proposal' });
    expect(fakePersist).toHaveBeenCalledTimes(1);
  });

  test('the page still reading the passage (true), or its state unknown (absent), both keep the law', async () => {
    fakeAssemble.mockResolvedValue(assembled({ locusPresentNow: true }));
    fakeStructured.mockResolvedValue(proposing(PASSAGE));
    expect(await runEditorialTurn(TURN)).toMatchObject({ ok: false, reason: 'unchanged_editorial_proposal' });
    fakeAssemble.mockResolvedValue(assembled());
    expect(await runEditorialTurn(TURN)).toMatchObject({ ok: false, reason: 'unchanged_editorial_proposal' });
    expect(fakePersist).not.toHaveBeenCalled();
  });

  test('a reply with no proposal is untouched by this law', async () => {
    fakeStructured.mockResolvedValue(reply({ kind: 'reply_only', reply: 'What should the reader feel first?' }));
    const r = await runEditorialTurn(TURN);
    expect(r).not.toMatchObject({ reason: 'unchanged_editorial_proposal' });
  });
});
