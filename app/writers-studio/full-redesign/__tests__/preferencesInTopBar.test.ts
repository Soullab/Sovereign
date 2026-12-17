import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Founder 2026-12-17: "Preferences at the top of Writer's Studio" — one click, beside •••, the same settings panel.
 * Pinned: every Studio bar mounts Preferences directly (not under ••• → More), and the bar placement floats the panel
 * inside the viewport on desktop and phone.
 */
const SHELL = readFileSync(join(process.cwd(), 'app/writers-studio/full-redesign/Shell.tsx'), 'utf8');
const MENU = readFileSync(join(process.cwd(), 'app/writers-studio/full-redesign/WriterPreferencesMenu.tsx'), 'utf8');
const CSS = readFileSync(join(process.cwd(), 'app/writers-studio/full-redesign/notebook.css'), 'utf8');

describe('Preferences sits in the Studio top bar', () => {
  it('each ••• menu has Preferences mounted just before it, in the bar', () => {
    const menus = SHELL.split('<details className="fr-view-menu nb-menu"').length - 1;
    expect(menus).toBeGreaterThan(0);
    const beside = SHELL.match(/<WriterPreferencesMenu \/>\s*<details className="fr-view-menu nb-menu"/g) ?? [];
    expect(beside.length).toBe(menus);
  });

  it('Preferences is no longer inside the More settings group', () => {
    const groups = SHELL.split('aria-label="Settings">').slice(1).map((s) => s.slice(0, s.indexOf('</div>\n')));
    expect(groups.length).toBeGreaterThan(0);
    for (const g of groups) expect(g).not.toContain('<WriterPreferencesMenu');
  });

  it('the bar mount floats its panel within the viewport', () => {
    const at = CSS.indexOf('.fr-root .fr-shell .fr-bar > .fr-writer-preferences .fr-writer-preference-panel');
    expect(at).toBeGreaterThan(-1);
    const rule = CSS.slice(at, CSS.indexOf('}', at));
    expect(rule).toMatch(/position:\s*fixed/);
    expect(rule).toMatch(/width:\s*min\(400px,\s*calc\(100vw - 24px\)\)/);
    expect(rule).toMatch(/max-height:\s*calc\(100dvh - 72px\)/);
  });

  it('the first view shows only Reading size and How much of the Studio to show; the rest is under More settings', () => {
    const first = MENU.slice(MENU.indexOf('data-writer-pref-first'), MENU.indexOf('data-writer-pref-more'));
    expect(first).toContain('aria-label="Reading size preference"');
    expect(first).toContain('aria-label="Studio display depth"');
    expect(first).not.toContain('aria-label="Studio working pace"');
    expect(first).not.toContain('writer-presentation-request');
    const more = MENU.slice(MENU.indexOf('data-writer-pref-more'));
    expect(more).toContain('<summary>More settings</summary>');
    expect(more).toContain('aria-label="Studio working pace"');
    expect(more).toContain('How MAIA explains in Develop');
    expect(more).toContain('Review suggested settings');
  });

  it('on Home the way home steps left of Preferences instead of sitting under it', () => {
    expect(CSS).toMatch(/\.fr-bar:has\(> \.fr-writer-preferences\) > \.p4r1-bar-return \{ right: 180px; \}/);
  });
});
