/**
 * How assembly establishes the accepted edit that stands (founder rulings 2026-12-02, #1800 comment 7350608769).
 * The REAL assembleEditorialCognition. Mocked: the database, the section projection, the chain read, and the one
 * application reader (`readApplicationRecovery`, proven in readApplicationRecovery.test.ts).
 *
 * Laws:
 *  - original gone + a standing application whose wording is on the page exactly once: `standing` is reported, the
 *    locus text becomes that wording, and the locus block names that version;
 *  - ⛔ application order, not succession order: a LATER sibling that was never applied is not what stands;
 *  - ⛔ the wording absent, or on the page twice: nothing is established;
 *  - ⛔ the application undone, unreadable, or naming a version outside the chain: nothing is established;
 *  - an accepted edit that still CONTAINS the original words stands as itself (the fixture's first edit does);
 *  - ⛔ while the page reads the original and no accepted edit stands, the original law is untouched.
 */
const fakeQuery = jest.fn();
const fakeProjected = jest.fn();
const fakeWork = jest.fn();
const fakeRecovery = jest.fn();

jest.mock('@/lib/db/postgres', () => ({ query: (...a: unknown[]) => fakeQuery(...a) }));
jest.mock('../../ask/workContext', () => ({ loadProjectedSectionBody: (...a: unknown[]) => fakeProjected(...a) }));
jest.mock('../../proposalChain/proposalWork', () => ({ readProposalWork: (...a: unknown[]) => fakeWork(...a) }));
jest.mock('../recovery', () => ({ readApplicationRecovery: (...a: unknown[]) => fakeRecovery(...a) }));

import { assembleEditorialCognition } from '../assembly';

const ORIGINAL = 'The harbour woke slowly,';
const FIRST = 'The harbour woke slowly, boat by boat,';
const SECOND = 'The harbour woke, boat by boat,';
const page = (passage: string) => `Morning came. ${passage} and the salt caught the light.`;
const version = (id: string, replacementText: string, supersedes: string | null) => ({
  id, chainId: 'c1', supersedes, replacementText, author: 'maia' as const, authoredAt: '2026-12-02T10:00:00.000Z',
});
const INPUT = { memberId: 'm1', threadId: 'th1', currentTurnIndex: 6, declaredAct: 'discourse' as const, currentDirectionId: null };
const recovery = (versionId: string, extra: Record<string, unknown> = {}) => ({
  authorizationId: 'a1', versionId, resultingVersion: 5, undone: false, canUndo: true, ...extra,
});

beforeEach(() => {
  jest.clearAllMocks();
  fakeQuery.mockImplementation((sql: string) => Promise.resolve({
    rows: sql.includes('FROM ask_threads') ? [{ proposal_chain_id: 'c1' }] : [],
  }));
  fakeWork.mockResolvedValue({ ok: true, work: {
    chain: { id: 'c1', memberId: 'm1', locus: { workId: 'w1', draftId: 'd1', baseVersion: 4, targetSectionId: 's1', expectedText: ORIGINAL } },
    versions: [version('v1', FIRST, null), version('v2', SECOND, 'v1')],
    focused: null,
  } });
});

async function assemble() {
  const r = await assembleEditorialCognition(INPUT as never);
  if (!r.ok) throw new Error(r.reason);
  return { ...r, text: r.blocks.map((b) => b.text).join('\n') };
}

test('the standing edit is on the page once: it is what the conversation is about now', async () => {
  fakeProjected.mockResolvedValue({ body: page(FIRST) });
  fakeRecovery.mockResolvedValue(recovery('v1'));
  const r = await assemble();
  expect(r.standing).toEqual({ versionId: 'v1', canUndo: true });
  expect(r.locusText).toBe(FIRST);
  expect(r.text).toContain('it now reads version v1 below, exactly');
  expect(fakeRecovery).toHaveBeenCalledWith('m1', 'th1');
});

