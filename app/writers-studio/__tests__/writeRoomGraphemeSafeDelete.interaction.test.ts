/** @jest-environment jsdom */
/**
 * R1 (Phase 0 crossing X1, #1800): Backspace/Delete in the Write room must
 * never split a character.
 *
 * Phase 0 witnessed one Backspace after an emoji leaving a lone UTF-16
 * surrogate in the section body: text PostgreSQL cannot store. The live editor
 * computed deletion in UTF-16 code units (`start -= 1`). These tests drive the
 * real component through `beforeinput`, the same path the browser uses, and
 * fail if a deletion ever leaves an unpaired surrogate.
 */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { WriteRoom, deletionSpan } from '@/app/writers-studio/full-redesign/WriteRoom';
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
  window.getSelection()?.removeAllRanges();
});

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

function mount(body: string, edits: string[]) {
  act(() => root.render(React.createElement(WriteRoom, {
    fixture: {
      work: 'Fictional Work', heading: 'Opening',
      chapters: [{ id: 'section-1', label: 'Opening' }],
      currentChapterId: 'section-1', place: 'Opening', title: 'Opening',
      paragraphs: [body], blocks: [{ text: body, kind: 'paragraph' as const }],
      saveState: 'Saved', unsaved: 'Unsaved',
    },
    copy: WRITE_COPY, canvas: false, onCanvasChange: () => undefined,
    live: { canonicalBody: body, onEditBody: (next: string) => { edits.push(next); } },
  })));
  const editor = container.querySelector<HTMLElement>('[data-write-editor]')!;
  expect(editor).toBeTruthy();
  return editor;
}

function caretAt(editor: HTMLElement, utf16Offset: number) {
  const text = editor.querySelector('p')!.firstChild!;
  const range = document.createRange();
  range.setStart(text, utf16Offset);
  range.collapse(true);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
}

function press(editor: HTMLElement, inputType: 'deleteContentBackward' | 'deleteContentForward', targetRange?: StaticRange) {
  const event = new InputEvent('beforeinput', { inputType, cancelable: true, bubbles: true });
  if (targetRange) Object.defineProperty(event, 'getTargetRanges', { value: () => [targetRange] });
  act(() => { editor.dispatchEvent(event); });
  return event;
}

describe.each([
  ['emoji family (ZWJ)', 'A 👩‍👩‍👧‍👦'],
  ['flag', 'A 🇳🇿'],
  ['skin tone', 'A 👋🏽'],
  ['CJK extension B', 'A 𠮷'],
])('Backspace after %s', (_name, body) => {
  test('never leaves an unpaired surrogate (no target range: code-point fallback)', () => {
    const edits: string[] = [];
    const editor = mount(body, edits);
    caretAt(editor, body.length);
    const event = press(editor, 'deleteContentBackward');
    expect(event.defaultPrevented).toBe(true);
    expect(edits).toHaveLength(1);
    expect(edits[0]).not.toMatch(LONE_SURROGATE);
    expect(edits[0]!.length).toBeLessThan(body.length);
  });
});

test('Delete (forward) before an astral character removes the whole code point', () => {
  const body = '𠮷 B';
  const edits: string[] = [];
  const editor = mount(body, edits);
  caretAt(editor, 0);
  press(editor, 'deleteContentForward');
  expect(edits).toEqual([' B']);
});

test('the browser target range is honoured when it is whole: the entire emoji family goes', () => {
  const family = '👩‍👩‍👧‍👦';
  const body = `A ${family}`;
  const edits: string[] = [];
  const editor = mount(body, edits);
  caretAt(editor, body.length);
  const text = editor.querySelector('p')!.firstChild!;
  const target = new StaticRange({ startContainer: text, startOffset: 2, endContainer: text, endOffset: body.length });
  press(editor, 'deleteContentBackward', target);
  expect(edits).toEqual(['A ']);
});

test('a target range that would split a surrogate pair is not trusted', () => {
  const body = 'A 𠮷';
  const edits: string[] = [];
  const editor = mount(body, edits);
  caretAt(editor, body.length);
  const text = editor.querySelector('p')!.firstChild!;
  const splitting = new StaticRange({ startContainer: text, startOffset: body.length - 1, endContainer: text, endOffset: body.length });
  press(editor, 'deleteContentBackward', splitting);
  expect(edits).toEqual(['A ']);
});

describe('deletionSpan (pure)', () => {
  test('CRLF is still removed as one pair', () => {
    expect(deletionSpan('a\r\nb', 3, 3, 'backward', null)).toEqual([1, 3]);
    expect(deletionSpan('a\r\nb', 1, 1, 'forward', null)).toEqual([1, 3]);
  });
  test('a plain BMP character is one unit, as before', () => {
    expect(deletionSpan('abc', 3, 3, 'backward', null)).toEqual([2, 3]);
  });
  test('a combining mark is deleted alone when the browser says so (Devanagari vowel sign)', () => {
    const body = 'नदी';
    expect(deletionSpan(body, 3, 3, 'backward', [2, 3])).toEqual([2, 3]);
  });
  test('a non-collapsed selection is deleted exactly', () => {
    expect(deletionSpan('abcdef', 1, 4, 'backward', null)).toEqual([1, 4]);
  });
  test('at the edges nothing is deleted', () => {
    expect(deletionSpan('ab', 0, 0, 'backward', null)).toEqual([0, 0]);
    expect(deletionSpan('ab', 2, 2, 'forward', null)).toEqual([2, 2]);
  });
  test('a target range not touching the caret is ignored', () => {
    expect(deletionSpan('abcd', 4, 4, 'backward', [0, 1])).toEqual([3, 4]);
  });
});
