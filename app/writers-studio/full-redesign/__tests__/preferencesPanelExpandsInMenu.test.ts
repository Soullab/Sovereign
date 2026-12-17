import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Founder walk 2026-12-17 — "this area should be able to expand".
 *
 * The Preferences panel is `position:absolute; width:390px` (full-redesign-review.css). Mounted inside the 288px,
 * vertically scrolling ••• menu it was clipped TWICE: on the left (it hangs past the menu's edge) and at the bottom
 * (an absolutely positioned child adds no height to a scrolling box) — which hid the request field and every
 * fine-tune control. Measured on the real CSS: 123px cut off on the left, input not visible.
 *
 * ⭐ The law pinned here: inside the menu the panel takes its own space (static, full width, no height cap) and the menu
 * widens while it is open. ⛔ It is scoped to the menu — the same panel mounted in the top bar keeps its floating
 * placement, so the unscoped base rule must not be touched by this fix.
 */
const NOTEBOOK = readFileSync(join(process.cwd(), 'app/writers-studio/full-redesign/notebook.css'), 'utf8');
const BASE = readFileSync(join(process.cwd(), 'app/dev/writers-studio-full-redesign-review/full-redesign-review.css'), 'utf8');

const rule = (css: string, selector: string): string => {
  const at = css.indexOf(selector);
  if (at < 0) return '';
  return css.slice(at, css.indexOf('}', at) + 1);
};

describe('Preferences panel opens in place inside the ••• menu', () => {
  const inMenu = rule(NOTEBOOK, '.fr-root .nb-menu-body .fr-writer-preference-panel');

  it('is part of the menu flow, not a floating panel the menu clips', () => {
    expect(inMenu).not.toBe('');
    expect(inMenu).toMatch(/position:\s*static/);
    expect(inMenu).toMatch(/width:\s*100%/);
    expect(inMenu).toMatch(/max-width:\s*none/);
    // A height cap here would re-create the bottom clip inside the menu's own scroll.
    expect(inMenu).toMatch(/max-height:\s*none/);
    expect(inMenu).toMatch(/overflow:\s*visible/);
  });

  it('the menu widens while Preferences is open, and only then', () => {
    const widen = rule(NOTEBOOK, '.fr-root .fr-shell .fr-view-menu-body.nb-menu-body:has(.fr-writer-preferences[open])');
    expect(widen).not.toBe('');
    expect(widen).toMatch(/width:\s*min\(420px,\s*calc\(100vw - 32px\)\)/);
  });

  it('keeps the floating placement for every other mount of the panel', () => {
    const base = rule(BASE, '.fr-root .fr-writer-preference-panel {');
    expect(base).toMatch(/position:absolute/);
    expect(base).toMatch(/width:min\(390px/);
  });

  it('the in-menu rule is scoped to the menu body, never the bare panel selector', () => {
    expect(NOTEBOOK).not.toMatch(/(^|\n)\.fr-root \.fr-writer-preference-panel\s*\{/);
  });
});
