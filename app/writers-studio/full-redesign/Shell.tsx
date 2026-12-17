'use client';

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { isCabinOrigin, cabinReturnPath } from '@/lib/cabin/doorway';
import { readStudioPageWidth, subscribeStudioPageWidth, type StudioPageWidth } from '@/lib/writersStudio/pageWidthPreference';
import PageComfort from './PageComfort';
import { isStudioReadingSize, readStudioReadingSize, setStudioReadingSize, subscribeStudioReadingSize, type StudioReadingSize } from '@/lib/writersStudio/readingSizePreference';
import { appearanceVars, geometryVars } from './tokens';
import { PRIMARY_MODES, type Appearance, type ShellGeometry, type StudioMode } from './types';
import WriterPreferencesMenu from './WriterPreferencesMenu';
import { designForWriterActivity } from '@/lib/design/livingWorldLanguage';
import { requestConversationDeparture } from '@/lib/writersStudio/conversationDeparture';

/**
 * PC3-S1 — the canonical Light Shell.
 *
 * Four regions in a fixed order: product bar · manuscript context · the Work ·
 * MAIA in relation. Appearance swaps colour roles only; geometry, region order,
 * navigation and capability are identical in every appearance (PC1 VS-06).
 *
 * The shell holds no authority. It renders what it is handed and reports a
 * mode choice upward; it never fetches, saves, commissions or navigates.
 */
export type ShellProps = {
  mode: StudioMode;
  appearance: Appearance;
  geometry: ShellGeometry;
  /** The current Work, when there is one. Home-at-begin has none, and no picker pretends otherwise. */
  workTitle?: string;
  memberInitial: string;
  onSelectMode?: (mode: StudioMode) => void;
  /**
   * The manuscript context and MAIA regions. Develop and Review pass both.
   * Home passes neither: it is one room, with no manuscript rail and no resident
   * MAIA (PC3-S2 §6) — the accepted bar and family, not the Develop geometry.
   */
  manuscript?: ReactNode;
  work: ReactNode;
  maia?: ReactNode;
  /** In Write, MAIA can be summoned before a passage has been selected. */
  onOpenMaia?: () => void;
  /** Presentation default only; a saved layout takes precedence. */
  maiaInitiallyExpanded?: boolean;
  /** A newly addressed editing workspace asks to reveal its existing rail once. */
  maiaRevealRequest?: string | null;
  /** Initial URL address is a display hint only; the server still resolves content. */
  maiaInitialRevealRequest?: string | null;
  /** Optional line beneath the regions (#23 carries one). */
  footer?: ReactNode;
  /** Optional words set above the MAIA region (#23). */
  maiaAbove?: ReactNode;
  /**
   * PC3-S3 Full Canvas. A presentation state of the SAME room: the product bar
   * and the manuscript context recede; the Work region — and whatever editor it
   * holds — stays exactly where it is in the tree, so nothing inside it remounts.
   * Omitted by every S1/S2 state, whose output is unchanged.
   */
  canvas?: boolean;
  /**
   * The Spark door (JARVIS-WRITERS-STUDIO-INSPIRATION-OPENING-01). On a writer's first visit the rooms stay out of
   * sight until the writer's first act: only the Soullab mark remains. Omitted everywhere else, so nothing else changes.
   */
  threshold?: boolean;
  /**
   * Founder 2026-12-14: the writing page opens as a notebook. Work name, chapter, words. Nothing beside the page until the
   * writer asks: the outline, the conversation and every other room stay one quiet menu away. Omitted everywhere else.
   */
  notebook?: {
    outlineOpen: boolean;
    onOutline: (open: boolean) => void;
    companionOpen: boolean;
    /** Work-level choices the room itself owns, shown at the top of the quiet menu. */
    menu?: ReactNode;
    /** Less often needed choices, behind "More". */
    more?: ReactNode;
    /** The page already carries the Work's name as its heading, so the bar does not say it again. */
    workNameOnPage?: boolean;
  };
};

type Side = 'left' | 'right';
type DragState = { side: Side; startX: number; startWidth: number };

