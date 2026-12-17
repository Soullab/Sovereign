/**
 * Which accepted edit stands (founder rulings 2026-12-02). Pure rule; no database.
 * ⛔ What must be ABSENT: an older edit standing while a newer one does, and anything standing once all are undone.
 */
import { newestApplicationOf, standingApplicationOf, type AcceptedApplication } from '../standingApplication';

const app = (id: string, resultingVersion: number, undoneTo: number | null = null, hasSnapshot = true): AcceptedApplication => ({
  authorizationId: id, versionId: `v-${id}`, resultingVersion, hasSnapshot,
  undone: undoneTo !== null, undoneToVersion: undoneTo,
});

describe('standingApplicationOf', () => {
  it('nothing accepted: nothing stands', () => {
    expect(standingApplicationOf([])).toBeNull();
  });

  it('one accepted edit stands, settled at its own version (the behaviour before the ruling)', () => {
    expect(standingApplicationOf([app('a', 7)])).toEqual({ application: app('a', 7), settledAtVersion: 7 });
  });

  it('one accepted edit, undone: nothing stands', () => {
    expect(standingApplicationOf([app('a', 7, 8)])).toBeNull();
  });

  it('two accepted edits: the newer stands, whatever order the rows arrive in', () => {
    const rows = [app('a', 7), app('b', 9)];
    expect(standingApplicationOf(rows)?.application.authorizationId).toBe('b');
    expect(standingApplicationOf([...rows].reverse())?.application.authorizationId).toBe('b');
    expect(standingApplicationOf(rows)?.settledAtVersion).toBe(9);
  });

  it('the newer undone: the older stands again, settled where that Undo left the draft', () => {
    expect(standingApplicationOf([app('a', 7), app('b', 9, 10)]))
      .toEqual({ application: app('a', 7), settledAtVersion: 10 });
  });

  it('several newer edits applied and undone since: settled at the NEWEST of those undos', () => {
    /* a at 7; b applied 9, undone to 10; c applied 11, undone to 12. */
    expect(standingApplicationOf([app('a', 7), app('b', 9, 10), app('c', 11, 12)])?.settledAtVersion).toBe(12);
  });

  it('⛔ an older edit never stands while a newer one does', () => {
    const standing = standingApplicationOf([app('a', 7), app('b', 9, 10), app('c', 11)]);
    expect(standing?.application.authorizationId).toBe('c');
  });

  it('all undone, back to the original: nothing stands', () => {
    expect(standingApplicationOf([app('a', 7, 12), app('b', 9, 10)])).toBeNull();
  });

  it('⛔ an undone edit whose Undo version is unknown establishes nothing', () => {
    const broken: AcceptedApplication = { ...app('b', 9), undone: true, undoneToVersion: null };
    expect(standingApplicationOf([app('a', 7), broken])).toBeNull();
  });

  it('an edit with no recovery snapshot can still stand; whether it can be undone is the caller\'s question', () => {
    expect(standingApplicationOf([app('a', 7, null, false)])?.application.hasSnapshot).toBe(false);
  });
});

describe('newestApplicationOf', () => {
  it('the newest whatever its state, or null', () => {
    expect(newestApplicationOf([])).toBeNull();
    expect(newestApplicationOf([app('a', 7), app('b', 9, 10)])?.authorizationId).toBe('b');
  });
});
