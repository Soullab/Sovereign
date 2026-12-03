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

import { readApplicationRecovery } from '../recovery';

const AFTER = 'Morning came. The harbour woke, boat by boat, and the salt caught the light.';
const app = (id: string, versionId: string, resulting: number, extra: Record<string, unknown> = {}) => ({
  id, proposal_version_id: versionId, resulting_version: resulting, undone_at: null, undone_to_version: null,
  current_version: 6, has_snapshot: true, last_idempotency_op: null, last_idempotency_response: null, ...extra,
});
function db(rows: unknown[], page: { after_body: string; text: string; heading: string | null } | null = { after_body: AFTER, text: AFTER, heading: null }) {
  fakeQuery.mockImplementation((sql: string) => Promise.resolve({
    rows: sql.includes('r.after_body, s.text') ? (page ? [page] : []) : rows,
  }));
}
beforeEach(() => jest.clearAllMocks());

test('two accepted edits: the newer one stands and can be undone', async () => {
  db([app('a2', 'v2', 6), app('a1', 'v1', 5)]);
  expect(await readApplicationRecovery('m1', 'th1')).toEqual({
    authorizationId: 'a2', versionId: 'v2', resultingVersion: 6, undone: false, canUndo: true });
});

test('the newer one was undone: the older one stands, and can be undone where that Undo left the draft', async () => {
  db([app('a2', 'v2', 6, { undone_at: new Date(), undone_to_version: 7, current_version: 7 }),
    app('a1', 'v1', 5, { current_version: 7 })]);
  expect(await readApplicationRecovery('m1', 'th1')).toMatchObject({ authorizationId: 'a1', versionId: 'v1', undone: false, canUndo: true });
});

test('⛔ the section no longer reads what the standing edit left: it stands, but Undo is not offered', async () => {
  db([app('a1', 'v1', 6)], { after_body: AFTER, text: `${AFTER} A line added by hand.`, heading: null });
  expect(await readApplicationRecovery('m1', 'th1')).toMatchObject({ authorizationId: 'a1', undone: false, canUndo: false });
});

test.each([
  ['the draft has moved on', [app('a1', 'v1', 5, { current_version: 9 })]],
  ['there is no snapshot', [app('a1', 'v1', 6, { has_snapshot: false })]],
])('⛔ %s: Undo is not offered, and the page is not even read', async (_n, rows) => {
  db(rows);
  expect(await readApplicationRecovery('m1', 'th1')).toMatchObject({ undone: false, canUndo: false });
  expect(fakeQuery).toHaveBeenCalledTimes(1);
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
