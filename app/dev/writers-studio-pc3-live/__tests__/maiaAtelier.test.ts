/**
 * MAIA's atelier (founder 2026-12-15, accepted mock-up "MAIA B"): the conversation opens as a card above the Talk bar,
 * never beside the page, and replaces the old sidebar. Measured live on the stand-in at 1889px and 390px (card 14px above
 * the bar, page full width, no sideways scroll). This pins the rules that make it so.
 */
import fs from 'node:fs';
import path from 'node:path';

const css = fs.readFileSync(path.join(process.cwd(), 'app/dev/writers-studio-pc3-live/maia-atelier.css'), 'utf8');
const page = fs.readFileSync(path.join(process.cwd(), 'app/writers-studio/page.tsx'), 'utf8');

test('the Studio page loads the atelier after every other Studio sheet', () => {
  const at = page.indexOf("import '../dev/writers-studio-pc3-live/maia-atelier.css';");
  expect(at).toBeGreaterThan(page.indexOf("import '../dev/writers-studio-p4r1/p4r1-live.css';"));
  expect(at).toBeGreaterThan(page.indexOf("import './full-redesign/notebook.css';"));
});

test('the old sidebar column is gone while MAIA is open: the manuscript keeps the whole width', () => {
  expect(css).toMatch(/\[data-right-open='true'\]\[data-left-open='false'\] \.fr-room \{\s*grid-template-columns: 0px minmax\(0, 1fr\) 0px;/);
});

test('MAIA is a card centred above the Talk bar, never under it', () => {
  const card = css.slice(css.indexOf(".fr-room > .fr-maia {"));
  expect(card).toMatch(/position: fixed;/);
  expect(card).toMatch(/left: 50%;/);
  expect(card).toMatch(/bottom: 92px;/);
  expect(card).toMatch(/height: auto;/);
  expect(css).not.toMatch(/@keyframes maia-atelier-rise \{[^}]*transform/); // never left low by a paused animation
  expect(card).toMatch(/max-height: min\(50vh, /); // founder 2026-12-15: about half the screen, then it scrolls inside
  expect(css).toMatch(/> form\.nb-talk \{\s*left: 50%;\s*right: auto;\s*transform: translateX\(-50%\);/);
});

test('the writer can always scroll their words clear of the card', () => {
  expect(css).toMatch(/\.fr-room > :not\(\.fr-maia\) \{\s*padding-bottom:/);
});