/* Founder 2026-12-03: identical words elsewhere are not the passage, and MAIA is not told the page reads the version. */
test('⛔ the wording is on the page once but NOT where the edit put it: nothing stands', async () => {
  fakeProjected.mockResolvedValue({ body: page(SECOND) });
  fakeRecovery.mockResolvedValue(recovery('v2', { atItsPlace: false }));
  const r = await assemble();
  expect(r.standing).toBeUndefined();
  expect(r.locusText).toBe(ORIGINAL);
  expect(r.text).not.toContain('it now reads version');
});

test('⛔ a standing edit changed by hand so only the ORIGINAL words survive inside it: MAIA is not told the page reads the original', async () => {
  fakeProjected.mockResolvedValue({ body: page('The harbour woke slowly, boat after boat,') });
  fakeRecovery.mockResolvedValue(recovery('v1', { atItsPlace: false, canUndo: false }));
  const r = await assemble();
  expect(r.standing).toBeUndefined();
  expect(r.acceptedEditChangedByHand).toBe(true);
  expect(r.text).toContain('What the page reads there now is not established.');
  expect(r.text).toContain('NO PROPOSAL OF YOURS CAN BE APPLIED HERE NOW');
  expect(r.text).not.toContain('The manuscript reads exactly this wording now.');
  expect(r.text).not.toContain('NO LONGER reads');
  expect(r.authorSample).toBe('');
});

/* Review 2026-12-03: MAIA must not be told the page does NOT read the original when the writer typed it back. */
test.each([
  ['the writer typed the ORIGINAL back by hand', page(ORIGINAL), recovery('v2', { atItsPlace: false, canUndo: false })],
  ['the standing wording is gone (changed by hand)', page('The harbour stirred,'), recovery('v1', { atItsPlace: false })],
  ['the standing wording is on the page twice', `${page(SECOND)} ${SECOND}`, recovery('v2', { atItsPlace: false })],
])('⛔ an accepted edit stands in the record but %s: nothing is claimed about the page, and no proposal can be applied', async (_n, body, rec) => {
  fakeProjected.mockResolvedValue({ body });
  fakeRecovery.mockResolvedValue(rec);
  const r = await assemble();
  expect(r.standing).toBeUndefined();
  expect(r.acceptedEditChangedByHand).toBe(true);
  expect(r.text).toContain('What the page reads there now is not established.');
  expect(r.text).not.toContain('The manuscript reads exactly this wording now.');
  expect(r.text).not.toContain('NO LONGER reads');
  expect(r.text).not.toContain('THIS IS THE ONLY TEXT ANY PROPOSAL OF YOURS REPLACES');
});

test('the place not known (an application older than snapshots): exact-once decides, as before', async () => {
  fakeProjected.mockResolvedValue({ body: page(SECOND) });
  fakeRecovery.mockResolvedValue(recovery('v2'));   // no atItsPlace field
  expect((await assemble()).standing?.versionId).toBe('v2');
});

test('whether Undo is possible is carried as the server read it', async () => {
  fakeProjected.mockResolvedValue({ body: page(FIRST) });
  fakeRecovery.mockResolvedValue(recovery('v1', { canUndo: false }));
  expect((await assemble()).standing).toEqual({ versionId: 'v1', canUndo: false });
});

test('⛔ application order, not succession order: the applied v1 stands, though v2 is the later version', async () => {
  fakeProjected.mockResolvedValue({ body: page(FIRST) });
  fakeRecovery.mockResolvedValue(recovery('v1'));
  const r = await assemble();
  expect(r.standing?.versionId).toBe('v1');
  expect(r.locusText).not.toBe(SECOND);
});

test.each([
  ['the application was undone', page(SECOND), recovery('v2', { undone: true, canUndo: false })],
  ['there is no application', page(SECOND), null],
  ['the application names a version outside this chain', page(SECOND), recovery('elsewhere')],
])('⛔ %s: nothing is established and the original law stands', async (_n, body, rec) => {
  fakeProjected.mockResolvedValue({ body });
  fakeRecovery.mockResolvedValue(rec);
  const r = await assemble();
  expect(r.standing).toBeUndefined();
  expect(r.locusText).toBe(ORIGINAL);
  expect(r.text).not.toContain('it now reads version');
  expect(r.text).toContain('THIS IS THE ONLY TEXT ANY PROPOSAL OF YOURS REPLACES');
});

