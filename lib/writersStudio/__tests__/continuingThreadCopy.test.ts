/**
 * The continuing-thread card speaks to the writer, not in the system's names for its records (walk 2026-12-03, item 8),
 * and claims nothing the records do not hold (review 2026-12-04).
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import * as copy from '../continuingThreadCopy';

const INTERNAL = [/carried act/i, /editorial act/i, /episode/i, /continuing one relationship/i, /merging distinct/i];
const view = () => readFileSync(join(process.cwd(), 'app/dev/writers-studio-pc3-live/P4R1Pc3WriteEditView.tsx'), 'utf8');

describe('the continuing-thread card', () => {
  test('⛔ none of the words are the system\'s own names', () => {
    for (const words of [copy.CONTINUING_THREAD_HEADLINE, copy.CONTINUING_THREAD_EXPLAINER]) {
      for (const pattern of INTERNAL) expect(words).not.toMatch(pattern);
    }
  });

  test('⛔ it does not say a Review finding keeps a conversation: each question is answered on its own', () => {
    expect(copy.CONTINUING_THREAD_EXPLAINER).toContain('each question about a Review finding is answered on its own');
    expect(copy.CONTINUING_THREAD_EXPLAINER).not.toMatch(/Review finding (still )?keeps/);
  });

  test('⛔ no count is shown: the number is records, not conversations or messages, and none of them hold words', () => {
    expect(Object.keys(copy).sort()).toEqual(['CONTINUING_THREAD_EXPLAINER', 'CONTINUING_THREAD_HEADLINE']);
    const source = view();
    const card = source.slice(source.indexOf('CONTINUING_THREAD_EXPLAINER}'), source.indexOf('maiaRelationshipChooserOpen ? ('));
    expect(card).toContain('Started {new Date(props.maiaRelationship.createdAt).toLocaleString()}');
    expect(card).not.toContain('episodeCount');
    expect(card).not.toMatch(/kept in it/);
  });

  test('the Write view shows these words and no longer carries the old ones', () => {
    const source = view();
    expect(source).toContain('CONTINUING_THREAD_HEADLINE');
    expect(source).toContain('CONTINUING_THREAD_EXPLAINER');
    expect(source).not.toMatch(/carried act/);
    expect(source).not.toContain('Editorial acts can carry this relationship');
    expect(source).not.toContain('Continuing one relationship across this Work');
  });
});
