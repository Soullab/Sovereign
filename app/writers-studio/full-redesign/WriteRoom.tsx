'use client';

/**
 * PC3-S3 — Write Resting + Full Canvas, composed in the accepted Light Shell.
 *
 * Governing law (founder, CR1): Entering full canvas changes the field, not the
 * work. One editor. More room. No loss.
 *
 * What that means here, mechanically:
 *  - there is ONE editor. It lives in a memoised component whose props never
 *    change, so toggling Full Canvas never re-renders it, and the Shell keeps the
 *    Work region at the same place in the tree, so it is never remounted;
 *  - Full Canvas is a presentation state. The product bar, manuscript context and
 *    Previous/Next recede; the page, its place, its version and its save state
 *    stay exactly as they were;
 *  - Return and Escape are two mechanisms for ONE return action, and both land
 *    on the same state: same Work, place, passage, selection, cursor, version,
 *    save state, with focus back in the editor.
 *
 * Truth law carried from CR0 / PC2: manuscript first; no resident MAIA; no
 * formatting model or toolbar (plain-text editing only); `Saved · Draft v12` is
 * fixture truth, and an edit here reports "Unsaved" rather than pretending to
 * save — there is no save engine behind this room.
 *
 * This component fetches nothing, writes nothing and navigates nowhere. Acts
 * that would move the member (chapters, Previous/Next) are reported via `onAct`.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { WRITE_COPY } from './fixtures';
import { typesetManuscriptBody } from './manuscriptTypesetting';
import { projectRawBodyToDisplay } from './j7SourceDisplayProjection';

// The live room names the editor after the member's own Work, so copy values
// are strings, not the fixture's literal text.
type Copy = { readonly [K in keyof typeof WRITE_COPY]: string };

export type WriteChapterView = {
  id: string;
  label: string;
  title?: string;
  status?: 'conflict' | 'error';
  /** Navigation-only manuscript structure. Optional so fixture mode stays valid. */
  role?: 'part' | 'chapter' | 'section' | 'other';
  depth?: 1 | 2 | 3 | null;
};

export type WriteBlockKind = 'paragraph' | 'epigraph' | 'subhead' | 'list' | 'folio';

export type WriteBlock = {
  text: string;
  kind: WriteBlockKind;
};

export type WriteRoomData = {
  work: string;
  heading: string;
  chapters: ReadonlyArray<WriteChapterView>;
  currentChapterId: string;
  place: string;
  title: string;
  paragraphs: ReadonlyArray<string>;
  /** Presentation-only structure recovered from the manuscript's own whitespace/layout. */
  blocks?: ReadonlyArray<WriteBlock>;
  heldParagraph?: number;
  activeStatus?: 'conflict' | 'error';
  /** Fixture may name a version; live A1 must omit the internal draft counter. */
  version?: string;
  saveState: string;
  unsaved: string;
};

const isHigh = (c: number) => c >= 0xd800 && c <= 0xdbff;
const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff;
/** True when `i` falls between the two halves of a surrogate pair or of CRLF. */
const splitsUnit = (raw: string, i: number) => i > 0 && i < raw.length
  && ((isHigh(raw.charCodeAt(i - 1)) && isLow(raw.charCodeAt(i))) || raw.slice(i - 1, i + 1) === '\r\n');

/**
 * R1 (#1800, Phase 0 crossing X1): the raw span a Backspace/Delete removes.
 *
 * A deletion may never split a character. Before this, a collapsed Backspace
 * removed one UTF-16 code unit, so one keystroke after an emoji left a lone
 * surrogate: text PostgreSQL cannot store.
 *
 * The browser's own target range is preferred, because native deletion already
 * follows each script's convention (a whole emoji family; one Devanagari or
 * Arabic vowel sign at a time). It is trusted only when it ends (backward) or
 * starts (forward) at the caret and neither boundary splits a surrogate pair
 * or CRLF. Otherwise: one whole code point, or CRLF as a pair.
 */
export function deletionSpan(
  raw: string,
  start: number,
  end: number,
  direction: 'backward' | 'forward',
  target: readonly [number, number] | null,
): [number, number] {
  if (start !== end) return [start, end];
  const caret = start;
  if (target && target[0] < target[1] && target[0] >= 0 && target[1] <= raw.length
    && (direction === 'backward' ? target[1] === caret : target[0] === caret)
    && !splitsUnit(raw, target[0]) && !splitsUnit(raw, target[1])) {
    return [target[0], target[1]];
  }
  if (direction === 'backward') {
    if (caret === 0) return [caret, caret];
    const step = raw.slice(caret - 2, caret) === '\r\n'
      || (caret >= 2 && isLow(raw.charCodeAt(caret - 1)) && isHigh(raw.charCodeAt(caret - 2))) ? 2 : 1;
    return [caret - step, caret];
  }
  if (caret >= raw.length) return [caret, caret];
  const step = raw.slice(caret, caret + 2) === '\r\n'
    || (isHigh(raw.charCodeAt(caret)) && isLow(raw.charCodeAt(caret + 1))) ? 2 : 1;
  return [caret, caret + step];
}

export type WriteRoomReadback = {
  sectionId: string;
  requestedBody: string;
  /** Null while native input prevents an exact display readback. */
  visibleBody: string | null;
  state: 'current' | 'deferred' | 'refused';
};

export function isWriteRoomReadbackCurrent(
  readback: WriteRoomReadback | null,
  sectionId: string | null,
  body: string,
): boolean {
  return readback !== null && readback.state === 'current'
    && readback.sectionId === sectionId
    && readback.requestedBody === body && readback.visibleBody === body;
}

export type WriteRoomLivePorts = {
  /** A1 is the authority when supplied; fixture mode leaves this absent. */
  saveState?: string;
  /** Exact section body before presentation typesetting. Live editing authority only. */
  canonicalBody?: string;
  onEditBody?: (body: string) => void;
  /** Display acknowledgment only; must not create an author edit or save. */
  onReadback?: (readback: WriteRoomReadback) => void;
  onPrevious?: () => void;
  onNext?: () => void;
  /**
   * Whether there is a section to move to. `false` = there is none, and the button says so instead of doing nothing
   * (guided beta session 2026-11-19, F3: on a one-section Work "Next" silently did nothing). Absent = unknown, unchanged behaviour.
   */
  hasPrevious?: boolean;
  hasNext?: boolean;
  onOpenChapter?: (chapterId: string) => void;
};

