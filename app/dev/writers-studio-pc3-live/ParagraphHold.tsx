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
 * Two page kinds exist: a single section (contentEditable paragraphs, [data-write-editor] p) and the whole chapter
 * (one textarea per section inside [data-whole-manuscript-section]). A textarea has no paragraph elements, so its
 * paragraphs are measured with a hidden mirror of the same width and type.
 *
 * Pointer only for now (mouse and trackpad). Touch is left to the device's own selection until it has its own design.
 */

type Box = { top: number; bottom: number; left: number; right: number };
type Spot =
  | { kind: 'p'; paragraph: HTMLElement; box: Box; textLeft: number }
  | { kind: 'ta'; area: HTMLTextAreaElement; start: number; end: number; box: Box; textLeft: number };

const MIRRORED = [
  'boxSizing', 'width', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth',
  'borderBottomWidth', 'borderLeftWidth', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontVariant', 'letterSpacing',
  'lineHeight', 'textTransform', 'wordSpacing', 'textIndent', 'tabSize', 'wordBreak', 'overflowWrap', 'hyphens',
] as const;

const cache = new WeakMap<HTMLTextAreaElement, { key: string; spans: Array<{ start: number; end: number; top: number; bottom: number }> }>();

/** Where each run of characters sits inside a textarea, relative to the textarea's own top (unscrolled). */
function measure(area: HTMLTextAreaElement, runs: Array<{ start: number; end: number }>): Array<{ top: number; bottom: number }> {
  const style = getComputedStyle(area);
  const mirror = document.createElement('div');
  for (const name of MIRRORED) (mirror.style as unknown as Record<string, string>)[name] = style[name as keyof CSSStyleDeclaration] as string;
  Object.assign(mirror.style, { position: 'absolute', visibility: 'hidden', top: '0', left: '-99999px', whiteSpace: 'pre-wrap', overflow: 'hidden', height: 'auto' });
  const value = area.value;
  let at = 0;
  const marks: HTMLSpanElement[] = [];
  for (const run of runs) {
    mirror.appendChild(document.createTextNode(value.slice(at, run.start)));
    const span = document.createElement('span');
    span.textContent = value.slice(run.start, run.end) || '​';
    mirror.appendChild(span);
    marks.push(span);
    at = run.end;
  }
  mirror.appendChild(document.createTextNode(value.slice(at) + '​'));
  document.body.appendChild(mirror);
  const origin = mirror.getBoundingClientRect().top;
  const out = marks.map((span) => {
    const rects = span.getClientRects();
    const first = rects[0];
    const last = rects[rects.length - 1];
    return first && last ? { top: first.top - origin, bottom: last.bottom - origin } : { top: 0, bottom: 0 };
  });
  mirror.remove();
  return out;
}

function paragraphsOf(area: HTMLTextAreaElement) {
  const key = `${area.clientWidth}|${area.value.length}|${area.value.slice(0, 64)}|${area.value.slice(-64)}`;
  const kept = cache.get(area);
  if (kept && kept.key === key) return kept.spans;
  const runs: Array<{ start: number; end: number }> = [];
  for (const match of area.value.matchAll(/[^\n]*\S[^\n]*/g)) runs.push({ start: match.index!, end: match.index! + match[0].length });
  const boxes = measure(area, runs);
  const spans = runs.map((run, i) => ({ ...run, ...boxes[i]! }));
  cache.set(area, { key, spans });
  return spans;
}

/** The on-screen box of a textarea's current selection, for placing "Ask MAIA" beside it. */
export function textareaSelectionBox(area: HTMLTextAreaElement): Box | null {
  const { selectionStart: start, selectionEnd: end } = area;
  if (end <= start) return null;
  const [box] = measure(area, [{ start, end }]);
  if (!box) return null;
  const frame = area.getBoundingClientRect();
  return { top: frame.top - area.scrollTop + box.top, bottom: frame.top - area.scrollTop + box.bottom, left: frame.left, right: frame.right };
}

