/**
 * @jest-environment jsdom
 */
/**
 * WS-COLUMNS (founder, 2026-11-21: "They should be expandable/collapsible!").
 * Live walk on soullab.life at 887px: the column dividers were display:none below 1024px and transparent until hover above it, and
 * hide/show lived only inside the Layout menu. Each column now carries its own control; a hidden one leaves a way back at its edge.
 */
import React, { act } from 'react';
import { readFileSync } from 'fs';
import { join } from 'path';
import { createRoot, type Root } from 'react-dom/client';

jest.mock('next/navigation', () => ({ usePathname: () => '/writers-studio', useSearchParams: () => new URLSearchParams() }));

import { Shell } from '@/app/writers-studio/full-redesign/Shell';
import { WRITE_GEOMETRY } from '@/app/writers-studio/full-redesign/tokens';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;
beforeEach(() => { localStorage.clear(); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

const shell = () => host.querySelector('.fr-shell')!;
const q = (sel: string) => host.querySelector<HTMLButtonElement>(sel);
function mount(extra: Record<string, unknown> = {}) {
  act(() => root.render(React.createElement(Shell, {
    mode: 'write', appearance: 'evening', geometry: WRITE_GEOMETRY, memberInitial: 'F',
    manuscript: React.createElement('nav', null, 'Fictional chapters'),
    work: React.createElement('article', null, 'Fictional page'),
    maia: React.createElement('div', null, 'MAIA'),
    ...extra,
  } as any)));
}
/** The outline waits until it is asked for, so a test about an open outline opens it first. */
const openOutline = () => act(() => q('[data-column-reopen="manuscript"]')!.click());

describe('WS-COLUMNS · each column can be collapsed and expanded from the column itself', () => {
  it('⭐ MUST FAIL IF an open column has no visible control of its own', () => {
    mount();
    openOutline();
    expect(q('.fr-manuscript [data-column-collapse="manuscript"]')?.getAttribute('aria-label')).toBe('Hide manuscript panel');
    expect(q('.fr-maia [data-column-collapse="maia"]')?.getAttribute('aria-label')).toBe('Hide MAIA panel');
    expect(q('[data-column-reopen]')).toBeNull();
  });
  it('⭐ MUST FAIL IF hiding a column leaves no way back on screen', () => {
    mount();
    openOutline();
    act(() => q('[data-column-collapse="manuscript"]')!.click());
    expect(shell().getAttribute('data-left-open')).toBe('false');
    expect(q('[data-column-collapse="manuscript"]')).toBeNull();
    act(() => q('[data-column-reopen="manuscript"]')!.click());
    expect(shell().getAttribute('data-left-open')).toBe('true');

    act(() => q('[data-column-collapse="maia"]')!.click());
    expect(shell().getAttribute('data-right-open')).toBe('false');
    act(() => q('[data-column-reopen="maia"]')!.click());
    expect(shell().getAttribute('data-right-open')).toBe('true');
  });
  it('the column control and the Layout menu drive the same state (nothing new is stored)', () => {
    mount();
    act(() => q('[data-column-collapse="maia"]')!.click());
    const layoutToggle = Array.from(host.querySelectorAll<HTMLButtonElement>('.fr-panel-controls button')).find((b) => b.textContent?.includes('MAIA'))!;
    expect(layoutToggle.getAttribute('aria-label')).toBe('Show MAIA panel');
    act(() => layoutToggle.click());
    expect(q('[data-column-collapse="maia"]')).not.toBeNull();
  });
  it('a room with no side columns (canvas) shows no column controls', () => {
    mount({ canvas: true });
    expect(q('[data-column-collapse]')).toBeNull();
    expect(q('[data-column-reopen]')).toBeNull();
  });
});

describe('quiet by default, and only the writer saves a layout (founder 2026-12-14)', () => {
  const V1 = 'soullab.studio.panel-layout.v1.write', V2 = 'soullab.studio.panel-layout.v2.write';
  it('⭐ MUST FAIL IF simply opening a room opens the outline or saves a layout', () => {
    mount();
    expect(shell().getAttribute('data-left-open')).toBe('false');
    expect(localStorage.getItem(V2)).toBeNull();
  });
  it('⭐ MUST FAIL IF a layout the Studio saved by itself is treated as a choice', () => {
    localStorage.setItem(V1, JSON.stringify({ leftExpanded: true, rightExpanded: false, leftWidth: 300, rightWidth: 400 }));
    mount();
    expect(shell().getAttribute('data-left-open')).toBe('false');
    expect(shell().getAttribute('data-right-open')).toBe('true');
    expect(localStorage.getItem(V2)).toBeNull();
    expect(localStorage.getItem(V1)).not.toBeNull();
  });
  it('a panel the writer opens stays open when they come back', () => {
    mount();
    openOutline();
    expect(JSON.parse(localStorage.getItem(V2)!)).toMatchObject({ leftExpanded: true });
    act(() => root.unmount()); root = createRoot(host);
    mount();
    expect(shell().getAttribute('data-left-open')).toBe('true');
  });
});

describe('WS-COLUMNS · the layout rules (static)', () => {
  const css = readFileSync(join(process.cwd(), 'app/dev/writers-studio-full-redesign-review/full-redesign-review.css'), 'utf8');
  it('⭐ MUST FAIL IF the divider grip is transparent until hovered again', () => {
    const after = css.slice(css.indexOf('.fr-panel-splitter::after {'), css.indexOf('}', css.indexOf('.fr-panel-splitter::after {')));
    expect(after).not.toMatch(/background:\s*transparent/);
  });
  it('below 1024px a hidden column is removed from the layout, so the manuscript band leaves no empty space', () => {
    const start = css.indexOf('@media (max-width: 1023px)');
    const narrow = css.slice(start, css.indexOf('\n}\n', start) + 2);   // the whole media block, to its closing brace
    expect(narrow).toMatch(/data-left-open='false'\] \.fr-manuscript[^{]*\{ display: none; \}/);
  });
  it('the column controls are hidden only on phones (<=720px), never between 721px and 1023px', () => {
    expect(css).toMatch(/@media \(max-width: 720px\) \{\s*\.fr-collapse, \.fr-reopen \{ display: none; \}/);
    const narrow = css.slice(css.indexOf('@media (max-width: 1023px)'), css.indexOf('@media (max-width: 1023px)') + 400);
    expect(narrow).not.toMatch(/fr-collapse|fr-reopen/);
  });
});

describe('on a phone, MAIA is one tap away outside Write (founder 2026-12-14)', () => {
  const asPhone = (on: boolean) => { (window as any).matchMedia = (q: string) => ({ matches: on && q === '(max-width: 720px)', addEventListener() {}, removeEventListener() {} }); };
  afterEach(() => { delete (window as any).matchMedia; });
  it('⭐ MUST FAIL IF the conversation sits down the page instead of behind one button', () => {
    asPhone(true);
    mount({ mode: 'develop' });
    expect(shell().getAttribute('data-maia-sheet')).toBe('closed');
    act(() => q('[data-maia-sheet-open]')!.click());
    expect(shell().getAttribute('data-maia-sheet')).toBe('open');
    expect(q('[data-maia-sheet-open]')).toBeNull();
    act(() => q('.nb-sheet-close')!.click());
    expect(shell().getAttribute('data-maia-sheet')).toBe('closed');
  });
  it('a room asking MAIA to show herself opens the sheet', () => {
    asPhone(true);
    mount({ mode: 'review' });
    mount({ mode: 'review', maiaRevealRequest: 'fictional-ask-1' });
    expect(shell().getAttribute('data-maia-sheet')).toBe('open');
  });
  it('wider screens and the notebook keep their own way', () => {
    asPhone(false);
    mount({ mode: 'develop' });
    expect(shell().hasAttribute('data-maia-sheet')).toBe(false);
  });
});

describe('on a phone, a reply never lands in a closed sheet', () => {
  afterEach(() => { delete (window as any).matchMedia; });
  it('⭐ MUST FAIL IF a new turn arrives while the sheet stays closed', async () => {
    (window as any).matchMedia = (q: string) => ({ matches: q === '(max-width: 720px)', addEventListener() {}, removeEventListener() {} });
    mount({ mode: 'develop', maia: React.createElement('div', null, React.createElement('p', { className: 'ws-stage-turn is-maia' }, 'Fictional earlier turn')) });
    expect(shell().getAttribute('data-maia-sheet')).toBe('closed');
    mount({ mode: 'develop', maia: React.createElement('div', null,
      React.createElement('p', { className: 'ws-stage-turn is-maia' }, 'Fictional earlier turn'),
      React.createElement('p', { className: 'ws-stage-turn is-writer' }, 'Fictional question from the page')) });
    await act(async () => { await Promise.resolve(); });
    expect(shell().getAttribute('data-maia-sheet')).toBe('open');
  });
});
