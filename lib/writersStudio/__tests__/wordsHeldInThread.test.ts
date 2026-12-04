import { wordsHeldInThread } from '../wordsHeldInThread';

const thread = { turns: [{ turnIndex: 0, speaker: 'author' }, { turnIndex: 1, speaker: 'maia' }, { turnIndex: 2, speaker: 'author' }] };

test('the conversation holds the writer\'s turn the server named', () => {
  expect(wordsHeldInThread(thread, 2)).toBe(true);
});
test('⛔ not a turn the reading lacks, MAIA\'s turn, no reading, or no index', () => {
  expect(wordsHeldInThread(thread, 3)).toBe(false);
  expect(wordsHeldInThread(thread, 1)).toBe(false);
  expect(wordsHeldInThread(null, 2)).toBe(false);
  expect(wordsHeldInThread(thread, undefined)).toBe(false);
  expect(wordsHeldInThread(thread, 2.5)).toBe(false);
});
