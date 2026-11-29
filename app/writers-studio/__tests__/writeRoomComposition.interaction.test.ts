/** @jest-environment jsdom */
/**
 * R4 (#1800, Phase 0 crossing X2): text typed through an input method
 * (Japanese, Chinese, Korean, a Mac accent key such as Option-e) must appear
 * while it is being composed and be saved exactly once when it is finished.
 *
 * Before R4 the Write room refused every composition step and restored the
 * text, so the writer saw nothing while composing, and a word finished inside
 * the composition (the usual Chrome-on-Mac shape) was never saved.
 *
 * jsdom has no input method, so these tests play the browser's part: they
 * dispatch the same events in the same order, and mutate the DOM where a
 * browser would draw the in-progress characters itself.
 */
import React, { act, useState } from 'react';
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
  window.getSelection()?.removeAllRanges();
});

/** The owner echoes each saved body back, as the live Studio does. */
function Host({ initial, edits, external }: { initial: string; edits: string[]; external?: { set?: (b: string) => void } }) {
  const [body, setBody] = useState(initial);
  if (external) external.set = setBody;
  return React.createElement(WriteRoom, {
    fixture: {
      work: 'Fictional Work', heading: 'Opening',
      chapters: [{ id: 'section-1', label: 'Opening' }],
      currentChapterId: 'section-1', place: 'Opening', title: 'Opening',
      paragraphs: [initial], blocks: [{ text: initial, kind: 'paragraph' as const }],
      saveState: 'Saved', unsaved: 'Unsaved',
    },
    copy: WRITE_COPY, canvas: false, onCanvasChange: () => undefined,
    live: { canonicalBody: body, onEditBody: (next: string) => { edits.push(next); setBody(next); } },
  });
}

function mount(body: string, edits: string[], external?: { set?: (b: string) => void }) {
  act(() => root.render(React.createElement(Host, { initial: body, edits, external })));
  return container.querySelector<HTMLElement>('[data-write-editor]')!;
}

function textNode(editor: HTMLElement) {
  return editor.querySelector('p')!.firstChild as Text;
}

function select(editor: HTMLElement, start: number, end = start) {
  const node = textNode(editor);
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, end);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
}

const fire = (editor: HTMLElement, event: Event) => { act(() => { editor.dispatchEvent(event); }); return event; };
const compositionStart = (editor: HTMLElement) => fire(editor, new CompositionEvent('compositionstart', { data: '', bubbles: true }));
const compositionEnd = (editor: HTMLElement, data: string) => fire(editor, new CompositionEvent('compositionend', { data, bubbles: true }));

/**
 * One composition step as Chrome delivers it: a non-cancelable
 * insertCompositionText, the browser replacing the in-progress characters in
 * the DOM, then `input`. `at` is where the composition began, `prev` the
 * characters it is replacing.
 */
function compose(editor: HTMLElement, at: number, prev: string, text: string) {
  const before = fire(editor, new InputEvent('beforeinput', {
    inputType: 'insertCompositionText', data: text, isComposing: true, cancelable: false, bubbles: true,
  }));
  if (!before.defaultPrevented) {
    const node = textNode(editor);
    node.replaceData(at, prev.length, text);
    select(editor, at + text.length);
  }
  fire(editor, new InputEvent('input', { inputType: 'insertCompositionText', data: text, isComposing: true, bubbles: true }));
}

/** Type a word through an input method, ending the way Chrome on a Mac does. */
function typeWord(editor: HTMLElement, at: number, steps: string[], final = steps[steps.length - 1]!, replacing = '') {
  compositionStart(editor);
  let prev = replacing;
  for (const step of [...steps, final]) { compose(editor, at, prev, step); prev = step; }
  compositionEnd(editor, final);
}

const BODY = 'She wrote a word here.';
const HERE = BODY.indexOf('.');

test('the characters being composed stay on screen, and nothing is saved until the word is finished', () => {
  const edits: string[] = [];
  const editor = mount(BODY, edits);
  select(editor, HERE);
  compositionStart(editor);
  compose(editor, HERE, '', 'に');
  compose(editor, HERE, 'に', 'にほ');
  expect(editor.textContent).toContain('hereにほ.');
  expect(edits).toEqual([]);
});

