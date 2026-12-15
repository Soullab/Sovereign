'use client';

import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';

/**
 * A finger beside a passage (founder walk 2026-12-15, Elemental Alchemy): "highlighting was challenging".
 *
 * Approaching a paragraph shows a quiet mark in the margin. One click holds the whole paragraph; Shift-click on another
 * paragraph's mark holds everything between the two. Holding is an ordinary text selection in the page, so the existing
 * path takes over from there: the passage is held and "Ask MAIA" appears beside it. Holding sends nothing to MAIA.
 * Typing, clicking into the text and selecting words by hand are untouched: the mark lives in the margin, outside the words.
 *
 * Pointer only for now (mouse and trackpad). Touch is left to the device's own selection until it has its own design.
 */
export function ParagraphHold({ onGesture, style }: { onGesture: () => void; style?: CSSProperties }) {
  const [at, setAt] = useState<{ left: number; top: number; height: number } | null>(null);
  const target = useRef<HTMLElement | null>(null);
  const anchor = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const paragraphAt = (x: number, y: number, over: Element | null): HTMLElement | null => {
      const inText = over?.closest?.('[data-write-editor] p') as HTMLElement | null;
      if (inText) return inText;
      for (const editor of Array.from(document.querySelectorAll<HTMLElement>('[data-write-editor]'))) {
        const box = editor.getBoundingClientRect();
        if (x >= box.left || x < box.left - 72 || y < box.top || y > box.bottom) continue;
        return Array.from(editor.querySelectorAll<HTMLElement>('p')).find((p) => {
          const b = p.getBoundingClientRect();
          return y >= b.top - 4 && y <= b.bottom + 4;
        }) ?? null;
      }
      return null;
    };
    const move = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      const over = event.target as Element | null;
      if (over?.closest?.('[data-paragraph-hold]')) return;
      const paragraph = paragraphAt(event.clientX, event.clientY, over);
      if (!paragraph || !(paragraph.textContent ?? '').trim()) {
        target.current = null;
        setAt(null);
        return;
      }
      if (paragraph === target.current) return;
      target.current = paragraph;
      const p = paragraph.getBoundingClientRect();
      const editor = paragraph.closest<HTMLElement>('[data-write-editor]')!.getBoundingClientRect();
      setAt({ left: Math.round(editor.left - 30), top: Math.round(p.top), height: Math.round(p.height) });
    };
    const away = () => { target.current = null; setAt(null); };
    document.addEventListener('pointermove', move, { passive: true });
    document.addEventListener('scroll', away, true);
    return () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('scroll', away, true);
    };
  }, []);

  const hold = (event: MouseEvent) => {
    const paragraph = target.current;
    const selection = typeof window !== 'undefined' ? window.getSelection() : null;
    if (!paragraph || !selection) return;
    const editor = paragraph.closest('[data-write-editor]');
    const from = event.shiftKey && anchor.current?.isConnected && anchor.current.closest('[data-write-editor]') === editor
      ? anchor.current
      : paragraph;
    if (from === paragraph) anchor.current = paragraph;
    const before = from.compareDocumentPosition(paragraph) & Node.DOCUMENT_POSITION_PRECEDING;
    const [first, last] = before ? [paragraph, from] : [from, paragraph];
    onGesture();
    const range = document.createRange();
    range.setStart(first, 0);
    range.setEnd(last, last.childNodes.length);
    selection.removeAllRanges();
    selection.addRange(range);
  };

  if (!at) return null;
  return (
    <button
      type="button"
      className="nb-hold"
      data-paragraph-hold=""
      aria-label="Hold this paragraph (Shift-click to hold through to here)"
      title="Hold this paragraph · Shift-click to extend"
      style={{ ...style, left: at.left, top: at.top, height: Math.max(22, at.height) }}
      onPointerDown={(event) => event.preventDefault()}
      onMouseDown={(event) => event.preventDefault()}
      onClick={hold}
    />
  );
}
