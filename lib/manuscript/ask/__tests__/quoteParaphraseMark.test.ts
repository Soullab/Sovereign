import { checkQuoteFidelity, markUngrounded, PARAPHRASE_MARK } from '../quoteFidelity';

const source = 'The four yogis are not strangers. They are us. Each embodies one of the four paths of the elements.';

describe('an unverifiable quotation is marked, and the rest of the answer is kept (founder 2026-12-15)', () => {
  test('a grounded quote stays a quote; an invented one loses its marks and is named as her paraphrase', () => {
    const answer = 'You write “The four yogis are not strangers. They are us.” and later “the elements dance within every seeker’s heart”.';
    const first = checkQuoteFidelity(answer, [source]);
    expect(first.ok).toBe(false);
    const marked = markUngrounded(answer, first.ungrounded);
    expect(marked).toContain('“The four yogis are not strangers. They are us.”');
    expect(marked).toContain(`the elements dance within every seeker’s heart${PARAPHRASE_MARK}`);
    expect(checkQuoteFidelity(marked, [source]).ok).toBe(true);
  });

  test('an ungrounded block quote loses its quote marker', () => {
    const answer = 'Look here:\n> an invented line that never appears anywhere in the book\nThat is the hinge.';
    const first = checkQuoteFidelity(answer, [source]);
    const marked = markUngrounded(answer, first.ungrounded);
    expect(marked).not.toMatch(/^>/m);
    expect(checkQuoteFidelity(marked, [source]).ok).toBe(true);
  });

  test('the route makes no second paid attempt to correct a quotation', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const route = require('fs').readFileSync(require('path').join(process.cwd(), 'app/api/sovereign/manuscripts/[id]/ask/route.ts'), 'utf8');
    expect(route).toContain('const marked = markUngrounded(outcome.answer, first.ungrounded);');
    expect(route).not.toContain('CORRECTION_NOTE');
  });
});
