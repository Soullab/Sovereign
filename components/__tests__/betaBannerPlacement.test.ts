import fs from 'fs';
import path from 'path';

/* Founder screenshots 2026-11-05: on phones the floating BETA badge covered the Room picker
   and the House links. Phones place it at the bottom centre; wide screens keep top-right. */
const src = fs.readFileSync(path.join(process.cwd(), 'components/BetaBanner.tsx'), 'utf8');

test('phones get the badge at the bottom; only md and up place it top-right', () => {
  expect(src).toMatch(/className="pointer-events-none fixed inset-x-0 bottom-0 [^"]*md:right-0 md:top-0/);
  expect(src).not.toContain('fixed right-0 top-0');
});

/* Founder phone walk 2026-12-07: in Astrology Studio the bottom-centre badge covered the words of
   "Open your chart" and the Ask bar. The studio header says "Private preview", so on phones the
   badge stands down there; md and up keep the top-right corner. */
describe('Astrology Studio: the badge yields on phones only', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { betaBadgeYieldsOnPhone } = require('../BetaBanner');

  test('yields on Astrology Studio and its sub-paths', () => {
    expect(betaBadgeYieldsOnPhone('/astrology/pro-preview')).toBe(true);
    expect(betaBadgeYieldsOnPhone('/astrology/pro-preview/anything')).toBe(true);
  });

  test('does not yield anywhere else, including look-alike paths', () => {
    for (const p of ['/', '/maia', '/astrology', '/astrology/mayan', '/astrology/pro-preview-x', '/x/astrology/pro-preview', '', null, undefined]) {
      expect(betaBadgeYieldsOnPhone(p)).toBe(false);
    }
  });

  test('the yield hides it below md and leaves the md-and-up badge untouched', () => {
    expect(src).toContain('<div className="hidden md:contents" data-beta-badge-phone-yield>');
    expect(src).toMatch(/if \(betaBadgeYieldsOnPhone\(pathname\)\) \{/);
  });
});
