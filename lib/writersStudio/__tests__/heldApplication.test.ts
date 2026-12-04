/** Which conversation's Undo stays reachable (founder 2026-12-03: another conversation's working Undo is not dropped). */
import { nextHeldApplication, type HeldCandidate } from '../heldApplication';

const t = (threadId: string, application: HeldCandidate['application'] = null, targetSectionId = 's1'): HeldCandidate =>
  ({ threadId, targetSectionId, application });
const canUndo = { undone: false, canUndo: true };
const pastUndo = { undone: false, canUndo: false };
const undone = { undone: true, canUndo: false };

it('leaving a conversation whose edit can be undone holds that conversation', () => {
  const a = t('a', canUndo);
  expect(nextHeldApplication({ previous: a, incoming: t('b'), held: null })).toBe(a);
  expect(nextHeldApplication({ previous: a, incoming: t('b', canUndo), held: t('z', canUndo) })).toBe(a);
});

it('⛔ an incoming conversation whose edit can no longer be undone does NOT drop the held Undo', () => {
  const held = t('a', canUndo);
  expect(nextHeldApplication({ previous: t('b'), incoming: t('c', pastUndo), held })).toBe(held);
  expect(nextHeldApplication({ previous: null, incoming: t('c', pastUndo), held })).toBe(held);
});

it('an incoming conversation that brings its own working Undo replaces the held one', () => {
  expect(nextHeldApplication({ previous: t('b'), incoming: t('c', canUndo), held: t('a', canUndo) })).toBeNull();
});

it('an incoming conversation in ANOTHER section lets the held one go, as before: it is not that passage’s earlier wording', () => {
  expect(nextHeldApplication({ previous: null, incoming: t('c', pastUndo, 's2'), held: t('a', canUndo) })).toBeNull();
});

it('a previous conversation with no section recorded is held beside another with none, as before', () => {
  const a = { threadId: 'a', targetSectionId: null, application: canUndo };
  expect(nextHeldApplication({ previous: a, incoming: { threadId: 'b', targetSectionId: null }, held: null })).toBe(a);
});

it('binding the held conversation itself takes it off the side', () => {
  expect(nextHeldApplication({ previous: t('b'), incoming: t('a', pastUndo), held: t('a', canUndo) })).toBeNull();
});

it.each([
  ['no application', t('c')],
  ['an undone application', t('c', undone)],
])('an incoming conversation with %s leaves the held one as it was', (_n, incoming) => {
  const held = t('a', canUndo);
  expect(nextHeldApplication({ previous: t('b'), incoming, held })).toBe(held);
  expect(nextHeldApplication({ previous: t('b'), incoming, held: null })).toBeNull();
});

it.each([
  ['in another section', t('a', canUndo, 's2')],
  ['whose edit is past Undo', t('a', pastUndo)],
  ['whose edit was undone', t('a', undone)],
  ['that is the incoming one', t('b', canUndo)],
])('⛔ a previous conversation %s is not held', (_n, previous) => {
  expect(nextHeldApplication({ previous, incoming: t('b'), held: null })).toBeNull();
});