/** Said when a move has nowhere to go. No control is named: the writer only needs to know why nothing moved. */
export const WRITE_MOVE_EDGE_COPY = {
  previous: 'This is the first section of your Work.',
  next: 'This is the last section of your Work.',
} as const;

export type WriteRoomProps = {
  fixture: WriteRoomData;
  copy: Copy;
  /** Full Canvas is owned by the room's host so the Shell can recede with it. */
  canvas: boolean;
  onCanvasChange: (canvas: boolean) => void;
  onAct?: (act: string) => void;
  live?: WriteRoomLivePorts;
  /**
   * The writer's own line from "What's calling this one?" (living_works.purpose), shown above their page (live walk
   * WS-LIVE-WALK-01 W11: the idea was kept but appeared nowhere inside the Work). Display only; never sent or edited here.
   */
  spark?: string | null;
  /** The notebook (founder 2026-12-14): chapter heading and words only. Saving and moving on wait quietly at the end of the page. */
  quiet?: boolean;
};

/** A saved selection, as live DOM positions inside the editor. */
type Held = { anchorNode: Node; anchorOffset: number; focusNode: Node; focusOffset: number };

function countWords(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

export function WriteRoom({ fixture, copy, canvas, onCanvasChange, onAct, live, spark, quiet = false }: WriteRoomProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const held = useRef<Held | null>(null);
  const liveRef = useRef<WriteRoomLivePorts | undefined>(live);
  liveRef.current = live;
  const [moveEdge, setMoveEdge] = useState<'previous' | 'next' | null>(null);
  /* The edge note describes the section it was said on; a different section must not inherit it. */
  useEffect(() => { setMoveEdge(null); }, [fixture.currentChapterId]);
  const [localSaveState, setLocalSaveState] = useState<string>(fixture.saveState);
  const [words, setWords] = useState<number>(() => countWords(live?.canonicalBody ?? fixture.paragraphs.join(' ')));
  const saveState = live?.saveState ?? localSaveState;

  // The editor's selection is remembered whenever it changes inside the editor.
  useEffect(() => {
    const remember = () => {
      const ed = editorRef.current;
      const sel = typeof window === 'undefined' ? null : window.getSelection();
      if (!ed || !sel || sel.rangeCount === 0 || !sel.anchorNode || !sel.focusNode) return;
      if (!ed.contains(sel.anchorNode) || !ed.contains(sel.focusNode)) return;
      held.current = { anchorNode: sel.anchorNode, anchorOffset: sel.anchorOffset, focusNode: sel.focusNode, focusOffset: sel.focusOffset };
    };
    document.addEventListener('selectionchange', remember);
    return () => document.removeEventListener('selectionchange', remember);
  }, []);

  /** Focus the editor and put the remembered selection (and so the cursor) back. */
  const restore = useCallback(() => {
    const ed = editorRef.current;
    if (!ed) return;
    ed.focus({ preventScroll: true });
    const h = held.current;
    const sel = window.getSelection();
    if (h && sel && ed.contains(h.anchorNode) && ed.contains(h.focusNode)) {
      sel.setBaseAndExtent(h.anchorNode, h.anchorOffset, h.focusNode, h.focusOffset);
      const el = h.focusNode instanceof Element ? h.focusNode : h.focusNode.parentElement;
      el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, []);

  // Opening state: the held passage is selected, the cursor at its end, focus in the editor.
  useLayoutEffect(() => {
    const ed = editorRef.current;
    if (!ed) return;
    const p = ed.querySelector<HTMLElement>('[data-held]');
    const text = p?.firstChild;
    if (!p || !text) {
      ed.focus({ preventScroll: true });
      return;
    }
    held.current = { anchorNode: text, anchorOffset: 0, focusNode: text, focusOffset: (text.textContent ?? '').length };
    restore();
  }, [restore]);

  // After every change of field, the editor gets its focus and selection back.
  const firstRender = useRef(true);
  useLayoutEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    restore();
  }, [canvas, restore]);

  const enter = useCallback(() => onCanvasChange(true), [onCanvasChange]);
  const leave = useCallback(() => onCanvasChange(false), [onCanvasChange]);

  // Escape is the keyboard route to the SAME return action as the Return control.
  useEffect(() => {
    if (!canvas) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      leave();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canvas, leave]);

  const onEdited = useCallback((body: string) => {
    if (liveRef.current?.onEditBody) liveRef.current.onEditBody(body);
    else setLocalSaveState(fixture.unsaved);
    setWords(countWords(body));
  }, [fixture.unsaved]);

  const onReadback = useCallback((readback: WriteRoomReadback) => {
    if (readback.visibleBody !== null) setWords(countWords(readback.visibleBody));
    liveRef.current?.onReadback?.(readback);
  }, []);

  // Keep the editor's focus when a control is pressed with the pointer.
  const keepFocus = (e: React.MouseEvent) => e.preventDefault();

  const foot = (
      <div className="fr-write-foot">
        {quiet ? (
          <span className="fr-write-words" data-save-state="" role="status" aria-live="polite">{saveState}</span>
        ) : (
          <span className="fr-write-words" data-word-count="">
            {words} words
          </span>
        )}
        {/* Nowhere to go either way (a single piece): no Previous / Next at all. */}
        {canvas || (live?.hasPrevious === false && live?.hasNext === false) ? null : (
          <nav className="fr-write-move" aria-label="Move through the manuscript">
            <button
              type="button"
              data-move="previous"
              aria-disabled={live?.hasPrevious === false ? true : undefined}
              onMouseDown={keepFocus}
              onClick={() => {
                if (liveRef.current?.hasPrevious === false) { setMoveEdge('previous'); return; }
                setMoveEdge(null);
                if (liveRef.current?.onPrevious) liveRef.current.onPrevious(); else onAct?.(`${copy.previous} section`);
              }}
            >
              <Arrow dir="left" />
              {copy.previous}
            </button>
            <span aria-hidden="true" className="fr-write-move-sep" />
            <button
              type="button"
              data-move="next"
              aria-disabled={live?.hasNext === false ? true : undefined}
              onMouseDown={keepFocus}
              onClick={() => {
                if (liveRef.current?.hasNext === false) { setMoveEdge('next'); return; }
                setMoveEdge(null);
                if (liveRef.current?.onNext) liveRef.current.onNext(); else onAct?.(`${copy.next} section`);
              }}
            >
              {copy.next}
              <Arrow dir="right" />
            </button>
          </nav>
        )}
        {/* Always mounted so screen readers announce the change; empty until a move has nowhere to go. */}
        <span className="fr-write-move-note" role="status" data-move-edge={moveEdge ?? undefined}>
          {moveEdge ? WRITE_MOVE_EDGE_COPY[moveEdge] : ''}
        </span>
      </div>
  );

  return (
    <div className="fr-write" data-quiet={quiet ? 'true' : undefined} data-write-room="" data-canvas={canvas ? 'full' : 'resting'}>
      {quiet ? null : <div className="fr-write-top">
        <div className="fr-write-lead">
          {canvas ? (
            <button type="button" className="fr-write-return" data-return="" aria-label={copy.returnLabel} onMouseDown={keepFocus} onClick={leave}>
              <Arrow dir="left" />
              {copy.ret}
            </button>
          ) : null}
        </div>
        <nav className="fr-write-crumb" aria-label="Place in the Work">
          <span>{fixture.work}</span>
          {fixture.place ? <><Chevron /><span aria-current="location">{fixture.place}</span></> : null}
        </nav>
        <div className="fr-write-right">
          <div className="fr-write-state" data-write-state="" role="status" aria-live="polite">
            <span className="fr-write-saved" data-save-state="">
              <i aria-hidden="true" data-dirty={saveState === 'Saved' ? undefined : ''} />
              {saveState}
            </span>
            {fixture.version ? (
              <span className="fr-write-version" data-version="">
                {fixture.version}
              </span>
            ) : null}
          </div>
          <div className="fr-write-trail">
            {canvas ? null : (
              <button type="button" className="fr-write-fc" data-full-canvas="" aria-label={copy.fullCanvasLabel} onMouseDown={keepFocus} onClick={enter}>
                {copy.fullCanvas}
                <ExpandIcon />
              </button>
            )}
          </div>
        </div>
      </div>}

      <div className="fr-write-scroll">
        <div className="fr-write-page">
          {spark?.trim() ? (
            <p className="fr-write-spark" data-write-spark="true"
              style={{ margin: '0 0 6px', fontStyle: 'italic', opacity: 0.72, fontSize: '0.95em' }}>
              What’s calling this one: “{spark.trim()}”
            </p>
          ) : null}
          {fixture.title ? <h1 className="fr-write-title">{fixture.title}</h1> : null}
          {fixture.activeStatus === 'conflict' ? (
            <p className="fr-write-ch-title" data-conflict-marker-section role="note">
              Needs attention — this section was changed elsewhere. What you wrote here is kept on this page and has not been saved.
            </p>
          ) : null}
          <Editor
            key={fixture.currentChapterId}
            editorRef={editorRef}
            sectionId={fixture.currentChapterId}
            paragraphs={fixture.paragraphs}
            blocks={fixture.blocks}
            heldParagraph={fixture.heldParagraph}
            label={copy.editorLabel}
            canonicalBody={live?.canonicalBody}
            onEdited={onEdited}
            onReadback={onReadback}
          />
          {quiet ? foot : null}
        </div>
      </div>

      {quiet ? null : foot}
    </div>
  );
}

/**
 * The ONE editor. Plain-text only (`plaintext-only`): the browser offers no
 * bold/italic/list commands, so no formatting model can arrive by keystroke.
 * Its props never change across Full Canvas, so it never re-renders there.
 */
/**
 * Disposable J7 experiment only: canonical source string + lossless projection
 * segments. Existing product source must remain untouched until full acceptance.
 */
const Editor = memo(function Editor({
  editorRef,
  sectionId,
  paragraphs,
  blocks,
  heldParagraph,
  label,
  canonicalBody,
  onEdited,
  onReadback,
}: {
  editorRef: React.RefObject<HTMLDivElement>;
  sectionId: string;
  paragraphs: ReadonlyArray<string>;
  blocks?: ReadonlyArray<WriteBlock>;
  heldParagraph?: number;
  label: string;
  canonicalBody?: string;
  onEdited: (body: string) => void;
  onReadback: (readback: WriteRoomReadback) => void;
}) {
  const [initial] = useState(() => ({
    body: canonicalBody ?? paragraphs.join('\n\n'),
    blocks: blocks ?? paragraphs.map((text) => ({ text, kind: 'paragraph' as const })),
    heldParagraph,
  }));
  const canonicalRef = useRef(initial.body);
  const projectionRef = useRef<ReturnType<typeof projectRawBodyToDisplay> | null>(null);
  const pendingRef = useRef<{ body: string; caret: number; inputType: string } | null>(null);
  // This is the last canonical prop acknowledged by this editor, not merely
  // the last value observed. Refused replacements never become its baseline.
  const acknowledgedPropRef = useRef(initial.body);
  const composingRef = useRef(false);
  /**
   * R4 (#1800, X2): an input-method composition in progress. `range` is the raw
   * source range it replaces, recorded before the browser draws anything;
   * null means no unambiguous source position, so the composition is refused.
   * `finalText` holds a finished word the browser has already drawn and will
   * announce with `input`.
   */
  const compositionRef = useRef<{ range: [number, number] | null; finalText: string | null } | null>(null);
  const [reconciliationTick, setReconciliationTick] = useState(0);

  const reportReadback = useCallback((state: WriteRoomReadback['state'], visibleBody: string | null) => {
    if (typeof canonicalBody === 'string') {
      onReadback({ sectionId, requestedBody: canonicalBody, visibleBody, state });
    }
  }, [canonicalBody, onReadback, sectionId]);

  const currentProjection = (body: string) => {
    const normalized = body.replace(/\r\n?/g, '\n');
    let displayBlocks = typesetManuscriptBody(normalized);
    let projection = projectRawBodyToDisplay(body, displayBlocks);
    // The typesetter returns one empty display block for whitespace-only source.
    // In the editable view, show those authored characters rather than losing them.
    if (!projection.ok && normalized.trim() === '' && normalized.length > 0) {
      displayBlocks = [{ text: normalized, kind: 'paragraph' }];
      projection = projectRawBodyToDisplay(body, displayBlocks);
    }
    return { projection, displayBlocks };
  };

  const nodeLength = (node: Node): number => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent?.length ?? 0;
    if (node instanceof HTMLBRElement) return 1;
    return Array.from(node.childNodes).reduce((n, child) => n + nodeLength(child), 0);
  };

  const domPointToNormalized = (root: HTMLElement, target: Node, offset: number): number | null => {
    if (target !== root && !root.contains(target)) return null;
    const pointInside = (node: Node, localOffset: number): number => {
      if (node.nodeType === Node.TEXT_NODE) return Math.max(0, Math.min(localOffset, node.textContent?.length ?? 0));
      if (node instanceof HTMLBRElement) return localOffset > 0 ? 1 : 0;
      return Array.from(node.childNodes).slice(0, Math.max(0, Math.min(localOffset, node.childNodes.length))).reduce((sum, c) => sum + nodeLength(c), 0);
    };
    const walk = (node: Node, base: number): { found: boolean; value: number } => {
      if (node === target) return { found: true, value: base + pointInside(node, offset) };
      let cursor = base;
      for (const child of Array.from(node.childNodes)) {
        const result = walk(child, cursor);
        if (result.found) return result;
        cursor += nodeLength(child);
      }
      return { found: false, value: -1 };
    };
    const result = walk(root, 0);
    return result.found ? result.value : null;
  };

  const normalizedToDomPoint = (root: HTMLElement, wanted: number): [Node, number] | null => {
    const walk = (node: Node, base: number): [Node, number] | null => {
      if (node.nodeType === Node.TEXT_NODE) {
        const len = node.textContent?.length ?? 0;
        return wanted >= base && wanted <= base + len ? [node, wanted - base] : null;
      }
      if (node instanceof HTMLBRElement) {
        const parent = node.parentNode;
        if (!parent) return null;
        const index = Array.prototype.indexOf.call(parent.childNodes, node) as number;
        if (wanted === base) return [parent, index];
        if (wanted === base + 1) return [parent, index + 1];
        return null;
      }
      if (node.childNodes.length === 0) {
        return wanted === base ? [node, 0] : null;
      }
      let cursor = base;
      for (const child of Array.from(node.childNodes)) {
        const found = walk(child, cursor);
        if (found) return found;
        cursor += nodeLength(child);
      }
      if (wanted === cursor) return [node, node.childNodes.length];
      return null;
    };
    return walk(root, 0);
  };

  const renderCanonical = useCallback((body: string, caretRaw: number, restoreSelection = true): boolean => {
    const root = editorRef.current;
    if (!root) return false;
    const { projection, displayBlocks } = currentProjection(body);
    root.replaceChildren();
    projectionRef.current = projection;
    canonicalRef.current = body;
    root.dataset.j7Canonical = body;
    root.dataset.j7Reconcile = projection.ok ? '' : 'projection:' + (projection.reason ?? 'unknown');
    if (!projection.ok) {
      // Keep source safe. This display is intentionally read-only/unqualified.
      const fallback = document.createElement('p');
      fallback.dataset.j7ProjectionRefused = '';
      fallback.style.whiteSpace = 'pre-wrap';
      fallback.textContent = body.replace(/\r\n?/g, '\n');
      root.appendChild(fallback);
      root.setAttribute('contenteditable', 'false');
      return false;
    }
    root.setAttribute('contenteditable', 'plaintext-only');
    const normToRaw = projection.normalizedBoundaryToRaw;
    const appendVisibleGap = (holder: HTMLElement, text: string, normStart: number) => {
      let cursor = 0;
      for (const match of text.matchAll(/\n/g)) {
        const index = match.index ?? 0;
        if (index > cursor) {
          const chunk = document.createElement('span');
          chunk.dataset.j7NormalizedStart = String(normStart + cursor);
          chunk.dataset.j7NormalizedEnd = String(normStart + index);
          chunk.style.whiteSpace = 'pre-wrap';
          chunk.textContent = text.slice(cursor, index);
          holder.appendChild(chunk);
        }
        const br = document.createElement('br');
        br.dataset.j7GapBreak = '';
        br.dataset.j7NormalizedStart = String(normStart + index);
        br.dataset.j7NormalizedEnd = String(normStart + index + 1);
        holder.appendChild(br);
        cursor = index + 1;
      }
      if (cursor < text.length) {
        const chunk = document.createElement('span');
        chunk.dataset.j7NormalizedStart = String(normStart + cursor);
        chunk.dataset.j7NormalizedEnd = String(normStart + text.length);
        chunk.style.whiteSpace = 'pre-wrap';
        chunk.textContent = text.slice(cursor);
        holder.appendChild(chunk);
      }
    };

    let lastBlock: HTMLElement | null = null;
    for (const [segmentIndex, segment] of projection.segments.entries()) {
      const text = projection.normalizedBody.slice(segment.normalizedStart, segment.normalizedEnd);
      // Horizontal whitespace typed at the very end of the last paragraph belongs to that line. As a sibling gap it sat
      // below the paragraph, so the caret drew a paragraph-margin lower until the next letter was typed.
      if (segment.kind !== 'block' && lastBlock && segmentIndex === projection.segments.length - 1 && /^[ \t]+$/.test(text)) {
        appendVisibleGap(lastBlock, text, segment.normalizedStart);
        continue;
      }
      if (segment.kind === 'block') {
        const p = document.createElement('p');
        p.dataset.writeBlock = displayBlocks[segment.blockIndex]?.kind ?? 'paragraph';
        p.dataset.j7Segment = 'block';
        p.dataset.j7BlockIndex = String(segment.blockIndex);
        p.dataset.j7NormalizedStart = String(segment.normalizedStart);
        p.dataset.j7NormalizedEnd = String(segment.normalizedEnd);
        p.style.whiteSpace = 'pre-wrap';
        p.style.fontSize = '21px';
        p.style.lineHeight = '1.72';
        p.style.fontFamily = 'Georgia, "Times New Roman", serif';
        p.style.margin = '0 0 30px 0';
        p.textContent = text;
        root.appendChild(p);
        lastBlock = p;
        continue;
      }

      const gap = document.createElement('span');
      gap.dataset.j7Segment = 'gap';
      gap.dataset.j7NormalizedStart = String(segment.normalizedStart);
      gap.dataset.j7NormalizedEnd = String(segment.normalizedEnd);
      gap.style.whiteSpace = 'pre-wrap';
      gap.style.display = 'contents';
      const previousBlock = projection.segments.some(s => s.kind === 'block' && s.normalizedEnd === segment.normalizedStart);
      const nextBlock = projection.segments.some(s => s.kind === 'block' && s.normalizedStart === segment.normalizedEnd);
      const delimiterMatch = previousBlock && nextBlock ? /\n[ \t]*\n/.exec(text) : null;
      if (!delimiterMatch) {
        appendVisibleGap(gap, text, segment.normalizedStart);
      } else {
        const delimiterStart = delimiterMatch.index;
        const delimiterEnd = delimiterStart + delimiterMatch[0].length;
        appendVisibleGap(gap, text.slice(0, delimiterStart), segment.normalizedStart);
        const hidden = document.createElement('span');
        hidden.dataset.j7GapBase = '';
        hidden.dataset.j7NormalizedStart = String(segment.normalizedStart + delimiterStart);
        hidden.dataset.j7NormalizedEnd = String(segment.normalizedStart + delimiterEnd);
        hidden.style.display = 'inline-block';
        hidden.style.width = '0';
        hidden.style.height = '0';
        hidden.style.overflow = 'hidden';
        hidden.style.fontSize = '0';
        hidden.style.lineHeight = '0';
        hidden.style.whiteSpace = 'pre';
        hidden.textContent = delimiterMatch[0];
        gap.appendChild(hidden);
        appendVisibleGap(gap, text.slice(delimiterEnd), segment.normalizedStart + delimiterEnd);
      }
      root.appendChild(gap);
    }
    // A truly empty source still needs a focusable caret target, but that
    // scaffold has zero canonical length and is not confused with an authored P.
    if (projection.normalizedBody.length === 0 && root.childNodes.length === 0) {
      const empty = document.createElement('p');
      empty.dataset.j7EmptyStart = '';
      empty.style.minHeight = '1.72em';
      empty.style.margin = '0 0 30px 0';
      root.appendChild(empty);
    }

    const normalizedWanted = normToRaw.indexOf(caretRaw);
    if (normalizedWanted < 0) {
      root.dataset.j7Reconcile = 'caret-not-on-source-boundary';
      return false;
    }
    if (!restoreSelection) {
      root.dataset.j7Caret = String(caretRaw);
      return true;
    }
    const point = normalizedToDomPoint(root, normalizedWanted);
    const selection = window.getSelection();
    if (point && selection) {
      selection.removeAllRanges();
      const range = document.createRange();
      range.setStart(point[0], point[1]);
      range.collapse(true);
      selection.addRange(range);
    } else {
      root.dataset.j7Reconcile = 'caret-unmapped';
      return false;
    }
    root.dataset.j7Caret = String(caretRaw);
    return true;
  }, [editorRef]);

  useLayoutEffect(() => {
    renderCanonical(initial.body, initial.body.length);
  }, [initial.body, renderCanonical]);

  useLayoutEffect(() => {
    const root = editorRef.current;
    if (!root || typeof canonicalBody !== 'string') return;

    // An authoritative replacement must not consume an unfinished native input
    // or composition. Their completion triggers a fresh reconciliation.
    if (pendingRef.current || composingRef.current) {
      root.dataset.j7Reconcile = 'external-update-deferred-native-input';
      reportReadback('deferred', null);
      return;
    }
    // Ordinary typing is already rendered by this editor before its owner
    // echoes the same body. Acknowledge it without rebuilding DOM or selection.
    if (canonicalBody === canonicalRef.current) {
      if (!projectionRef.current?.ok) {
        reportReadback('refused', null);
        return;
      }
      acknowledgedPropRef.current = canonicalBody;
      if (root.dataset.j7Reconcile?.startsWith('external-update-')) root.dataset.j7Reconcile = '';
      reportReadback('current', canonicalRef.current);
      return;
    }
    if (canonicalRef.current !== acknowledgedPropRef.current) {
      root.dataset.j7Reconcile = 'external-update-refused-local-change';
      reportReadback('refused', canonicalRef.current);
      return;
    }

    const previous = canonicalRef.current;
    const selection = window.getSelection();
    const selectionInEditor = Boolean(selection?.rangeCount && selection.anchorNode && selection.focusNode
      && root.contains(selection.anchorNode) && root.contains(selection.focusNode));
    const editorOwnsFocus = document.activeElement === root
      || Boolean(document.activeElement && root.contains(document.activeElement));
    const restoreSelection = selectionInEditor && editorOwnsFocus;
    const rawPoint = (node: Node | null, offset: number): number => {
      const normalized = node && selectionInEditor ? domPointToNormalized(root, node, offset) : null;
      return normalized === null ? previous.length
        : projectionRef.current?.normalizedBoundaryToRaw[normalized] ?? previous.length;
    };
    const oldAnchor = rawPoint(selection?.anchorNode ?? null, selection?.anchorOffset ?? 0);
    const oldFocus = rawPoint(selection?.focusNode ?? null, selection?.focusOffset ?? 0);
    // Preserve both ends and direction of a selection. Never choose the middle
    // of a surrogate pair or CRLF, both of which are source/display units.
    const clamp = (offset: number, body: string): number => {
      let point = Math.min(offset, body.length);
      if (point > 0 && point < body.length
        && ((body.charCodeAt(point - 1) >= 0xd800 && body.charCodeAt(point - 1) <= 0xdbff
          && body.charCodeAt(point) >= 0xdc00 && body.charCodeAt(point) <= 0xdfff)
          || body.slice(point - 1, point + 1) === '\r\n')) point -= 1;
      return point;
    };
    const renderReadback = (body: string): boolean => {
      const anchor = clamp(oldAnchor, body);
      const focus = clamp(oldFocus, body);
      if (!renderCanonical(body, focus, false)) return false;
      if (!restoreSelection || !selection) return true;
      const map = projectionRef.current?.normalizedBoundaryToRaw;
      const anchorPoint = normalizedToDomPoint(root, map?.indexOf(anchor) ?? -1);
      const focusPoint = normalizedToDomPoint(root, map?.indexOf(focus) ?? -1);
      if (!anchorPoint || !focusPoint) return false;
      selection.setBaseAndExtent(anchorPoint[0], anchorPoint[1], focusPoint[0], focusPoint[1]);
      return true;
    };

    if (renderReadback(canonicalBody)) {
      acknowledgedPropRef.current = canonicalBody;
      reportReadback('current', canonicalRef.current);
    } else {
      const restored = renderReadback(previous);
      root.dataset.j7Reconcile = 'external-update-refused-projection-or-caret';
      reportReadback('refused', restored ? previous : null);
    }
    // This is a readback of an existing save/Undo, never a new author edit:
    // deliberately do not call onEdited or enqueue another save.
  }, [canonicalBody, editorRef, reconciliationTick, renderCanonical, reportReadback]);

  useEffect(() => {
    const root = editorRef.current;
    if (!root) return;
    const selected = (): [number, number] | null => {
      const selection = window.getSelection();
      const projection = projectionRef.current;
      if (!selection || selection.rangeCount === 0 || !projection?.ok) return null;
      const range = selection.getRangeAt(0);
      if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null;
      const startNorm = domPointToNormalized(root, range.startContainer, range.startOffset);
      const endNorm = domPointToNormalized(root, range.endContainer, range.endOffset);
      if (startNorm === null || endNorm === null) return null;
      const startRaw = projection.normalizedBoundaryToRaw[startNorm];
      const endRaw = projection.normalizedBoundaryToRaw[endNorm];
      if (startRaw === undefined || endRaw === undefined) return null;
      return [Math.min(startRaw, endRaw), Math.max(startRaw, endRaw)];
    };
    const dominantEol = (body: string) => {
      const matches = body.match(/\r\n|\r|\n/g) ?? [];
      if (!matches.length) return '\n';
      const counts: Record<string, number> = {};
      for (const eol of matches) counts[eol] = (counts[eol] ?? 0) + 1;
      return Object.entries(counts).sort((a,b) => b[1]-a[1])[0]![0];
    };
    const normalizeInsertedEols = (value: string) => value.replace(/\r\n?/g, '\n').replace(/\n/g, dominantEol(canonicalRef.current));
    const commit = (type: string, data: string | null, targetRange?: StaticRange | null) => {
      const range = selected();
      if (!range) { root.dataset.j7Reconcile = 'unmapped-selection'; return false; }
      let [start, end] = range;
      let insert = '';
      const raw = canonicalRef.current;
      // The browser's own deletion extent (one emoji family, one Devanagari
      // vowel sign, …), mapped to raw offsets. deletionSpan decides whether
      // it can be trusted; it never is when it would split a character.
      let target: [number, number] | null = null;
      const projection = projectionRef.current;
      if (targetRange && projection?.ok) {
        const s = domPointToNormalized(root, targetRange.startContainer, targetRange.startOffset);
        const e = domPointToNormalized(root, targetRange.endContainer, targetRange.endOffset);
        const sRaw = s === null ? undefined : projection.normalizedBoundaryToRaw[s];
        const eRaw = e === null ? undefined : projection.normalizedBoundaryToRaw[e];
        if (sRaw !== undefined && eRaw !== undefined) target = [Math.min(sRaw, eRaw), Math.max(sRaw, eRaw)];
      }
      switch (type) {
        case 'insertText':
        case 'insertReplacementText':
        case 'insertFromPaste':
        case 'insertFromDrop':
          if (typeof data !== 'string') return false;
          insert = normalizeInsertedEols(data); break;
        case 'insertLineBreak':
        case 'insertParagraph':
          insert = dominantEol(raw); break;
        case 'deleteContentBackward':
          [start, end] = deletionSpan(raw, start, end, 'backward', target);
          break;
        case 'deleteContentForward':
          [start, end] = deletionSpan(raw, start, end, 'forward', target);
          break;
        case 'deleteByCut':
        case 'deleteContent':
          break;
        default:
          return false;
      }
      return apply(start, end, insert);
    };
    const apply = (start: number, end: number, insert: string) => {
      const raw = canonicalRef.current;
      const next = raw.slice(0, start) + insert + raw.slice(end);
      const caret = start + insert.length;
      // Render the new projection first. The raw value is not committed and no
      // save is issued if the caret has no unambiguous visible/source position.
      const ok = renderCanonical(next, caret);
      if (!ok) { renderCanonical(raw, start); root.dataset.j7Reconcile = 'edit-refused-projection-or-caret'; return false; }
      canonicalRef.current = next;
      onEdited(next);
      reportReadback(canonicalBody === next ? 'current' : 'refused', next);
      return true;
    };
    /**
     * R4: finish a composition. The browser's temporary drawing is discarded
     * by re-rendering canonical source, then the finished text is inserted at
     * the range recorded when the composition began: one edit, exact text
     * (no Unicode normalization). Empty text is a cancelled composition.
     */
    const finishComposition = (text: string) => {
      const composition = compositionRef.current;
      compositionRef.current = null;
      composingRef.current = false;
      if (!composition?.range) return false;
      const [start, end] = composition.range;
      if (!text) {
        renderCanonical(canonicalRef.current, start);
        root.dataset.j7Reconcile = 'composition-cancelled';
        return false;
      }
      return apply(start, end, normalizeInsertedEols(text));
    };
    const beginComposition = () => {
      if (compositionRef.current) return;
      const range = selected();
      compositionRef.current = { range, finalText: null };
      composingRef.current = true;
      if (!range) root.dataset.j7Reconcile = 'composition-unmapped';
      reportReadback('deferred', null);
    };
    const before = (event: InputEvent) => {
      const composing = Boolean(compositionRef.current) || event.isComposing
        || event.inputType.startsWith('insertComposition') || event.inputType === 'deleteCompositionText'
        || event.inputType === 'insertFromComposition';
      if (composing && !event.inputType.startsWith('history')) {
        beginComposition();
        if (compositionRef.current?.range) {
          // The in-progress characters are the browser's to draw; source is
          // untouched and nothing is saved until the word is finished.
          if (event.inputType === 'insertCompositionText' || event.inputType === 'deleteCompositionText') return;
          // A finished word delivered as text (Safari's insertFromComposition,
          // automation's insertText) ends the composition here, exactly once.
          if ((event.inputType === 'insertText' || event.inputType === 'insertFromComposition') && typeof event.data === 'string') {
            if (event.cancelable) {
              event.preventDefault();
              finishComposition(event.data);
            } else {
              compositionRef.current.finalText = event.data;
            }
            return;
          }
        }
      }
      if (event.isComposing || event.inputType.startsWith('insertComposition') || event.inputType.startsWith('history')) {
        root.dataset.j7Reconcile = 'unsupported:' + event.inputType;
        if (event.cancelable) event.preventDefault();
        else {
          const current = selected();
          pendingRef.current = { body: canonicalRef.current, caret: current?.[1] ?? canonicalRef.current.length, inputType: event.inputType };
          reportReadback('deferred', null);
        }
        return;
      }
      if (!event.cancelable) {
        const current = selected();
        pendingRef.current = { body: canonicalRef.current, caret: current?.[1] ?? canonicalRef.current.length, inputType: event.inputType };
        root.dataset.j7Reconcile = 'noncancelable:' + event.inputType;
        reportReadback('deferred', null);
        return;
      }
      if (event.inputType === 'insertFromPaste') return;
      const committed = commit(event.inputType, event.data,
        typeof event.getTargetRanges === 'function' ? event.getTargetRanges()[0] ?? null : null);
      // Unsupported operations are refused rather than allowed to mutate a
      // DOM model that cannot be reconciled to canonical source.
      event.preventDefault();
      if (!committed) root.dataset.j7Reconcile = 'unsupported-or-unmapped:' + event.inputType;
    };
    const onInput = () => {
      const finalText = compositionRef.current?.finalText;
      if (typeof finalText === 'string') {
        finishComposition(finalText);
        setReconciliationTick((value) => value + 1);
        return;
      }
      const pending = pendingRef.current;
      if (!pending) return;
      pendingRef.current = null;
      renderCanonical(pending.body, pending.caret);
      root.dataset.j7Reconcile = 'refused-and-restored:' + pending.inputType;
      setReconciliationTick((value) => value + 1);
    };
    const compositionStart = () => {
      beginComposition();
    };
    const compositionEnd = (event: CompositionEvent) => {
      if (compositionRef.current) finishComposition(typeof event.data === 'string' ? event.data : '');
      composingRef.current = false;
      setReconciliationTick((value) => value + 1);
    };
    const paste = (event: ClipboardEvent) => {
      const text = event.clipboardData?.getData('text/plain');
      if (typeof text !== 'string') return;
      event.preventDefault();
      commit('insertFromPaste', text);
    };
    root.addEventListener('beforeinput', before);
    root.addEventListener('input', onInput);
    root.addEventListener('paste', paste);
    root.addEventListener('compositionstart', compositionStart);
    root.addEventListener('compositionend', compositionEnd);
    return () => {
      root.removeEventListener('beforeinput', before);
      root.removeEventListener('input', onInput);
      root.removeEventListener('paste', paste);
      root.removeEventListener('compositionstart', compositionStart);
      root.removeEventListener('compositionend', compositionEnd);
    };
  }, [canonicalBody, editorRef, onEdited, renderCanonical, reportReadback]);

  return (
    <div
      ref={editorRef}
      className="fr-write-editor"
      data-write-editor=""
      data-section-id={sectionId}
      role="textbox"
      aria-multiline="true"
      aria-label={label}
      tabIndex={0}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      spellCheck
    />
  );
});

