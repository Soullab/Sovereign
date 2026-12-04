/**
 * Was a proposal offered on an accepted edit the writer has since undone? (walk 2026-12-03, item 3)
 * ⛔ What must be ABSENT: a mark on a proposal offered on the original wording, or on an edit that still stands.
 */
import { acceptedEditStandingAt, offeredOnUndoneEdit, type AcceptedEditAt } from '../offeredOnUndoneEdit';

const A = 'The harbour stirred.';
const C = 'The harbour rose.';
const edit = (wording: string, acceptedAt: number, undoneAt: number | null, resultingVersion = acceptedAt): AcceptedEditAt =>
  ({ wording, acceptedAt, undoneAt, resultingVersion });

describe('acceptedEditStandingAt', () => {
  it('nothing accepted yet: the original stood', () => {
    expect(acceptedEditStandingAt([], 50)).toBeNull();
    expect(acceptedEditStandingAt([edit(A, 100, null)], 50)).toBeNull();
  });
  it('the edit accepted before and not yet undone then', () => {
    expect(acceptedEditStandingAt([edit(A, 100, 300)], 200)?.wording).toBe(A);
  });
  it('an edit already undone by then did not stand', () => {
    expect(acceptedEditStandingAt([edit(A, 100, 150)], 200)).toBeNull();
  });
  it('⛔ of several, the newest by DRAFT VERSION, even when the times are in the other order', () => {
    expect(acceptedEditStandingAt([edit(A, 150, null, 7), edit(C, 100, null, 8)], 200)?.wording).toBe(C);
  });
  it('of several, the most recently accepted that still stood', () => {
    expect(acceptedEditStandingAt([edit(A, 100, null), edit(C, 150, null)], 200)?.wording).toBe(C);
    expect(acceptedEditStandingAt([edit(A, 100, null), edit(C, 150, 180)], 200)?.wording).toBe(A);
  });
});

describe('offeredOnUndoneEdit', () => {
  it('the walk: offered on A, then A undone and the original is back', () => {
    expect(offeredOnUndoneEdit(200, [edit(A, 100, 300)], null)).toBe(true);
  });
  it('⛔ offered on A and A still stands', () => {
    expect(offeredOnUndoneEdit(200, [edit(A, 100, null)], A)).toBe(false);
  });
  it('⛔ offered on the original, before anything was accepted, even after a later accept and Undo', () => {
    expect(offeredOnUndoneEdit(50, [edit(A, 100, 300)], null)).toBe(false);
  });
  it('⛔ offered after the Undo: it was offered on the restored original', () => {
    expect(offeredOnUndoneEdit(400, [edit(A, 100, 300)], null)).toBe(false);
  });
  it('⛔ A was undone, then the same wording was used again and stands: the proposal means what it meant', () => {
    expect(offeredOnUndoneEdit(200, [edit(A, 100, 300), edit(A, 400, null)], A)).toBe(false);
  });
  it('A was undone and a different edit stands now', () => {
    expect(offeredOnUndoneEdit(200, [edit(A, 100, 300), edit(C, 400, null)], C)).toBe(true);
  });
  it('⛔ an unreadable time marks nothing', () => {
    expect(offeredOnUndoneEdit(Number.NaN, [edit(A, 100, 300)], null)).toBe(false);
  });
});
