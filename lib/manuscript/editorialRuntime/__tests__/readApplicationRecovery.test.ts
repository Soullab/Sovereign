/**
 * What a conversation's thread reports about its accepted edits (founder rulings 2026-12-02; review 2026-12-02).
 * The REAL readApplicationRecovery, database mocked.
 *
 * Laws:
 *  - the edit that STANDS is reported (newest not undone), not merely the newest;
 *  - Undo is offered only when Undo would be admitted: snapshot, draft where the conversation left it, AND the section
 *    still reading exactly what that edit left;
 *  - nothing standing: the newest, undone, never undoable;
 *  - both reads are member-scoped.
 */
const fakeQuery = jest.fn();
jest.mock('@/lib/db/postgres', () => ({
  query: (...a: unknown[]) => fakeQuery(...a),
  transaction: () => { throw new Error('not used'); },
}));

import { readApplicationRecovery, standingWordingForOfferingBack, standingWordingInPlace } from '../recovery';

const ORIGINAL = 'The harbour woke slowly,';
const WORDING = 'The harbour woke, boat by boat,';
const BEFORE = `Morning came. ${ORIGINAL} and the salt caught the light.`;
const AFTER = `Morning came. ${WORDING} and the salt caught the light.`;
const PAGE = { after_body: AFTER, before_body: BEFORE, replaced: ORIGINAL, formulation: WORDING, text: AFTER, heading: null as string | null };
const app = (id: string, versionId: string, resulting: number, extra: Record<string, unknown> = {}) => ({
  id, proposal_version_id: versionId, resulting_version: resulting, undone_at: null, undone_to_version: null,
  current_version: 6, has_snapshot: true, last_idempotency_op: null, last_idempotency_response: null, ...extra,
});
function db(rows: unknown[], page: typeof PAGE | null = PAGE) {
  fakeQuery.mockImplementation((sql: string) => Promise.resolve({
    rows: sql.includes('r.after_body, r.before_body') ? (page ? [page] : []) : rows,
  }));
}
beforeEach(() => jest.clearAllMocks());

test('two accepted edits: the newer one stands and can be undone', async () => {
  db([app('a2', 'v2', 6), app('a1', 'v1', 5)]);
  expect(await readApplicationRecovery('m1', 'th1')).toEqual({
    authorizationId: 'a2', versionId: 'v2', resultingVersion: 6, undone: false, canUndo: true, atItsPlace: true });
});

test('the newer one was undone: the older one stands, and can be undone where that Undo left the draft', async () => {
  db([app('a2', 'v2', 6, { undone_at: new Date(), undone_to_version: 7, current_version: 7 }),
    app('a1', 'v1', 5, { current_version: 7 })]);
  expect(await readApplicationRecovery('m1', 'th1')).toMatchObject({ authorizationId: 'a1', versionId: 'v1', undone: false, canUndo: true });
});

test('⛔ the section no longer reads what the standing edit left: it stands, but Undo is not offered', async () => {
  db([app('a1', 'v1', 6)], { ...PAGE, text: `${AFTER} A line added by hand.` });
  /* ...and it still stands at its place: the hand change was elsewhere in the section. */
  expect(await readApplicationRecovery('m1', 'th1')).toMatchObject({ authorizationId: 'a1', undone: false, canUndo: false, atItsPlace: true });
});

test('⛔ the draft has moved on: Undo is not offered, though the edit still stands at its place', async () => {
  db([app('a1', 'v1', 5, { current_version: 9 })]);
  expect(await readApplicationRecovery('m1', 'th1')).toMatchObject({ undone: false, canUndo: false, atItsPlace: true });
});

test('⛔ there is no snapshot: Undo is not offered, the page is not read, and the place is reported as not known', async () => {
  db([app('a1', 'v1', 6, { has_snapshot: false })]);
  const r = await readApplicationRecovery('m1', 'th1');
  expect(r).toMatchObject({ undone: false, canUndo: false });
  expect(r).not.toHaveProperty('atItsPlace');
  expect(fakeQuery).toHaveBeenCalledTimes(1);
});