/* Founder walk 2026-12-15: "Preserve the writer's position when the Outline is closed and reopened." The rail unmounts
   when closed, so what was open and how far it was scrolled live here, per Work, for the page's lifetime. */
const outlineMemory = new Map<string, { open: string[]; scroll: number }>();

/** The manuscript context at rest: the whole Work, hierarchically navigable. */
export function WriteManuscriptRail({
  fixture,
  onAct,
  onOpenChapter,
}: {
  fixture: WriteRoomData;
  onAct?: (act: string) => void;
  onOpenChapter?: (chapterId: string) => void;
}) {
  const chapterOwnerOf = (sectionId: string): string | null => {
    let owner: string | null = null;
    for (const item of fixture.chapters) {
      if (item.role === 'part' || (item.depth === 1 && item.role === 'other')) owner = null;
      if (item.role === 'chapter') owner = item.id;
      if (item.id === sectionId) return owner;
    }
    return null;
  };
  const currentOwner = chapterOwnerOf(fixture.currentChapterId);
  const memoryKey = fixture.chapters[0]?.id ?? fixture.heading;
  const [openChapters, setOpenChapters] = useState<ReadonlySet<string>>(() => {
    const kept = outlineMemory.get(memoryKey)?.open ?? [];
    return new Set(currentOwner ? [...kept, currentOwner] : kept);
  });
  const railRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const kept = outlineMemory.get(memoryKey);
    outlineMemory.set(memoryKey, { open: [...openChapters], scroll: kept?.scroll ?? 0 });
  }, [memoryKey, openChapters]);
  /* On opening: return to where the writer left the Outline; if their current place is out of view, bring it in. */
  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    const kept = outlineMemory.get(memoryKey);
    if (kept && kept.scroll > 0) rail.scrollTop = kept.scroll;
    const here = rail.querySelector<HTMLElement>('[aria-current="true"]');
    if (here) {
      const r = here.getBoundingClientRect();
      const box = rail.getBoundingClientRect();
      const head = rail.querySelector<HTMLElement>('.fr-write-rail-head')?.offsetHeight ?? 0;
      if (r.top < box.top + head || r.bottom > box.bottom) here.scrollIntoView({ block: 'center' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memoryKey]);
  const keepScroll = () => {
    const rail = railRef.current;
    if (!rail) return;
    const kept = outlineMemory.get(memoryKey);
    outlineMemory.set(memoryKey, { open: kept?.open ?? [...openChapters], scroll: rail.scrollTop });
  };

  useEffect(() => {
    if (!currentOwner) return;
    setOpenChapters((previous) => {
      if (previous.has(currentOwner)) return previous;
      const next = new Set(previous);
      next.add(currentOwner);
      return next;
    });
  }, [currentOwner]);

  const navigate = (c: WriteChapterView) => {
    /* In live Studio the rail choice itself has relational meaning: selecting
       the place already open should still orient contextual support. Fixture
       mode keeps the old no-op behavior when there is no live navigation port. */
    if (onOpenChapter) {
      onOpenChapter(c.id);
      return;
    }
    if (c.id === fixture.currentChapterId) return;
    onAct?.(`Open ${c.label}${c.title ? ` — ${c.title}` : ''}`);
  };

  const navButton = (c: WriteChapterView, className?: string) => {
    const current = c.id === fixture.currentChapterId;
    return (
      <button
        type="button"
        className={className}
        data-chapter={c.id}
        data-outline-role={c.role}
        data-section-status={c.status}
        aria-current={current ? 'true' : undefined}
        aria-label={c.status === 'conflict' ? `${c.label} — Needs attention: changed elsewhere` : c.status === 'error' ? `${c.label} — Save unavailable` : undefined}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => navigate(c)}
      >
        <span className="fr-write-ch-no">{c.label}</span>
        {c.title ? <span className="fr-write-ch-title">{c.title}</span> : null}
        {c.status === 'conflict' ? <span className="fr-write-ch-title" data-conflict-marker>Needs attention</span> : null}
        {c.status === 'error' ? <span className="fr-write-ch-title" data-error-marker>Save unavailable</span> : null}
      </button>
    );
  };

  const structured = fixture.chapters.some((c) => c.role === 'part' || c.role === 'chapter');
  if (!structured) {
    return (
      <div className="fr-write-rail" ref={railRef} onScroll={keepScroll}>
        <p className="fr-write-rail-head">{fixture.heading}</p>
        <ol className="fr-write-chapters">
          {fixture.chapters.map((c) => <li key={c.id}>{navButton(c)}</li>)}
        </ol>
      </div>
    );
  }

  const rows: JSX.Element[] = [];
  for (let i = 0; i < fixture.chapters.length;) {
    const item = fixture.chapters[i]!;
    if (item.role === 'part') {
      rows.push(<li key={item.id} className="fr-write-part-row">{navButton(item, 'fr-write-part-nav')}</li>);
      i += 1;
      continue;
    }
    if (item.role === 'chapter') {
      let end = i + 1;
      while (end < fixture.chapters.length) {
        const next = fixture.chapters[end]!;
        if (next.role === 'part' || next.role === 'chapter' || next.depth === 1) break;
        end += 1;
      }
      const children = fixture.chapters.slice(i + 1, end);
      const open = openChapters.has(item.id) && children.length > 0;
      /* The writer's place inside a folded chapter still shows, on the chapter itself. */
      const holdsCurrent = !open && children.some((child) => child.id === fixture.currentChapterId);
      rows.push(
        <li key={item.id} className="fr-write-chapter-group" data-open={open ? 'true' : 'false'}
          data-holds-current={holdsCurrent ? 'true' : undefined}>
          <div className="fr-write-chapter-row">
            {/* An arrow only where there is something to open (founder walk 2026-12-15). */}
            {children.length === 0 ? <span className="fr-write-chapter-toggle" data-no-children aria-hidden="true" /> : <button
              type="button"
              className="fr-write-chapter-toggle"
              aria-label={`${open ? 'Collapse' : 'Expand'} ${item.label}${item.title ? ` — ${item.title}` : ''}`}
              aria-expanded={open}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setOpenChapters((previous) => {
                const next = new Set(previous);
                if (next.has(item.id)) next.delete(item.id);
                else next.add(item.id);
                return next;
              })}
            >
              <span aria-hidden="true">{open ? '⌄' : '›'}</span>
            </button>}
            {navButton(item, 'fr-write-chapter-nav')}
          </div>
          {open && children.length > 0 ? (
            <ol className="fr-write-section-children">
              {children.map((child) => <li key={child.id}>{navButton(child, 'fr-write-section-nav')}</li>)}
            </ol>
          ) : null}
        </li>,
      );
      i = end;
      continue;
    }
    rows.push(<li key={item.id} className={item.depth === 1 ? 'fr-write-region-row' : undefined}>{navButton(item)}</li>);
    i += 1;
  }

  return (
    <div className="fr-write-rail" data-manuscript-hierarchy="parts-chapters-sections" ref={railRef} onScroll={keepScroll}>
      <p className="fr-write-rail-head">{fixture.heading}</p>
      <ol className="fr-write-chapters">{rows}</ol>
    </div>
  );
}

// ── icons ───────────────────────────────────────────────────────────────────
function Arrow({ dir }: { dir: 'left' | 'right' }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
      {dir === 'left' ? <path d="M13 8H3M7 4L3 8l4 4" /> : <path d="M3 8h10M9 4l4 4-4 4" />}
    </svg>
  );
}

function Chevron() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <path d="M4.5 3l3 3-3 3" />
    </svg>
  );
}

function ExpandIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 17 17" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true">
      <path d="M2.5 6.5v-4h4M14.5 6.5v-4h-4M2.5 10.5v4h4M14.5 10.5v4h-4M2.5 2.5l4 4M14.5 2.5l-4 4M2.5 14.5l4-4M14.5 14.5l-4-4" />
    </svg>
  );
}