test('⛔ the receipts cannot be read: nothing is established, and the turn is not refused', async () => {
  fakeProjected.mockResolvedValue({ body: page(SECOND) });
  fakeRecovery.mockRejectedValue(new Error('db down'));
  const r = await assemble();
  expect(r.standing).toBeUndefined();
  expect(r.locusText).toBe(ORIGINAL);
});

test('a second accepted edit that no longer contains the original stands the same way', async () => {
  fakeProjected.mockResolvedValue({ body: page(SECOND) });
  fakeRecovery.mockResolvedValue(recovery('v2'));
  const r = await assemble();
  expect(r.standing?.versionId).toBe('v2');
  expect(r.locusText).toBe(SECOND);
});

test.each([
  ['nothing was ever accepted', null],
  ['the accepted edit was undone', recovery('v1', { undone: true, canUndo: false })],
])('⛔ the page reads the original and %s: the original law, said as it always was', async (_n, rec) => {
  fakeProjected.mockResolvedValue({ body: page(ORIGINAL) });
  fakeRecovery.mockResolvedValue(rec);
  const r = await assemble();
  expect(r.standing).toBeUndefined();
  expect(r.locusText).toBe(ORIGINAL);
  expect(r.text).toContain('The manuscript reads exactly this wording now.');
});

/* Walk 2026-12-04: the text around the passage changed. Same gate; a true account of why. */
describe('the place is unconfirmed because the text AROUND the passage changed', () => {
  test('nothing stands and nothing can be applied, and MAIA is not told the passage was changed', async () => {
    fakeProjected.mockResolvedValue({ body: page(SECOND) });
    fakeRecovery.mockResolvedValue(recovery('v2', { atItsPlace: false, placeUnconfirmed: true, canUndo: false }));
    const r = await assemble();
    expect(r.standing).toBeUndefined();
    expect(r.acceptedEditChangedByHand).toBe(true);
    expect(r.acceptedEditPlaceUnconfirmed).toBe(true);
    expect(r.text).toContain('the Studio can no longer confirm the passage\'s place on the page');
    /* Which wording is which (review 2026-12-05): the printed text is the original; the accepted version is named,
       and only what is established about it is said. */
    expect(r.text).toContain('what the passage read BEFORE that edit, not what the edit put on the page');
    expect(r.text).toContain('The wording they accepted is version v2 below. The section reads that wording exactly once.');
    expect(r.text).toContain('whether that is still the same place on the page is not established');
    expect(r.text).not.toMatch(/now reads version|WHICH IS WHAT THE PAGE READS/);
    expect(r.text).toContain('do not say the writer changed the passage');
    /* ⛔ It does not assert what the writer did: the same reading results from a rewrite (review 2026-12-04). */
    expect(r.text).not.toMatch(/has since changed the text around/);
    expect(r.text).not.toContain('has since changed the passage by hand');
    expect(r.text).not.toContain('it now reads version');
  });

  test('⛔ the passage really was changed: the other account stands, and this one is absent', async () => {
    fakeProjected.mockResolvedValue({ body: page('The harbour stirred,') });
    fakeRecovery.mockResolvedValue(recovery('v1', { atItsPlace: false }));
    const r = await assemble();
    expect(r.acceptedEditChangedByHand).toBe(true);
    expect(r.acceptedEditPlaceUnconfirmed).toBeUndefined();
    expect(r.text).toContain('has since changed the passage by hand');
    expect(r.text).not.toContain('can no longer confirm the passage');
  });

  test('⛔ in place: neither account', async () => {
    fakeProjected.mockResolvedValue({ body: page(FIRST) });
    fakeRecovery.mockResolvedValue(recovery('v1', { atItsPlace: true }));
    const r = await assemble();
    expect(r.acceptedEditChangedByHand).toBeUndefined();
    expect(r.acceptedEditPlaceUnconfirmed).toBeUndefined();
  });
});