function spotAt(x: number, y: number, over: Element | null): Spot | null {
  const inText = over?.closest?.('[data-write-editor] p') as HTMLElement | null;
  const near = (box: DOMRect) => y >= box.top && y <= box.bottom && x < box.right && x >= box.left - 72;
  const paragraphSpot = (paragraph: HTMLElement): Spot => {
    const b = paragraph.getBoundingClientRect();
    const editor = paragraph.closest<HTMLElement>('[data-write-editor]')!.getBoundingClientRect();
    return { kind: 'p', paragraph, box: { top: b.top, bottom: b.bottom, left: b.left, right: b.right }, textLeft: editor.left };
  };
  if (inText) return paragraphSpot(inText);
  for (const editor of Array.from(document.querySelectorAll<HTMLElement>('[data-write-editor]'))) {
    const box = editor.getBoundingClientRect();
    if (!near(box) || x >= box.left) continue;
    const found = Array.from(editor.querySelectorAll<HTMLElement>('p')).find((p) => {
      const b = p.getBoundingClientRect();
      return y >= b.top - 4 && y <= b.bottom + 4;
    });
    return found ? paragraphSpot(found) : null;
  }
  const areas = Array.from(document.querySelectorAll<HTMLTextAreaElement>('[data-whole-manuscript-section] textarea'));
  for (const area of areas) {
    const frame = area.getBoundingClientRect();
    if (!near(frame)) continue;
    const pad = parseFloat(getComputedStyle(area).paddingLeft) || 0;
    if (over !== area && x >= frame.left + pad) continue;
    const local = y - frame.top + area.scrollTop;
    const hit = paragraphsOf(area).find((s) => local >= s.top - 4 && local <= s.bottom + 4);
    if (!hit) return null;
    const top = frame.top - area.scrollTop + hit.top;
    return {
      kind: 'ta', area, start: hit.start, end: hit.end,
      box: { top, bottom: top + (hit.bottom - hit.top), left: frame.left, right: frame.right }, textLeft: frame.left + pad,
    };
  }
  return null;
}

/* Founder walk 2026-12-15: a held passage is the centre of attention. The page scrolls just enough that the whole
   passage sits in view above MAIA's panel, with a little text before it for context. The panel and the page each keep
   their own scroll, so a long conversation never moves the passage. */
function revealBox(box: { top: number; bottom: number }, from: Element | null) {
  const scroller = from?.closest<HTMLElement>('.fr-write-scroll, [data-whole-manuscript]')
    ?? document.querySelector<HTMLElement>('.fr-write-scroll');
  if (!scroller) return;
  const frame = scroller.getBoundingClientRect();
  const panel = document.querySelector<HTMLElement>('aside.fr-maia');
  const panelBox = panel && getComputedStyle(panel).position === 'fixed' ? panel.getBoundingClientRect() : null;
  const panelTop = panelBox && panelBox.height > 0 && panelBox.top > frame.top ? panelBox.top : Infinity;
  const viewTop = frame.top + 56;
  /* The talk bar floats over the page's foot; the passage must clear it too. */
  let barTop = Infinity;
  for (const area of document.querySelectorAll<HTMLTextAreaElement>('textarea')) {
    if (panel?.contains(area) || scroller.contains(area)) continue;
    let el: HTMLElement | null = area;
    while (el && getComputedStyle(el).position !== 'fixed') el = el.parentElement;
    const box = el?.getBoundingClientRect();
    if (box && box.height > 0 && box.top > frame.top + 100) barTop = Math.min(barTop, box.top);
  }
  const viewBottom = Math.min(frame.bottom, panelTop, barTop) - 24;
  let delta = 0;
  if (box.bottom - box.top > viewBottom - viewTop || box.top < viewTop) delta = box.top - viewTop;
  else if (box.bottom > viewBottom) delta = box.bottom - viewBottom;
  if (Math.abs(delta) > 2) scroller.scrollBy({ top: delta, behavior: 'smooth' });
}

/** Bring the writer's current selection fully into view (after a hold or a triple-click). */
export function revealSelection() {
  const active = document.activeElement;
  if (active instanceof HTMLTextAreaElement) {
    const box = textareaSelectionBox(active);
    if (box) revealBox(box, active);
    return;
  }
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return;
  const range = selection.getRangeAt(0);
  const rect = range.getBoundingClientRect();
  if (rect.height === 0) return;
  const node = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
  revealBox(rect, node);
}