const PANEL_MIN = { left: 176, right: 250 } as const;
const PANEL_MAX = { left: 560, right: 590 } as const;
const CENTRE_MIN = 340;
/* Laptop widths (721–1023px): the chapter list is a band above the page and MAIA keeps a column of her own beside it
   (full-redesign-review.css). Founder 2026-11-24: "the column needs to be movable! Too tight on right side" — so MAIA's
   divider shows in this band too, and once the writer has set a width it is kept instead of the 340px default cap. */
const BESIDE_BAND = '(min-width: 721px) and (max-width: 1023px)';
const PHONE = '(max-width: 720px)';
const PANEL_STORAGE_KEY = (mode: StudioMode) => 'soullab.studio.panel-layout.v2.' + mode;
/** v1 was saved by simply opening a room, so an open or closed panel there is nobody's choice and is not read. A width that is
 *  not the factory one can only have been dragged, so it is kept. */
const LEGACY_PANEL_STORAGE_KEY = (mode: StudioMode) => 'soullab.studio.panel-layout.v1.' + mode;

/**
 * Presentation-only layout state. Regions never get unmounted by these controls:
 * active editorial conversations, selection, drafts and scroll remain in place.
 */
export function Shell(props: ShellProps) {
  const { mode, appearance, geometry } = props;
  // A room is a different activity within one Soullab world. Presentation
  // responds only to the member's explicit navigation, never a guess about
  // emotion, tier, ability or what their manuscript supposedly means.
  const scene = designForWriterActivity(mode);
  const selectMode = (next: StudioMode) => {
    if (next === mode || !props.onSelectMode) return;
    if (requestConversationDeparture()) props.onSelectMode(next);
  };
  const searchParams = useSearchParams();
  const currentPathname = usePathname();
  const fromCabin = isCabinOrigin(searchParams);
  const oneRoom = props.manuscript === undefined && props.maia === undefined;
  const canvas = props.canvas === true;
  const shellRef = useRef<HTMLDivElement>(null);
  const drag = useRef<DragState | null>(null);
  // Initial address supplies a default only; an explicitly saved collapse wins.
  const revealedRequest = useRef<string | null>(props.maiaInitialRevealRequest ?? props.maiaRevealRequest ?? null);
  const observedEditorialRequest = useRef(false);
  /* Quiet by default (founder 2026-12-14): the outline waits until it is asked for, in every room. */
  const [leftExpanded, setLeftExpanded] = useState(false);
  /* Panel choices are saved only once the writer has moved something themselves. */
  const chosen = useRef(false);
  const chooseLeft = (open: boolean) => { chosen.current = true; setLeftExpanded(open); };
  const chooseRight = (open: boolean) => { chosen.current = true; setRightExpanded(open); };
  const rightInitiallyExpanded = props.maiaInitialRevealRequest || props.maiaRevealRequest
    ? true : props.maiaInitiallyExpanded ?? true;
  const [rightExpanded, setRightExpanded] = useState(rightInitiallyExpanded);
  const [leftWidth, setLeftWidth] = useState(geometry.manuscriptWidth);
  const [rightWidth, setRightWidth] = useState(geometry.maiaWidth);
  // True once the writer has set MAIA's width (drag, arrow keys, or a saved width that is not the default).
  const [rightChosen, setRightChosen] = useState(false);
  const [besideBand, setBesideBand] = useState(false);
  /* Founder 2026-12-14: on a phone MAIA is one tap away without scrolling and without covering the page. Outside Write her
     column becomes a sheet that rises from the foot of the screen when asked for, and goes when it is closed. */
  const [phone, setPhone] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [readingSize, setReadingSize] = useState<StudioReadingSize>('large');
  const [pageWidth, setPageWidth] = useState<StudioPageWidth>('standard');
  // Do not let a render with the old mode/defaults overwrite the new mode's
  // saved widths before its hydration effect has completed.
  const hydrationKey = `${mode}:${geometry.manuscriptWidth}:${geometry.maiaWidth}:${rightInitiallyExpanded}`;
  const [restoredKey, setRestoredKey] = useState<string | null>(null);
  const hasLeft = !oneRoom && !canvas && props.manuscript !== undefined;
  const hasRight = !oneRoom && !canvas && props.maia !== undefined;
  const notebook = props.notebook;
  const maiaSheet = phone && hasRight && !notebook;
  const leftVisible = hasLeft && (notebook ? notebook.outlineOpen : leftExpanded);
  const rightVisible = hasRight && (notebook ? notebook.companionOpen : rightExpanded);

  useEffect(() => {
    setReadingSize(readStudioReadingSize());
    return subscribeStudioReadingSize(setReadingSize);
  }, []);
  useEffect(() => {
    setPageWidth(readStudioPageWidth());
    return subscribeStudioPageWidth(setPageWidth);
  }, []);

  useEffect(() => {
    let parsed: Record<string, unknown> | null = null;
    try {
      const raw = window.localStorage.getItem(PANEL_STORAGE_KEY(mode));
      if (raw) parsed = JSON.parse(raw) as Record<string, unknown>;
      else {
        const old = JSON.parse(window.localStorage.getItem(LEGACY_PANEL_STORAGE_KEY(mode)) ?? 'null') as Record<string, unknown> | null;
        if (old) parsed = { leftWidth: old.leftWidth, rightWidth: old.rightWidth };
      }
    } catch { /* Private browsing may disable storage; controls still function. */ }
    setLeftExpanded(typeof parsed?.leftExpanded === 'boolean' ? parsed.leftExpanded : false);
    chosen.current = false;
    setRightExpanded(typeof parsed?.rightExpanded === 'boolean' ? parsed.rightExpanded : rightInitiallyExpanded);
    const valid = (v: unknown, side: Side): v is number =>
      typeof v === 'number' && Number.isFinite(v) && v >= PANEL_MIN[side] && v <= PANEL_MAX[side];
    setLeftWidth(valid(parsed?.leftWidth, 'left') ? parsed.leftWidth : geometry.manuscriptWidth);
    setRightWidth(valid(parsed?.rightWidth, 'right') ? parsed.rightWidth : geometry.maiaWidth);
    setRightChosen(valid(parsed?.rightWidth, 'right') && parsed.rightWidth !== geometry.maiaWidth);
    setRestoredKey(hydrationKey);
  }, [mode, geometry.manuscriptWidth, geometry.maiaWidth, rightInitiallyExpanded, hydrationKey]);

  useEffect(() => {
    if (restoredKey !== hydrationKey || oneRoom || !chosen.current) return;
    try {
      window.localStorage.setItem(PANEL_STORAGE_KEY(mode), JSON.stringify({
        leftExpanded, rightExpanded, leftWidth, rightWidth,
      }));
    } catch { /* State remains fully usable without persistence. */ }
  }, [mode, leftExpanded, rightExpanded, leftWidth, rightWidth, restoredKey, hydrationKey, oneRoom]);

  useEffect(() => {
    if (!props.maiaRevealRequest) {
      // A server-owned thread may still be loading. Initial URL presentation
      // must not be mistaken for a second user gesture when that read finishes.
      if (observedEditorialRequest.current) revealedRequest.current = null;
      return;
    }
    observedEditorialRequest.current = true;
    if (restoredKey !== hydrationKey || !hasRight) return;
    if (revealedRequest.current === props.maiaRevealRequest) return;
    revealedRequest.current = props.maiaRevealRequest;
    setRightExpanded(true);
    setSheetOpen(true);
  }, [props.maiaRevealRequest, restoredKey, hydrationKey, hasRight]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const small = window.matchMedia(PHONE);
    const onSmall = () => setPhone(small.matches);
    onSmall();
    small.addEventListener?.('change', onSmall);
    const query = window.matchMedia(BESIDE_BAND);
    const update = () => setBesideBand(query.matches);
    update();
    query.addEventListener?.('change', update);
    return () => { query.removeEventListener?.('change', update); small.removeEventListener?.('change', onSmall); };
  }, []);

  /* A reply must never land in a closed sheet: when a new turn appears in MAIA's column (an act in the room sent something to
     her), the sheet rises so the writer sees it. Turns already there when the room opens do not count. */
  useEffect(() => {
    if (!maiaSheet || typeof MutationObserver === 'undefined') return;
    const column = shellRef.current?.querySelector<HTMLElement>('.fr-maia');
    if (!column) return;
    const TURNS = '.ws-stage-turn, .fr-say';
    let seen = column.querySelectorAll(TURNS).length;
    const watch = new MutationObserver(() => {
      const now = column.querySelectorAll(TURNS).length;
      if (now > seen) setSheetOpen(true);
      seen = now;
    });
    watch.observe(column, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, [maiaSheet]);

  const constrain = (side: Side, requested: number): number => {
    const bounds = shellRef.current?.getBoundingClientRect().width
      ?? (typeof window === 'undefined' ? 1536 : window.innerWidth);
    // In the laptop band the chapter list sits above the page, so it takes no width from MAIA's column.
    const leftBeside = leftVisible && !besideBand;
    const other = side === 'left'
      ? (rightVisible ? rightWidth : 0)
      : (leftBeside ? leftWidth : 0);
    const space = geometry.padLeft + geometry.padRight
      + (leftBeside ? geometry.gapLeft : 0) + (rightVisible ? geometry.gapRight : 0);
    const maximum = Math.max(PANEL_MIN[side], Math.min(PANEL_MAX[side], bounds - space - other - CENTRE_MIN));
    return Math.round(Math.min(maximum, Math.max(PANEL_MIN[side], requested)));
  };

  const movePanel = (side: Side, next: number) => {
    const width = constrain(side, next);
    chosen.current = true;
    if (side === 'left') setLeftWidth(width);
    else { setRightWidth(width); setRightChosen(true); }
  };
  /* What the writer sees, not what is stored: in the laptop band MAIA's column may be showing the 340px default cap,
     and a drag must start from the edge under the pointer rather than jump to the stored width. */
  const shownRightWidth = (): number => {
    if (!besideBand) return rightWidth;
    const shown = shellRef.current?.querySelector<HTMLElement>('.fr-maia')?.getBoundingClientRect().width;
    return shown && Number.isFinite(shown) && shown > 0 ? shown : rightWidth;
  };

  const pointerDown = (side: Side, event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    drag.current = { side, startX: event.clientX, startWidth: side === 'left' ? leftWidth : shownRightWidth() };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  };
  const pointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const { side, startX, startWidth } = drag.current;
    movePanel(side, startWidth + (event.clientX - startX) * (side === 'left' ? 1 : -1));
  };
  const pointerStop = (event: ReactPointerEvent<HTMLDivElement>) => {
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const keyboardResize = (side: Side, event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home') return;
    event.preventDefault();
    const direction = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    const current = side === 'left' ? leftWidth : shownRightWidth();
    movePanel(side, direction === 0 ? PANEL_MIN[side] : current + direction * (side === 'left' ? 24 : -24));
  };

  const style = {
    ...appearanceVars(appearance), ...geometryVars(geometry),
    '--fr-ms-w': leftVisible ? `${constrain('left', leftWidth)}px` : '0px',
    '--fr-maia-w': rightVisible ? `${constrain('right', rightWidth)}px` : '0px',
  } as React.CSSProperties;

  const [betaDoors, setBetaDoors] = useState<{ journey: boolean; feedback: boolean }>({ journey: false, feedback: false });
  useEffect(() => {
    const look = () => setBetaDoors((was) => {
      const now = {
        journey: Boolean(document.querySelector('[data-p4r1-beta-journey]')),
        feedback: Boolean(document.querySelector('[data-p4r1-beta-feedback]')),
      };
      return was.journey === now.journey && was.feedback === now.feedback ? was : now;
    });
    const timer = window.setInterval(look, 2000);
    look();
    return () => window.clearInterval(timer);
  }, []);
  const tellUs = (
    <div className="nb-group" role="group" aria-label="Tell us">
      {betaDoors.journey ? <button type="button" className="nb-item" data-menu-closes onClick={() => document.querySelector<HTMLButtonElement>('[data-p4r1-beta-journey] .p4r1-beta-trigger')?.click()}>Beta journey</button> : null}
      {betaDoors.feedback ? <button type="button" className="nb-item" data-menu-closes onClick={() => document.querySelector<HTMLButtonElement>('[data-p4r1-beta-feedback] .p4r1-beta-trigger')?.click()}>Share feedback</button> : null}
      <button type="button" className="nb-item" data-menu-closes onClick={() => window.dispatchEvent(new Event('soullab:open-bug-report'))}>Report a bug</button>
    </div>
  );

  // The "View" menu keeps the top bar calm: appearance, text size, panel
  // toggles and Reset widths live behind one button. Presentation only.
  const viewMenuRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: Event) => {
      const menu = viewMenuRef.current;
      if (!menu?.open) return;
      if (event.type === 'keydown' && (event as globalThis.KeyboardEvent).key !== 'Escape') return;
      if (event.type === 'pointerdown' && menu.contains(event.target as Node)) return;
      menu.open = false;
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, []);

  return (
    <div
      ref={shellRef}
      className="fr-shell"
      data-left-open={leftVisible ? 'true' : 'false'}
      data-right-open={rightVisible ? 'true' : 'false'}
      data-maia-sheet={maiaSheet ? (sheetOpen ? 'open' : 'closed') : undefined}
      data-maia-width-chosen={rightChosen ? 'true' : 'false'}
      data-appearance={appearance}
      data-mode={mode}
      data-world="soullab"
      data-world-intent={scene.intent}
      data-world-rhythm={scene.rhythm}
      data-world-priority={scene.priority}
      data-maia-presence={scene.maia}
      data-studio-reading-size={readingSize}
      data-studio-page-width={pageWidth}
      data-work-panel={geometry.workPanel ? 'framed' : 'ground'}
      data-notebook={notebook ? 'true' : undefined}
      data-canvas={props.canvas === undefined ? undefined : canvas ? 'full' : 'resting'}
      style={style}
    >
      {canvas ? null : props.threshold ? (
        <header className="fr-bar" data-region="topbar" data-threshold="">
          <a className="fr-brand" href="/home" aria-label="Return to Soullab Home" title="Soullab Home">
            <SoullabMark />
            <span>Soullab</span>
          </a>
        </header>
      ) : notebook ? (
        <header className="fr-bar nb-bar" data-region="topbar" data-notebook-bar="">
          <span className="nb-work">{notebook.workNameOnPage ? '' : props.workTitle ?? ''}</span>
          {mode === 'write' && props.onSelectMode ? (
            /* Founder 2026-12-15 (walk: "I can't get back to home"): the way out of Write, visible, as Develop's "Back to Write". */
            <button type="button" className="nb-back-to-write" data-back-to-works onClick={() => selectMode('home')}>
              <span aria-hidden="true">&larr;</span> All my Works
            </button>
          ) : null}
          {mode === 'write' ? <PageComfort size={readingSize} width={pageWidth} /> : null}
          {/* Founder 2026-12-17: Preferences at the top of the Studio, one click, beside •••. */}
          <WriterPreferencesMenu />
          <details className="fr-view-menu nb-menu" ref={viewMenuRef} data-studio-view-menu>
            <summary aria-label="Outline, tools and settings"><span aria-hidden="true">•••</span></summary>
            <div className="fr-view-menu-body nb-menu-body" onClick={(event) => {
              if ((event.target as HTMLElement).closest('[data-menu-closes]') && viewMenuRef.current) viewMenuRef.current.open = false;
            }}>
              {props.manuscript !== undefined ? (
                <button type="button" className="nb-item" data-menu-closes data-notebook-outline
                  onClick={() => notebook.onOutline(!notebook.outlineOpen)}>
                  {notebook.outlineOpen ? 'Close the outline' : 'Outline'}
                </button>
              ) : null}
              {notebook.menu}
              <button type="button" className="nb-item" data-mode="home" data-menu-closes
                disabled={!props.onSelectMode} onClick={() => selectMode('home')}>All my Works</button>
              <details className="nb-more">
              <summary className="nb-item">More</summary>
              {notebook.more}
              {tellUs}
              <div className="nb-group" role="group" aria-label="Rooms">
                {PRIMARY_MODES.filter((m) => m.id !== mode && m.id !== 'home').map((m) => (
                  <button key={m.id} type="button" className="nb-item" data-mode={m.id} data-menu-closes
                    disabled={!props.onSelectMode} onClick={() => selectMode(m.id)}>
                    {m.label}
                  </button>
                ))}
              </div>
              <div className="nb-group nb-settings" role="group" aria-label="Settings">
                <label className="fr-reading-choice" data-studio-reading-control>
                  <span>Text size</span>
                  <select aria-label="Studio reading size" value={readingSize}
                    onChange={(event) => {
                      const next = event.currentTarget.value;
                      if (!isStudioReadingSize(next)) return;
                      setReadingSize(next);
                      setStudioReadingSize(next);
                    }}>
                    <option value="large">Large</option>
                    <option value="larger">Larger</option>
                    <option value="largest">Largest</option>
                  </select>
                </label>
                <div className="fr-bar-accessories" data-studio-topbar-accessories />
                <a className="nb-item" href={fromCabin ? cabinReturnPath() : '/home'}>{fromCabin ? 'Return to Cabin' : 'Soullab Home'}</a>
              </div>
              </details>
            </div>
          </details>
        </header>
      ) : (
        /* Founder 2026-12-14: the quiet, intimate room is the default everywhere, not only in Write. The same bar in every room: the
           Work's name and one ••• with the rooms, the panels and the settings. Home keeps the mark, its door back to Soullab. */
        <header className="fr-bar nb-bar" data-region="topbar" data-quiet-bar="">
          {mode === 'home' ? (
            /* Founder 2026-12-15 (the dawn opening): ONE header. The mark, the room's name at the centre, and the way home at the right,
               so the House threshold band is not repeated above it (StudioHouseReturn steps aside on Home). */
            <>
              <a className="fr-brand" href="/home" aria-label="Return to Soullab Home" title="Soullab Home">
                <SoullabMark />
                <span>Soullab</span>
              </a>
              <span className="p4r1-bar-room" data-home-room-name>Writer&rsquo;s Studio</span>
              <a className="p4r1-bar-return" data-home-return
                href={fromCabin ? cabinReturnPath() : searchParams?.get('from') === 'house' ? '/house' : '/home'}>
                {fromCabin ? 'Return to Cabin' : 'Return Home'} <span aria-hidden="true">&rarr;</span>
              </a>
            </>
          ) : <span className="nb-work">{props.workTitle ?? ''}</span>}
          {mode === 'develop' ? (
            /* Founder 2026-12-15 (Develop mock-up): the way back to immersion, always in the same place. */
            <button type="button" className="nb-back-to-write" data-back-to-write onClick={() => selectMode('write')}>
              <span aria-hidden="true">&larr;</span> Back to Write
            </button>
          ) : null}
          {/* Founder 2026-12-15: the same view preferences carry across Write, Develop and Review. */}
          {mode === 'write' || mode === 'develop' || mode === 'review' ? <PageComfort size={readingSize} width={pageWidth} /> : null}
          {/* Founder 2026-12-17: Preferences at the top of the Studio, one click, beside •••. */}
          <WriterPreferencesMenu />
          <details className="fr-view-menu nb-menu" ref={viewMenuRef} data-studio-view-menu>
            <summary aria-label="Rooms, tools and settings"><span aria-hidden="true">•••</span></summary>
            <div className="fr-view-menu-body nb-menu-body" onClick={(event) => {
              if ((event.target as HTMLElement).closest('[data-menu-closes]') && viewMenuRef.current) viewMenuRef.current.open = false;
            }}>
              <nav className="nb-group nb-rooms" aria-label="Studio">
                {PRIMARY_MODES.map((m) => (
                  <button key={m.id} type="button" className="nb-item" data-mode={m.id} data-menu-closes
                    aria-current={m.id === mode ? 'page' : undefined} onClick={() => selectMode(m.id)}>
                    {m.id === 'home' ? 'All my Works' : m.label}
                  </button>
                ))}
              </nav>
          {!oneRoom && !canvas ? (
            <div className="fr-panel-controls nb-group" aria-label="Studio panels">
              {props.manuscript !== undefined ? (
                <button type="button" className="nb-item" data-menu-closes aria-label={leftExpanded ? 'Hide manuscript panel' : 'Show manuscript panel'}
                  aria-pressed={leftExpanded} onClick={() => chooseLeft(!leftExpanded)}>
                  {leftExpanded ? 'Close the outline' : 'Outline'}
                </button>
              ) : null}
              {props.maia !== undefined ? (
                <button type="button" className="nb-item" data-menu-closes aria-label={rightExpanded ? 'Hide MAIA panel' : 'Show MAIA panel'}
                  aria-pressed={rightExpanded} onClick={() => chooseRight(!rightExpanded)}>
                  {rightExpanded ? 'Close MAIA' : 'Open MAIA'}
                </button>
              ) : props.onOpenMaia ? (
                <button type="button" className="nb-item" data-menu-closes aria-label="Open MAIA panel" onClick={props.onOpenMaia}>
                  Open MAIA
                </button>
              ) : null}
              {props.manuscript !== undefined && props.maia !== undefined ? (
                <button
                  type="button"
                  className="nb-item fr-panel-reset"
                  data-r41-reset-column-widths
                  aria-label="Reset manuscript and MAIA column widths"
                  title="Return both panels to their original widths"
                  onClick={() => {
                    // Restore geometry only. The manuscript and MAIA remain
                    // mounted; the existing persistence effect stores widths.
                    drag.current = null;
                    chosen.current = true;
                    setLeftWidth(geometry.manuscriptWidth);
                    setRightWidth(geometry.maiaWidth);
                    setRightChosen(false);
                  }}
                >
                  Reset widths
                </button>
              ) : null}
            </div>
          ) : null}
              <details className="nb-more">
                <summary className="nb-item">More</summary>
                {tellUs}
                <div className="nb-group nb-settings" role="group" aria-label="Settings">
                  <label className="fr-reading-choice" data-studio-reading-control>
                    <span>Text size</span>
                    <select aria-label="Studio reading size" value={readingSize}
                      onChange={(event) => {
                        const next = event.currentTarget.value;
                        if (!isStudioReadingSize(next)) return;
                        setReadingSize(next);
                        setStudioReadingSize(next);
                      }}>
                      <option value="large">Large</option>
                      <option value="larger">Larger</option>
                      <option value="largest">Largest</option>
                    </select>
                  </label>
                  <div className="fr-bar-accessories" data-studio-topbar-accessories />
                  <a className="nb-item" href={fromCabin ? cabinReturnPath() : '/home'}>{fromCabin ? 'Return to Cabin' : 'Soullab Home'}</a>
                </div>
              </details>
            </div>
          </details>
        </header>
      )}

      <div className={oneRoom ? 'fr-room fr-room-single' : 'fr-room'}>
        {oneRoom || canvas ? null : (
          <aside className="fr-region fr-panel fr-manuscript" data-region="manuscript" aria-label="Manuscript" aria-hidden={!leftVisible}>
            {/* WS-COLUMNS (founder, 2026-11-21: "They should be expandable/collapsible!"): the column itself carries its control.
                Same state as Layout's "‹ Manuscript"; nothing new is stored. */}
            {notebook && leftVisible ? (
              <button type="button" className="nb-close" aria-label="Close the outline" onClick={() => notebook.onOutline(false)}>
                <span aria-hidden="true">×</span>
              </button>
            ) : null}
            {!notebook && hasLeft && leftVisible ? (
              <button type="button" className="fr-collapse fr-collapse-left" data-column-collapse="manuscript"
                aria-label="Hide manuscript panel" title="Hide the manuscript list" onClick={() => chooseLeft(false)}>
                <span aria-hidden="true">‹</span>
              </button>
            ) : null}
            {props.manuscript}
          </aside>
        )}
        <main className="fr-region fr-work" data-region="work" aria-label="The Work">
          {props.work}
        </main>
        {oneRoom || props.maia === undefined ? null : (
          <aside className="fr-region fr-panel fr-maia" data-region="maia" aria-label="MAIA" aria-hidden={!rightVisible}>
            {!notebook && hasRight && rightVisible ? (
              <button type="button" className="fr-collapse fr-collapse-right" data-column-collapse="maia"
                aria-label="Hide MAIA panel" title="Hide MAIA's column" onClick={() => chooseRight(false)}>
                <span aria-hidden="true">›</span>
              </button>
            ) : null}
            {maiaSheet && sheetOpen ? (
              <button type="button" className="nb-close nb-sheet-close" aria-label="Close MAIA" onClick={() => setSheetOpen(false)}>
                <span aria-hidden="true">×</span>
              </button>
            ) : null}
            {props.maiaAbove ? <div className="fr-maia-above">{props.maiaAbove}</div> : null}
            {props.maia}
          </aside>
        )}
        {maiaSheet && !sheetOpen ? (
          <button type="button" className="nb-sheet-open" data-maia-sheet-open onClick={() => {
            setSheetOpen(true);
            /* Arrive at the newest turn and the place to write, not the top of a long conversation. */
            window.requestAnimationFrame(() => {
              const column = shellRef.current?.querySelector<HTMLElement>('.fr-maia');
              if (column) column.scrollTop = column.scrollHeight;
            });
          }}>Talk with MAIA</button>
        ) : null}
        {/* WS-COLUMNS: a hidden column leaves a visible way back at its edge. */}
        {!notebook && !oneRoom && !canvas && hasLeft && !leftVisible ? (
          <button type="button" className="fr-reopen fr-reopen-left" data-column-reopen="manuscript"
            aria-label="Show manuscript panel" onClick={() => chooseLeft(true)}>
            <span aria-hidden="true">›</span> Manuscript
          </button>
        ) : null}
        {!notebook && !oneRoom && hasRight && !rightVisible ? (
          <button type="button" className="fr-reopen fr-reopen-right" data-column-reopen="maia"
            aria-label="Show MAIA panel" onClick={() => chooseRight(true)}>
            MAIA <span aria-hidden="true">‹</span>
          </button>
        ) : null}
        {!notebook && hasLeft && leftVisible ? (
          <div className="fr-panel-splitter fr-panel-splitter-left" role="separator" tabIndex={0}
            aria-orientation="vertical" aria-label="Resize manuscript panel" aria-valuemin={PANEL_MIN.left}
            aria-valuemax={PANEL_MAX.left} aria-valuenow={Math.round(leftWidth)}
            title="Drag to resize the manuscript panel · double-click to reset"
            onPointerDown={(e) => pointerDown('left', e)} onPointerMove={pointerMove}
            onPointerUp={pointerStop} onPointerCancel={pointerStop}
            onKeyDown={(e) => keyboardResize('left', e)}
            onDoubleClick={() => { chosen.current = true; setLeftWidth(geometry.manuscriptWidth); }}
          />
        ) : null}
        {!notebook && hasRight && rightVisible ? (
          <div className="fr-panel-splitter fr-panel-splitter-right" role="separator" tabIndex={0}
            aria-orientation="vertical" aria-label="Resize MAIA panel" aria-valuemin={PANEL_MIN.right}
            aria-valuemax={PANEL_MAX.right} aria-valuenow={Math.round(rightWidth)}
            title="Drag to resize MAIA · double-click to reset"
            onPointerDown={(e) => pointerDown('right', e)} onPointerMove={pointerMove}
            onPointerUp={pointerStop} onPointerCancel={pointerStop}
            onKeyDown={(e) => keyboardResize('right', e)}
            onDoubleClick={() => { chosen.current = true; setRightWidth(geometry.maiaWidth); setRightChosen(false); }}
          />
        ) : null}
      </div>
      {props.footer ? <div className="fr-footline">{props.footer}</div> : null}
    </div>
  );
}

