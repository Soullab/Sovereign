/**
 * The unchanged-proposal law at runtime (founder rulings 2026-12-01 and 2026-12-02).
 * The REAL runEditorialTurn, providers mocked (the harness of workRevisionPauseRuntime.test.ts).
 * No model, no database, no network: this proves the seam's behaviour, not MAIA's. `assembly`
 * is mocked, so nothing here tests how the passage text is read from the Work.
 *
 * Laws:
 *  - a proposal byte-identical to the passage is WITHHELD as an edit, and MAIA's reply is KEPT:
 *    the turn succeeds and what is persisted is `reply_only`: her exact reply, then a Studio note
 *    saying no edit was added, in the stored turn itself;
 *  - it holds for a FIRST proposal (no predecessor), where the no-op law is silent;
 *  - NEGATIVE: a real edit (a reorder), and a whitespace-only difference, are persisted as
 *    proposals with no notice;
 *  - NEGATIVE: the no-op law still refuses the WHOLE turn; this change did not soften it.
 */
const fakeQuery = jest.fn();
const fakeAssemble = jest.fn();
const fakeBoundary = jest.fn();
const fakeStructured = jest.fn();
const fakeConfirm = jest.fn();
const fakePersist = jest.fn();
const fakeReadProposalWork = jest.fn();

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
jest.mock('../../proposalChain/proposalWork', () => ({ readProposalWork: (...a: unknown[]) => fakeReadProposalWork(...a) }));

import { runEditorialTurn } from '../turn';
import { WORK_REVISION_PAUSE_SQL } from '../workRevisionPause';
import { UNCHANGED_PROPOSAL_NOTE } from '../unchangedProposal';

const PASSAGE = 'When the fog lifted, the harbour was exactly as empty as she had feared.';
const REORDERED = 'The harbour was exactly as empty as she had feared when the fog lifted.';
const MAIA_REPLY = 'I moved the fog to the end so the emptiness lands first.';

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
  kind: 'reply_with_proposal', reply: MAIA_REPLY,
  proposal: { replacementText, rationale: 'Editorial purpose: Emphasis. The harbour arrives first.' },
});
const assembled = (extra: Record<string, unknown> = {}) => ({
  ok: true, chainId: 'c1', manuscriptId: 'w1', blocks: [], invokedAgainstVersionId: null,
  locusText: PASSAGE, locusScopeKind: 'passage', authorSample: '', hasPriorMaiaTurn: true, ...extra,
});
const persistedOutcome = () => (fakePersist.mock.calls[0]![0] as { outcome: { kind: string; reply: string; proposal?: unknown } }).outcome;

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  fakeQuery.mockImplementation((sql: string) => (sql === WORK_REVISION_PAUSE_SQL
    ? Promise.resolve({ rows: [{ paused: false }] })
    : Promise.resolve({ rows: [{ body: 'Show me an edit.' }] })));
  fakeAssemble.mockResolvedValue(assembled());
  fakeBoundary.mockResolvedValue({ kind: 'may_cross' });
  fakeConfirm.mockResolvedValue(true);
  fakePersist.mockResolvedValue({ ok: true, turnIndex: 3, reply: MAIA_REPLY, direction: null, version: null });
});

describe('unchanged-proposal law · runEditorialTurn', () => {
  test('a first proposal identical to the passage: the edit is withheld, MAIA’s reply is kept, the writer is told', async () => {
    fakeStructured.mockResolvedValue(proposing(PASSAGE));
    const r = await runEditorialTurn(TURN);
    expect(r).toMatchObject({ ok: true });
    expect(fakePersist).toHaveBeenCalledTimes(1);
    /* Her reply word for word, then the Studio's note, and no proposal: nothing a "No change to your words" card could be
       drawn from, and nothing left claiming an edit uncorrected after a reload. */
    expect(persistedOutcome()).toEqual({ kind: 'reply_only', reply: `${MAIA_REPLY}\n\n${UNCHANGED_PROPOSAL_NOTE}` });
    expect(persistedOutcome().reply.startsWith(MAIA_REPLY)).toBe(true);
    /* The predecessor read belongs to the no-op law, which is skipped here. */
    expect(fakeReadProposalWork).not.toHaveBeenCalled();
  });

  test('NEGATIVE: a reorder of the same words is a real edit: persisted as a proposal, with no notice', async () => {
    fakeStructured.mockResolvedValue(proposing(REORDERED));
    const r = await runEditorialTurn(TURN);
    expect(r).toMatchObject({ ok: true });
    expect(persistedOutcome()).toMatchObject({ kind: 'reply_with_proposal', reply: MAIA_REPLY, proposal: { replacementText: REORDERED } });
  });

  test('NEGATIVE: a whitespace-only difference is not caught (exact bytes only): it stays a proposal', async () => {
    fakeStructured.mockResolvedValue(proposing(PASSAGE + ' '));
    const r = await runEditorialTurn(TURN);
    expect(r).toMatchObject({ ok: true });
    expect(persistedOutcome()).toMatchObject({ kind: 'reply_with_proposal', reply: MAIA_REPLY, proposal: { replacementText: PASSAGE + ' ' } });
  });

  test('a reply with no proposal is persisted exactly as it came, with no note', async () => {
    fakeStructured.mockResolvedValue(reply({ kind: 'reply_only', reply: 'What should the reader feel first?' }));
    const r = await runEditorialTurn(TURN);
    expect(r).toMatchObject({ ok: true });
    expect(persistedOutcome()).toEqual({ kind: 'reply_only', reply: 'What should the reader feel first?' });
  });

  test('NEGATIVE: the no-op law is not softened: a repeat of MAIA’s own preceding proposal still refuses the whole turn', async () => {
    fakeAssemble.mockResolvedValue(assembled({ invokedAgainstVersionId: 'v-prev' }));
    fakeReadProposalWork.mockResolvedValue({ ok: true, work: { chain: {}, versions: [], focused: { id: 'v-prev', author: 'maia', replacementText: REORDERED } } });
    fakeStructured.mockResolvedValue(proposing(REORDERED));
    const r = await runEditorialTurn(TURN);
    expect(r).toMatchObject({ ok: false, reason: 'noop_editorial_adjustment' });
    expect(fakePersist).not.toHaveBeenCalled();
  });
});