/* Founder 2026-12-03: identical words elsewhere are not the passage. */
describe('the standing wording counts only where the edit put it', () => {
  test.each([
    ['changed by hand at its place, and the same words stand once elsewhere',
      `Morning came. The harbour stirred, and the salt caught the light. Later: ${WORDING} again.`],
    ['changed by hand and gone', 'Morning came. The harbour stirred, and the salt caught the light.'],
    ['on the page twice', `${AFTER} ${WORDING}`],
  ])('⛔ %s: not at its place, and Undo is not offered', async (_n, text) => {
    db([app('a1', 'v1', 6)], { ...PAGE, text });
    expect(await readApplicationRecovery('m1', 'th1')).toMatchObject({ canUndo: false, atItsPlace: false });
  });

  test.each([
    ['a word changed right before it', `Morning broke. ${WORDING} and the salt caught the light.`],
    ['a typo fixed right after it', `Morning came. ${WORDING} and then the salt caught the light.`],
  ])('a hand change BESIDE the passage (%s) leaves it at its place', async (_n, text) => {
    db([app('a1', 'v1', 6)], { ...PAGE, text });
    expect(await readApplicationRecovery('m1', 'th1')).toMatchObject({ atItsPlace: true });
  });

  test('a change far from the passage leaves it at its place', async () => {
    db([app('a1', 'v1', 6)], { ...PAGE, text: `A new first line, added by hand. ${AFTER} And a new last line.` });
    expect(await readApplicationRecovery('m1', 'th1')).toMatchObject({ atItsPlace: true });
  });
});

test('⛔ the section cannot be read: Undo is not offered', async () => {
  db([app('a1', 'v1', 6)], null);
  expect(await readApplicationRecovery('m1', 'th1')).toMatchObject({ canUndo: false });
});

test('everything undone: the newest is reported, undone, never undoable', async () => {
  db([app('a2', 'v2', 6, { undone_at: new Date(), undone_to_version: 7, current_version: 8 }),
    app('a1', 'v1', 5, { undone_at: new Date(), undone_to_version: 8, current_version: 8 })]);
  expect(await readApplicationRecovery('m1', 'th1')).toEqual({
    authorizationId: 'a2', versionId: 'v2', resultingVersion: 6, undone: true, canUndo: false });
});

test('no accepted edit: null', async () => {
  db([]);
  expect(await readApplicationRecovery('m1', 'th1')).toBeNull();
});

test('both reads are scoped to the member in the statement', async () => {
  db([app('a1', 'v1', 6)]);
  await readApplicationRecovery('m1', 'th1');
  const [first, second] = fakeQuery.mock.calls as [string, unknown[]][];
  expect(first[0]).toContain('t.member_id = $2'); expect(first[1]).toEqual(['th1', 'm1']);
  expect(second[0]).toContain('a.member_id = $2'); expect(second[1]).toEqual(['a1', 'm1']);
});

/* Founder 2026-12-03 ("Yes, offer it back"): what a selection of the passage as it now reads is compared with. */
describe('standingWordingInPlace', () => {
  const withWording = (rows: unknown[], page: typeof PAGE | null = PAGE) => {
    fakeQuery.mockImplementation((sql: string) => Promise.resolve({
      rows: sql.includes('r.after_body, r.before_body') ? (page ? [page] : []) : rows,
    }));
  };
  test('the standing edit is on the page, in place: its wording, even when it can no longer be undone', async () => {
    withWording([app('a1', 'v1', 5, { current_version: 9 })]);
    expect(await standingWordingInPlace('m1', 'th1')).toBe(WORDING);
    const last = fakeQuery.mock.calls.at(-1) as [string, unknown[]];
    expect(last[0]).toContain('a.member_id = $2'); expect(last[1]).toEqual(['a1', 'm1']);
    /* Two statements, not three: the wording comes from the page read it already made. */
    expect(fakeQuery).toHaveBeenCalledTimes(2);
  });
  test.each([
    ['nothing was accepted', [], PAGE],
    ['the edit was undone', [app('a1', 'v1', 6, { undone_at: new Date(), undone_to_version: 7, current_version: 7 })], PAGE],
    ['the edit was changed by hand', [app('a1', 'v1', 6)], { ...PAGE, text: 'Morning came. The harbour stirred, and the salt caught the light.' }],
    ['the same words stand only elsewhere', [app('a1', 'v1', 6)], { ...PAGE, text: `Morning came. The harbour stirred, and the salt caught the light. Later: ${WORDING} again.` }],
    ['there is no snapshot to know the place by', [app('a1', 'v1', 6, { has_snapshot: false })], PAGE],
  ])('⛔ %s: null', async (_n, rows, page) => {
    withWording(rows, page);
    expect(await standingWordingInPlace('m1', 'th1')).toBeNull();
  });
});

