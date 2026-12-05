/**
 * An accepted edit stands on the page, at the turn runtime (founder rulings 2026-12-02, #1800 comment 7350608769).
 * The REAL runEditorialTurn, providers mocked (the harness of workRevisionPauseRuntime.test.ts). `assembly` is mocked:
 * how the standing edit is established is proven in standingAssembly.test.ts; this proves what the turn does with it.
 *
 * Laws:
 *  - the conversation continues AND MAIA may propose again: the schema offers the proposal kind;
 *  - she is told the edit stands and that a further proposal replaces what the page reads;
 *  - Undo is mentioned only when the server established it is possible;
 *  - the edit laws measure against the STANDING wording: a proposal equal to it is "no edit", while a proposal equal to
 *    the writer's ORIGINAL wording is a real change (it would put the original back) and is kept as a proposal;
 *  - the Work-wide "MAIA asks, never rewrites" setting still outranks all of it;
 *  - NEGATIVE: with no standing edit, the instruction is absent.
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
import { acceptedEditChangedInstruction, acceptedEditPlaceUnconfirmedInstruction, standingEditInstruction } from '../appliedEditStands';

const ORIGINAL = 'The harbour woke slowly,';
const STANDING = 'The harbour woke slowly, boat by boat,';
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

const proposing = (replacementText: string) => reply({
  kind: 'reply_with_proposal', reply: 'Try this.',
  proposal: { replacementText, rationale: 'Editorial purpose: Pace. Because.' },
});
const persisted = () => (fakePersist.mock.calls[0]![0] as { outcome: { kind: string; reply: string; proposal?: { replacementText: string } } }).outcome;
const standing = (canUndo: boolean) => assembled({ locusText: STANDING, standing: { versionId: 'v1', canUndo } });

describe('an accepted edit stands on the page', () => {
  beforeEach(() => fakeAssemble.mockResolvedValue(standing(true)));

  test('the conversation continues and a further proposal is on offer', async () => {
    fakeStructured.mockResolvedValue(reply({ kind: 'reply_only', reply: 'Then the boats are doing the waking now.' }));
    const r = await runEditorialTurn(TURN);
    expect(r).toMatchObject({ ok: true });
    expect(kinds()).toContain('reply_with_proposal');
    expect(persisted()).toEqual({ kind: 'reply_only', reply: 'Then the boats are doing the waking now.' });
  });

  test('MAIA is told the edit stands and that a further proposal replaces what the page reads', async () => {
    fakeStructured.mockResolvedValue(reply({ kind: 'reply_only', reply: 'Yes.' }));
    await runEditorialTurn(TURN);
    expect(system()).toContain(standingEditInstruction(true));
    expect(system()).toContain('your proposal replaces the wording that stands on the page now');
    expect(system()).toContain('Undo is available now and steps back through the edits they accepted here, most recent first');
    expect(system()).not.toContain('original wording.');
  });

  test('⛔ Undo is not offered when the server has not established it is possible', async () => {
    fakeAssemble.mockResolvedValue(standing(false));
    fakeStructured.mockResolvedValue(reply({ kind: 'reply_only', reply: 'Yes.' }));
    await runEditorialTurn(TURN);
    expect(system()).toContain('Do not tell them to press Undo');
    expect(system()).not.toContain('Undo is available now');
  });

  test('the edit laws measure against the standing wording: proposing it again is "no edit", kept as a reply', async () => {
    fakeStructured.mockResolvedValue(proposing(STANDING));
    const r = await runEditorialTurn(TURN);
    expect(r).toMatchObject({ ok: true });
    expect(persisted().kind).toBe('reply_only');
    expect(persisted().reply).toContain('no edit was added here');
  });

  test('...and a proposal that puts the ORIGINAL wording back is a real change, kept as a proposal', async () => {
    /* No predecessor named: the separate no-op law (its own suite) has nothing to compare and reads no chain here. */
    fakeAssemble.mockResolvedValue({ ...standing(true), invokedAgainstVersionId: null });
    fakeStructured.mockResolvedValue(proposing(ORIGINAL));
    const r = await runEditorialTurn(TURN);
    expect(r).toMatchObject({ ok: true });
    expect(persisted()).toMatchObject({ kind: 'reply_with_proposal', proposal: { replacementText: ORIGINAL } });
  });

  test('the Work-wide "MAIA asks, never rewrites" setting outranks it: that instruction is given, this one is not', async () => {
    db(true);
    fakeStructured.mockResolvedValue(reply({ kind: 'reply_only', reply: 'What do you want the reader to feel?' }));
    await runEditorialTurn(TURN);
    expect(system()).toContain('THE WRITER HAS CHOSEN "MAIA ASKS, NEVER REWRITES"');
    expect(system()).not.toContain('THE WRITER HAS TAKEN AN EDIT FROM THIS CONVERSATION ONTO THE PAGE');
    expect(kinds()).toEqual(['reply_only']);
  });
});