export function SoullabMark() {
  return (
    <svg className="fr-mark" viewBox="0 0 26 26" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" aria-hidden="true">
      <circle cx="13" cy="13" r="2.6" />
      <path d="M13 3.2c1.6 2 1.6 4.2 0 6.2-1.6-2-1.6-4.2 0-6.2zM13 16.6c1.6 2 1.6 4.2 0 6.2-1.6-2-1.6-4.2 0-6.2zM3.2 13c2-1.6 4.2-1.6 6.2 0-2 1.6-4.2 1.6-6.2 0zM16.6 13c2-1.6 4.2-1.6 6.2 0-2 1.6-4.2 1.6-6.2 0zM6.1 6.1c2.5.3 4 1.8 4.3 4.3-2.5-.3-4-1.8-4.3-4.3zM15.6 15.6c2.5.3 4 1.8 4.3 4.3-2.5-.3-4-1.8-4.3-4.3zM19.9 6.1c-.3 2.5-1.8 4-4.3 4.3.3-2.5 1.8-4 4.3-4.3zM10.4 15.6c-.3 2.5-1.8 4-4.3 4.3.3-2.5 1.8-4 4.3-4.3z" />
    </svg>
  );
}

function DocIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
      <path d="M3.5 1.5h6l3 3v10h-9z" />
      <path d="M5.5 7h5M5.5 9.5h5M5.5 12h3" />
    </svg>
  );
}

export function ChevronDown() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <path d="M3 4.5l3 3 3-3" />
    </svg>
  );
}