/** Bring a passage MAIA took the writer to into view, found by its opening words in the page. */
export function revealPassageText(text: string) {
  const probe = text.replace(/\s+/g, ' ').trim().slice(0, 60);
  if (probe.length < 12) return;
  const paragraph = [...document.querySelectorAll<HTMLElement>('[data-write-editor] p')]
    .find((p) => p.innerText.replace(/\s+/g, ' ').includes(probe));
  if (paragraph) revealBox(paragraph.getBoundingClientRect(), paragraph);
}

export function ParagraphHold({ onGesture, style }: { onGesture: () => void; style?: CSSProperties }) {
  const [at, setAt] = useState<{ left: number; top: number; height: number } | null>(null);
  const target = useRef<Spot | null>(null);
  const anchor = useRef<Spot | null>(null);

  useEffect(() => {
    const move = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      const over = event.target as Element | null;
      if (over?.closest?.('[data-paragraph-hold]')) return;
      const spot = spotAt(event.clientX, event.clientY, over);
      if (!spot) {
        target.current = null;
        setAt(null);
        return;
      }
      const was = target.current;
      if (was && (spot.kind === 'p' ? was.kind === 'p' && was.paragraph === spot.paragraph
        : was.kind === 'ta' && was.area === spot.area && was.start === spot.start)) return;
      target.current = spot;
      setAt({ left: Math.round(spot.textLeft - 36), top: Math.round(spot.box.top), height: Math.round(spot.box.bottom - spot.box.top) });
    };
    const away = () => { target.current = null; setAt(null); };
    const triple = (event: globalThis.MouseEvent) => {
      if (event.detail < 3) return;
      const over = event.target as Element | null;
      if (!over?.closest?.('[data-write-editor], [data-whole-manuscript-section]')) return;
      window.setTimeout(revealSelection, 0);
    };
    document.addEventListener('mouseup', triple);
    document.addEventListener('pointermove', move, { passive: true });
    document.addEventListener('scroll', away, true);
    return () => {
      document.removeEventListener('mouseup', triple);
      document.removeEventListener('pointermove', move);
      document.removeEventListener('scroll', away, true);
    };
  }, []);

  const hold = (event: MouseEvent) => {
    const spot = target.current;
    if (!spot) return;
    const prior = anchor.current;
    onGesture();
    if (spot.kind === 'ta') {
      const extend = event.shiftKey && prior?.kind === 'ta' && prior.area === spot.area && prior.area.isConnected;
      if (!extend) anchor.current = spot;
      const start = extend ? Math.min(prior.start, spot.start) : spot.start;
      const end = extend ? Math.max(prior.end, spot.end) : spot.end;
      const keep = spot.area.closest<HTMLElement>('[data-whole-manuscript]')?.scrollTop;
      spot.area.focus({ preventScroll: true });
      spot.area.setSelectionRange(start, end);
      const scroller = spot.area.closest<HTMLElement>('[data-whole-manuscript]');
      if (scroller && keep !== undefined) scroller.scrollTop = keep;
      document.dispatchEvent(new Event('selectionchange'));
      window.setTimeout(revealSelection, 0);
      return;
    }
    const selection = window.getSelection();
    if (!selection) return;
    const paragraph = spot.paragraph;
    const editor = paragraph.closest('[data-write-editor]');
    const from = event.shiftKey && prior?.kind === 'p' && prior.paragraph.isConnected && prior.paragraph.closest('[data-write-editor]') === editor
      ? prior.paragraph
      : paragraph;
    if (from === paragraph) anchor.current = spot;
    const before = from.compareDocumentPosition(paragraph) & Node.DOCUMENT_POSITION_PRECEDING;
    const [first, last] = before ? [paragraph, from] : [from, paragraph];
    const range = document.createRange();
    range.setStart(first, 0);
    range.setEnd(last, last.childNodes.length);
    selection.removeAllRanges();
    selection.addRange(range);
    window.setTimeout(revealSelection, 0);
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