test.each([
  ['Japanese', ['に', 'にほ', 'にほん', 'にほんご'], '日本語'],
  ['Chinese pinyin', ['n', 'ni', 'ni h', 'ni hao'], '你好'],
  ['Mac accent key (Option-e, e)', ['´'], 'é'],
])('%s: the finished word is saved once, exactly, where the caret was', (_name, steps, final) => {
  const edits: string[] = [];
  const editor = mount(BODY, edits);
  select(editor, HERE);
  typeWord(editor, HERE, steps, final);
  const expected = BODY.slice(0, HERE) + final + BODY.slice(HERE);
  expect(edits).toEqual([expected]);
  expect(editor.textContent).toContain('here' + final + '.');
});

test('a word finished by a cancelable insertText (Safari and automation shape) is saved once, not twice', () => {
  const edits: string[] = [];
  const editor = mount(BODY, edits);
  select(editor, HERE);
  compositionStart(editor);
  compose(editor, HERE, '', 'に');
  compose(editor, HERE, 'に', 'にほん');
  const commit = fire(editor, new InputEvent('beforeinput', { inputType: 'insertText', data: '日本', cancelable: true, bubbles: true }));
  expect(commit.defaultPrevented).toBe(true);
  compositionEnd(editor, '日本');
  expect(edits).toEqual([BODY.slice(0, HERE) + '日本' + BODY.slice(HERE)]);
  expect(editor.textContent).toContain('here日本.');
});

test('cancelling a composition (Escape) saves nothing and leaves the text as it was', () => {
  const edits: string[] = [];
  const editor = mount(BODY, edits);
  select(editor, HERE);
  compositionStart(editor);
  compose(editor, HERE, '', 'に');
  compose(editor, HERE, 'に', '');
  compositionEnd(editor, '');
  expect(edits).toEqual([]);
  expect(editor.textContent).toContain(BODY);
});

test('composing over a selection replaces the selection', () => {
  const edits: string[] = [];
  const editor = mount(BODY, edits);
  const word = BODY.indexOf('word');
  select(editor, word, word + 4);
  typeWord(editor, word, ['こと', 'ことば'], '言葉', 'word');
  expect(edits).toEqual(['She wrote a 言葉 here.']);
});

test('Korean syllables typed back to back are both saved, in order', () => {
  const edits: string[] = [];
  const editor = mount(BODY, edits);
  select(editor, HERE);
  typeWord(editor, HERE, ['ㅎ', '하'], '한');
  typeWord(editor, HERE + 1, ['ㄱ', '그'], '글');
  expect(edits.at(-1)).toBe(BODY.slice(0, HERE) + '한글' + BODY.slice(HERE));
  expect(edits).toHaveLength(2);
});

test('English typed after a composed word lands after it', () => {
  const edits: string[] = [];
  const editor = mount(BODY, edits);
  select(editor, HERE);
  typeWord(editor, HERE, ['に'], '日');
  fire(editor, new InputEvent('beforeinput', { inputType: 'insertText', data: '!', cancelable: true, bubbles: true }));
  expect(edits.at(-1)).toBe(BODY.slice(0, HERE) + '日!' + BODY.slice(HERE));
});

test('a saved-body update arriving mid-composition waits, then the word still lands', () => {
  const edits: string[] = [];
  const external: { set?: (b: string) => void } = {};
  const editor = mount(BODY, edits, external);
  select(editor, HERE);
  compositionStart(editor);
  compose(editor, HERE, '', 'に');
  act(() => external.set!(BODY + ' Later.'));
  expect(editor.dataset.j7Reconcile).toBe('external-update-deferred-native-input');
  compose(editor, HERE, 'に', '日');
  compositionEnd(editor, '日');
  expect(edits).toEqual([BODY.slice(0, HERE) + '日' + BODY.slice(HERE)]);
});

test('a composition that starts where no source position can be found is still refused (negative)', () => {
  const edits: string[] = [];
  const editor = mount(BODY, edits);
  window.getSelection()!.removeAllRanges();
  compositionStart(editor);
  const before = fire(editor, new InputEvent('beforeinput', {
    inputType: 'insertCompositionText', data: 'に', isComposing: true, cancelable: true, bubbles: true,
  }));
  expect(before.defaultPrevented).toBe(true);
  compositionEnd(editor, 'に');
  expect(edits).toEqual([]);
});
