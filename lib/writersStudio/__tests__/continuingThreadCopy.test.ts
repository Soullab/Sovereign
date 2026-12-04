/**
 * The continuing-thread card speaks to the writer, not in the system's names for its records (walk 2026-12-03, item 8).
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { CONTINUING_THREAD_EXPLAINER, CONTINUING_THREAD_HEADLINE, continuingThreadKept } from '../continuingThreadCopy';

const INTERNAL = [/carried act/i, /editorial act/i, /episode/i, /continuing one relationship/i, /merging distinct/i];

describe('the continuing-thread card', () => {
  test('counts what is kept, singular and plural, and says so when nothing is', () => {
    expect(continuingThreadKept(0)).toBe('nothing kept in it yet');
    expect(continuingThreadKept(1)).toBe('1 piece of work with MAIA kept in it');
    expect(continuingThreadKept(2)).toBe('2 pieces of work with MAIA kept in it');
  });

  test('a count that is not a count claims nothing', () => {
    expect(continuingThreadKept(Number.NaN)).toBe('nothing kept in it yet');
    expect(continuingThreadKept(-3)).toBe('nothing kept in it yet');
  });

  test('⛔ it does not call the number conversations or messages: it counts neither', () => {
    for (const n of [0, 1, 7]) {
      expect(continuingThreadKept(n)).not.toMatch(/conversation|message|repl/i);
    }
  });

  test('⛔ none of the words are the system\'s own names', () => {
    for (const words of [CONTINUING_THREAD_HEADLINE, CONTINUING_THREAD_EXPLAINER, continuingThreadKept(1), continuingThreadKept(4)]) {
      for (const pattern of INTERNAL) expect(words).not.toMatch(pattern);
    }
  });

  test('the Write view shows these words and no longer carries the old ones', () => {
    const view = readFileSync(join(process.cwd(), 'app/dev/writers-studio-pc3-live/P4R1Pc3WriteEditView.tsx'), 'utf8');
    expect(view).toContain('CONTINUING_THREAD_HEADLINE');
    expect(view).toContain('CONTINUING_THREAD_EXPLAINER');
    expect(view).toContain('continuingThreadKept(props.maiaRelationship.episodeCount)');
    expect(view).not.toMatch(/carried act/);
    expect(view).not.toContain('Editorial acts can carry this relationship');
    expect(view).not.toContain('Continuing one relationship across this Work');
  });
});