/* Review 2026-12-03: after a hand change the server applies nothing, so MAIA offers nothing that would be refused. */
describe('an accepted edit was changed by hand afterwards', () => {
  beforeEach(() => fakeAssemble.mockResolvedValue(assembled({ acceptedEditChangedByHand: true })));

  test('the conversation continues, reply-only whatever the client declares, and MAIA is told why', async () => {
    fakeStructured.mockResolvedValue(reply({ kind: 'reply_only', reply: 'Select the line as it reads now and I will work on that.' }));
    const r = await runEditorialTurn({ ...TURN, proposalPolicy: 'allow' });
    expect(r).toMatchObject({ ok: true });
    expect(kinds()).toEqual(['reply_only']);
    expect(system()).toContain(acceptedEditChangedInstruction());
    expect(system()).toContain('ask them to select the passage as it reads now');
    expect(system()).not.toContain('THE WRITER HAS TAKEN AN EDIT FROM THIS CONVERSATION ONTO THE PAGE');
  });

  test('⛔ a proposal that comes back anyway is refused and never persisted', async () => {
    fakeStructured.mockResolvedValue(proposing('The harbour woke, boat by boat,'));
    const r = await runEditorialTurn(TURN);
    expect(r).toMatchObject({ ok: false, reason: 'proposal_policy_reply_only' });
    expect(fakePersist).not.toHaveBeenCalled();
  });
});

/* Walk 2026-12-04: the text AROUND the passage changed. The gate is the same; what MAIA is told is true. */
describe('the text around an accepted edit was changed, so its place is unconfirmed', () => {
  beforeEach(() => fakeAssemble.mockResolvedValue(
    assembled({ acceptedEditChangedByHand: true, acceptedEditPlaceUnconfirmed: true })));

  test('reply-only whatever the client declares, and MAIA is told not to say the writer changed the passage', async () => {
    fakeStructured.mockResolvedValue(reply({ kind: 'reply_only', reply: 'We can keep talking here.' }));
    const r = await runEditorialTurn({ ...TURN, proposalPolicy: 'allow' });
    expect(r).toMatchObject({ ok: true });
    expect(kinds()).toEqual(['reply_only']);
    expect(system()).toContain(acceptedEditPlaceUnconfirmedInstruction());
    expect(system()).toContain('Do not say they changed the passage');
    expect(system()).toContain('That is all that is established');
    expect(system()).toContain('take their word for it');
    /* ⛔ Not asserted as fact: the same reading results when the passage was rewritten (review 2026-12-04). */
    expect(system()).not.toMatch(/HAS SINCE CHANGED THE TEXT AROUND/);
    expect(system()).toContain('start a new conversation on the passage as it reads now');
    expect(system()).not.toContain(acceptedEditChangedInstruction());
    expect(system()).not.toContain('HAS SINCE CHANGED THE PASSAGE BY HAND');
  });

  test('⛔ a proposal that comes back anyway is refused and never persisted', async () => {
    fakeStructured.mockResolvedValue(proposing('The harbour woke, boat by boat,'));
    const r = await runEditorialTurn(TURN);
    expect(r).toMatchObject({ ok: false, reason: 'proposal_policy_reply_only' });
    expect(fakePersist).not.toHaveBeenCalled();
  });

  test('the Work-wide "MAIA asks, never rewrites" setting outranks it', async () => {
    db(true);
    fakeStructured.mockResolvedValue(reply({ kind: 'reply_only', reply: 'What do you want here?' }));
    await runEditorialTurn(TURN);
    expect(system()).not.toContain(acceptedEditPlaceUnconfirmedInstruction());
  });
});

describe('NEGATIVE: no accepted edit stands', () => {
  test('the instruction is absent, and proposing the original passage again is "no edit"', async () => {
    fakeAssemble.mockResolvedValue(assembled());
    fakeStructured.mockResolvedValue(proposing(ORIGINAL));
    await runEditorialTurn(TURN);
    expect(system()).not.toContain('THE WRITER HAS TAKEN AN EDIT FROM THIS CONVERSATION ONTO THE PAGE');
    expect(persisted().kind).toBe('reply_only');
  });
});
