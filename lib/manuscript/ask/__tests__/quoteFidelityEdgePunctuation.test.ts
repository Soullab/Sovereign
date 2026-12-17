/** Founder walk 2026-12-15: exact words quoted with MAIA's own closing full stop were marked as paraphrase. */
import { checkQuoteFidelity } from '@/lib/manuscript/ask/quoteFidelity';

const text = 'What we cultivate is range, receptivity, discernment, the ability to move, and the capacity to recognize more.';

test('a quotation that ends with her own full stop, where the text goes on, is grounded', () => {
  expect(checkQuoteFidelity('She wrote "What we cultivate is range, receptivity, discernment, the ability to move."', [text]).ok).toBe(true);
});

test('changed wording is still caught', () => {
  expect(checkQuoteFidelity('She wrote "What we cultivate is range, receptivity, wisdom, the ability to move."', [text]).ok).toBe(false);
});
