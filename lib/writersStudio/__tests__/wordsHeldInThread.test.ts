import fs from 'node:fs';
import path from 'node:path';
import { TURN_SHOWN_IN_FULL_LIMIT, wordsHeldInThread } from '../wordsHeldInThread';

const turn = (turnIndex: number, speaker: string, body = 'Tighten this.') => ({ turnIndex, speaker, body });
const thread = { turns: [turn(0, 'author'), turn(1, 'maia'), turn(2, 'author')] };
const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), 'utf8');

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
test('⛔ not a message the conversation shows shortened: the box keeps the only full copy on screen', () => {
  const long = { turns: [turn(0, 'author', 'x'.repeat(TURN_SHOWN_IN_FULL_LIMIT + 1))] };
  const atLimit = { turns: [turn(0, 'author', 'x'.repeat(TURN_SHOWN_IN_FULL_LIMIT))] };
  expect(wordsHeldInThread(long, 0)).toBe(false);
  expect(wordsHeldInThread(atLimit, 0)).toBe(true);
});
test('the controller clears the box only for a too-big edit, and the panel shortens at the same length', () => {
  const controller = read('app/dev/writers-studio-pc3-live/P4R1WriteEditController.tsx');
  expect(controller).toContain("outcome.reason === 'scope_refused' && wordsHeldInThread(reread.thread, outcome.memberTurnIndex)");
  expect(controller).toContain('return wordsShownInConversation;');
  const panel = read('app/dev/writers-studio-pc3-live/EditorialDancePanel.tsx');
  expect(panel).toContain('t.body.length > TURN_SHOWN_IN_FULL_LIMIT');
});
