/** @jest-environment jsdom */
/**
 * Founder walk 2026-12-17 on live cc803fdb9: closing the top-bar Preferences cleared the manuscript selection.
 * Closing Preferences must return the writer to the same selection: same text, same offsets.
 * Fictional text only.
 */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import WriterPreferencesMenu, { rememberManuscriptSelection, restoreManuscriptSelection } from '../WriterPreferencesMenu';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function manuscript(): { editor: HTMLDivElement; text: Text } {
  const editor = document.createElement('div');
  editor.setAttribute('contenteditable', 'plaintext-only');
  editor.setAttribute('data-write-editor', '');
  const p = document.createElement('p');
  const text = document.createTextNode('The harbour woke slowly, and the salt on the rails caught the first light.');
  p.appendChild(text);
  editor.appendChild(p);
  document.body.appendChild(editor);
  return { editor, text };
}
function select(text: Text, start: number, end: number) {
  const r = document.createRange();
  r.setStart(text, start);
  r.setEnd(text, end);
  const s = window.getSelection()!;
  s.removeAllRanges();
  s.addRange(r);
}
function current() {
  const s = window.getSelection()!;
  if (!s.rangeCount) return null;
  const r = s.getRangeAt(0);
  return { text: s.toString(), start: r.startOffset, end: r.endOffset, node: r.startContainer };
}

describe('Preferences returns the writer to the same manuscript selection', () => {
  let root: Root;
  let host: HTMLDivElement;
  beforeEach(() => {
    document.body.innerHTML = '';
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => { root.render(React.createElement(WriterPreferencesMenu)); });
  });
  afterEach(() => { act(() => root.unmount()); });

  it('pressing Preferences does not take the selection away', () => {
    const summary = host.querySelector('summary')!;
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    summary.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
  });

  it('a selection lost while Preferences is open comes back, exactly, when it closes', () => {
    const { text } = manuscript();
    select(text, 4, 23);
    const summary = host.querySelector('summary')!;
    const details = host.querySelector('details')!;
    act(() => { summary.dispatchEvent(new Event('pointerdown', { bubbles: true })); details.open = true; details.dispatchEvent(new Event('toggle')); });
    // A setting inside the panel takes focus and the selection collapses.
    window.getSelection()!.removeAllRanges();
    act(() => { details.open = false; details.dispatchEvent(new Event('toggle')); });
    const now = current();
    expect(now?.text).toBe('harbour woke slowly');
    expect(now?.node).toBe(text);
    expect([now?.start, now?.end]).toEqual([4, 23]);
  });

  it('touching the manuscript to close leaves the new place the writer touched', () => {
    const { editor, text } = manuscript();
    select(text, 4, 23);
    const summary = host.querySelector('summary')!;
    const details = host.querySelector('details')!;
    act(() => { summary.dispatchEvent(new Event('pointerdown', { bubbles: true })); details.open = true; details.dispatchEvent(new Event('toggle')); });
    window.getSelection()!.removeAllRanges();
    act(() => {
      editor.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      details.dispatchEvent(new Event('toggle'));
    });
    expect(details.open).toBe(false);
    expect(current()).toBeNull();
  });

  it('only a manuscript selection is remembered, and a removed passage is never forced back', () => {
    const outside = document.createElement('p');
    outside.textContent = 'Not the manuscript';
    document.body.appendChild(outside);
    select(outside.firstChild as Text, 0, 3);
    expect(rememberManuscriptSelection()).toBeNull();
    const { editor, text } = manuscript();
    select(text, 0, 3);
    const saved = rememberManuscriptSelection();
    expect(saved).not.toBeNull();
    editor.remove();
    window.getSelection()!.removeAllRanges();
    expect(restoreManuscriptSelection(saved)).toBe(false);
  });
});
