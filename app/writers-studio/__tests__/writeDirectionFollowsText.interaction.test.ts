/** @jest-environment jsdom */
/**
 * R3 (#1800, Phase 0 crossings X3, X8): direction follows the text.
 *
 * Phase 0 measured an Arabic paragraph in the Write room computing
 * `direction: ltr`, with its final period drawn beside the first word. Both
 * live editing surfaces now let each paragraph take its own direction from its
 * own text. This is presentation only: the stored text is unchanged (FI-1, FI-2).
 * Language stays undeclared until FI-7 markup exists.
 *
 * jsdom does not lay out text, so the paragraph-level contract is pinned here
 * and the rendered direction is a browser witness.
 */
import React, { act } from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRoot, type Root } from 'react-dom/client';
import { WriteRoom } from '@/app/writers-studio/full-redesign/WriteRoom';
import { WRITE_COPY } from '@/app/writers-studio/full-redesign/fixtures';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const BODY = 'كانت الريح تحمل رائحة البحر.\n\nShe wrote שָׁלוֹם in the margin.';

function mount(body: string, edits: string[]) {
  act(() => root.render(React.createElement(WriteRoom, {
    fixture: {
      work: 'Fictional Work', heading: 'Opening',
      chapters: [{ id: 'section-1', label: 'Opening' }],
      currentChapterId: 'section-1', place: 'Opening', title: 'Opening',
      paragraphs: body.split('\n\n'), saveState: 'Saved', unsaved: 'Unsaved',
    },
    copy: WRITE_COPY, canvas: false, onCanvasChange: () => undefined,
    live: { canonicalBody: body, onEditBody: (next: string) => { edits.push(next); } },
  })));
  return container.querySelector<HTMLElement>('[data-write-editor]')!;
}

test('every Write room paragraph takes its direction from its own text', () => {
  const editor = mount(BODY, []);
  const blocks = Array.from(editor.querySelectorAll<HTMLElement>('p[data-j7-segment="block"]'));
  expect(blocks).toHaveLength(2);
  for (const p of blocks) expect(p.getAttribute('dir')).toBe('auto');
});

test('direction is presentation only: rendering writes nothing and keeps the source exact', () => {
  const edits: string[] = [];
  const editor = mount(BODY, edits);
  expect(edits).toEqual([]);
  expect(editor.dataset.j7Canonical).toBe(BODY);
  expect(editor.hasAttribute('lang')).toBe(false);
});

test('the read-only fallback view also lets each line take its own direction', () => {
  const src = readFileSync(join(__dirname, '..', 'full-redesign', 'WriteRoom.tsx'), 'utf8');
  const from = src.indexOf("const fallback = document.createElement('p');");
  const fallback = src.slice(from, src.indexOf('root.appendChild(fallback);', from));
  expect(from).toBeGreaterThan(-1);
  expect(fallback).toContain("fallback.style.unicodeBidi = 'plaintext'");
});

test('the whole-manuscript textarea lets each paragraph take its own direction', () => {
  const src = readFileSync(join(__dirname, '..', 'canvas', 'WholeManuscriptSurface.tsx'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const from = src.indexOf('<textarea');
  expect(from).toBeGreaterThan(-1);
  const textarea = src.slice(from, src.indexOf('/>', from));
  expect(textarea).toContain('dir="auto"');
  expect(textarea).toContain("unicodeBidi: 'plaintext'");
});
