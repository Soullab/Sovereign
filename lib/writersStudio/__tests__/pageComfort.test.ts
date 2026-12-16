/** Founder 2026-12-15: "enlarge the font and spread the field of edit" — on the Write page itself. */
import fs from 'node:fs';
import path from 'node:path';
import { isStudioPageWidth, readStudioPageWidth, STUDIO_PAGE_WIDTHS } from '../pageWidthPreference';

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

test('page width is one of three, and anything else reads as standard', () => {
  expect(STUDIO_PAGE_WIDTHS).toEqual(['standard', 'wide', 'wider']);
  expect(isStudioPageWidth('wide')).toBe(true);
  for (const bad of ['huge', '', null, 900]) expect(isStudioPageWidth(bad)).toBe(false);
  expect(readStudioPageWidth()).toBe('standard');
});

test('the Aa control sits in the Write bar and uses the one reading-size preference', () => {
  const shell = read('app/writers-studio/full-redesign/Shell.tsx');
  const bar = shell.slice(shell.indexOf('data-notebook-bar=""'), shell.indexOf('data-notebook-bar=""') + 1200);
  expect(bar).toMatch(/\{mode === 'write' \? <PageComfort size=\{readingSize\} width=\{pageWidth\} \/> : null\}/);
  expect(shell).toMatch(/data-studio-page-width=\{pageWidth\}/);
  const comfort = read('app/writers-studio/full-redesign/PageComfort.tsx');
  expect(comfort).toMatch(/setStudioReadingSize\(/);
  expect(comfort).not.toMatch(/localStorage/);
});

test('the same control and preferences carry into Develop and Review; other rooms are untouched', () => {
  const shell = read('app/writers-studio/full-redesign/Shell.tsx');
  expect(shell).toMatch(/\{mode === 'write' \|\| mode === 'develop' \|\| mode === 'review' \? <PageComfort size=\{readingSize\} width=\{pageWidth\} \/> : null\}/);
  const css = read('app/dev/writers-studio-pc3-live/maia-atelier.css');
  // Develop uses Write's own type and measure, so the same preferences reach it with no rules of its own.
  const stage = read('app/dev/writers-studio-pc3-live/DevelopStage.tsx');
  expect(stage).toContain("fontSize: 'var(--fr-reading-prose, 21px)'");
  expect(stage).toContain("maxWidth: 'var(--nb-measure, 66ch)'");
  for (const mode of ['review']) {
    for (const v of ["data-studio-reading-size='larger'", "data-studio-reading-size='largest'", "data-studio-page-width='wide'", "data-studio-page-width='wider'"]) {
      expect(css).toContain(`.fr-shell[data-mode='${mode}'][${v}]`);
    }
    // Standard is never restyled: the accepted look of each room stays as it was.
    expect(css).not.toContain(`.fr-shell[data-mode='${mode}'][data-studio-reading-size='large']`);
    expect(css).not.toContain(`.fr-shell[data-mode='${mode}'][data-studio-page-width='standard']`);
  }
});

test('a wider page widens the Talk line with it (one measure)', () => {
  const css = read('app/dev/writers-studio-pc3-live/maia-atelier.css');
  expect(css).toMatch(/\.fr-root:has\(\.fr-shell\[data-studio-page-width='wide'\]\) \{ --nb-measure: 860px; \}/);
  expect(css).toMatch(/\.fr-root:has\(\.fr-shell\[data-studio-page-width='wider'\]\) \{ --nb-measure: 1080px; \}/);
});

test('Write shows a visible way home, beside the same Aa control', () => {
  const shell = read('app/writers-studio/full-redesign/Shell.tsx');
  expect(shell).toMatch(/mode === 'write' && props\.onSelectMode \? \([\s\S]{0,200}data-back-to-works onClick=\{\(\) => selectMode\('home'\)\}>[\s\S]{0,60}All my Works/);
});