/* Walk 2026-12-04 (#1800 comment 7426112830): the writer changed text on BOTH sides of an untouched passage, one of
   them within the anchor's reach. The place check refuses; that is not "the passage was changed". */
describe('the text AROUND the passage changed: its place is unconfirmed, and that is said as itself', () => {
  const BOTH_SIDES = `Dawn. Morning came. ${WORDING} and then the salt caught the light.`;
  const NEAR_BEFORE_FAR_AFTER = `Morning broke. ${WORDING} and the salt caught the light. Nobody spoke.`;

  test.each([
    ['before (anywhere) and after within the anchor', BOTH_SIDES],
    ['before within the anchor and after (anywhere)', NEAR_BEFORE_FAR_AFTER],
  ])('%s: not at its place, the wording once on the page, place unconfirmed', async (_n, text) => {
    db([app('a1', 'v1', 6)], { ...PAGE, text });
    expect(await readApplicationRecovery('m1', 'th1')).toMatchObject({
      canUndo: false, atItsPlace: false, placeUnconfirmed: true });
  });

  test.each([
    ['the wording is gone', 'Morning came. The harbour stirred, and the salt caught the light.'],
    ['the wording is on the page twice', `${AFTER} ${WORDING}`],
  ])('⛔ %s: that is not this state', async (_n, text) => {
    db([app('a1', 'v1', 6)], { ...PAGE, text });
    const out = await readApplicationRecovery('m1', 'th1');
    expect(out).toMatchObject({ atItsPlace: false });
    expect(out).not.toHaveProperty('placeUnconfirmed');
  });

  test('⛔ never together with "at its place", and never without a snapshot', async () => {
    db([app('a1', 'v1', 6)]);
    expect(await readApplicationRecovery('m1', 'th1')).not.toHaveProperty('placeUnconfirmed');
    db([app('a1', 'v1', 6, { has_snapshot: false })]);
    expect(await readApplicationRecovery('m1', 'th1')).not.toHaveProperty('placeUnconfirmed');
  });

  test('⛔ the snapshot cannot place the passage (the replaced text is not once in it): not this state', async () => {
    /* Nothing to compare the surroundings with, so nothing is said about them (review 2026-12-04). */
    db([app('a1', 'v1', 6)], { ...PAGE, before_body: `${BEFORE} ${ORIGINAL}`, text: `Dawn. ${AFTER} And on.` });
    const out = await readApplicationRecovery('m1', 'th1');
    expect(out).toMatchObject({ atItsPlace: false });
    expect(out).not.toHaveProperty('placeUnconfirmed');
  });

  test('⚠️ the guarded case reads the same: passage rewritten, identical words once elsewhere (disclosed, not hidden)', async () => {
    db([app('a1', 'v1', 6)], { ...PAGE,
      text: `Morning came. The harbour stirred, and the salt caught the light. Later: ${WORDING} again.` });
    expect(await readApplicationRecovery('m1', 'th1')).toMatchObject({ atItsPlace: false, placeUnconfirmed: true });
  });

  describe('standingWordingForOfferingBack', () => {
    test('in place: the wording', async () => {
      db([app('a1', 'v1', 6)]);
      expect(await standingWordingForOfferingBack('m1', 'th1')).toBe(WORDING);
    });
    test('place unconfirmed: the wording, so the earlier conversation can be offered back', async () => {
      db([app('a1', 'v1', 6)], { ...PAGE, text: BOTH_SIDES });
      expect(await standingWordingForOfferingBack('m1', 'th1')).toBe(WORDING);
      /* ...while the stricter reader, used where a place must be known, still says nothing. */
      expect(await standingWordingInPlace('m1', 'th1')).toBeNull();
    });
    test.each([
      ['nothing was accepted', [], PAGE],
      ['the edit was undone', [app('a1', 'v1', 6, { undone_at: new Date(), undone_to_version: 7, current_version: 7 })], PAGE],
      ['the wording is gone', [app('a1', 'v1', 6)], { ...PAGE, text: 'Morning came. The harbour stirred, and the salt caught the light.' }],
      ['the wording is on the page twice', [app('a1', 'v1', 6)], { ...PAGE, text: `${AFTER} ${WORDING}` }],
      ['there is no snapshot', [app('a1', 'v1', 6, { has_snapshot: false })], PAGE],
    ])('⛔ %s: null', async (_n, rows, page) => {
      db(rows as unknown[], page as typeof PAGE);
      expect(await standingWordingForOfferingBack('m1', 'th1')).toBeNull();
    });
  });
});
