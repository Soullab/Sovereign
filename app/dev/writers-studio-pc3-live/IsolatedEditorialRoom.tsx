'use client';

import {
  useCallback,
  useMemo,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type CSSProperties,
} from 'react';
import { passageContext } from '@/lib/writersStudio/editorialApproaches';
import { readSavedStudioReadingSize, setStudioReadingSize, subscribeStudioReadingSize, type StudioReadingSize } from '@/lib/writersStudio/readingSizePreference';
import { appearanceVars } from '@/app/writers-studio/full-redesign/tokens';
import type { Appearance } from '@/app/writers-studio/full-redesign/types';
import {
  EDITORIAL_LATITUDES,
  LATITUDE_BANDS,
  type EditorialLatitude,
} from '@/lib/manuscript/editorialScope/contract';
import {
  DEFAULT_WORKING_STYLE,
  EXPLANATION_COPY,
  EXPLANATION_VALUES,
  PACE_COPY,
  PACE_VALUES,
  readWorkingStyle,
  writeWorkingStyle,
  type ExplanationDepth,
  type WorkingPace,
} from '@/lib/writersStudio/workingStyle';
import { EDIT_STRENGTH_LABEL } from '@/lib/writersStudio/editStrength';
import type { EarlierConversation } from '@/lib/writersStudio/earlierConversations';

/** "Last spoke 5 Dec 2026" in the reader's own locale; empty when the date cannot be read. */
function earlierConversationWhen(iso: string): string {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? '' : `Last spoke ${at.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

type Props = {
  appearance: Appearance;
  title: string;
  currentText: string;
  sectionBody: string;
  busy: boolean;
  editingLatitude: EditorialLatitude;
  onEditingLatitude: (value: EditorialLatitude) => void;
  mayRemoveParagraphs: boolean;
  onMayRemoveParagraphs: (value: boolean) => void;
  mayProposeImmediately: boolean;
  onMayProposeImmediately: (value: boolean) => void;
  onClose: () => void;
  /** Present only while a conversation is open for this passage. */
  onStartFresh?: () => void;
  /** This chapter's earlier conversations whose words are no longer on the page. The writer opens one; the Studio never does. */
  earlierConversations?: readonly EarlierConversation[];
  onReopenEarlier?: (threadId: string) => void;
  /** Conversation-first step 5b (from Craftsman's Table): move to the next paragraph. */
  onNextPassage?: () => void;
  nextPassageLabel?: string | null;
  /** Ask MAIA which passage to work on next (sends only the writer's words). */
  onAskWhereNext?: () => void;
  /** Pause MAIA's revisions for this passage: she keeps talking, offers no new wording. */
  revisionsPaused?: boolean;
  onPauseRevisions?: (paused: boolean) => void;
  /** The writer's own Work-wide "MAIA asks, never rewrites" (server-enforced). */
  workRevisionsPaused?: boolean;
  onPauseWorkRevisions?: (paused: boolean) => void;
  workPauseSaving?: boolean;
  workPauseError?: string | null;
  children: ReactNode;
  /** Conversation Stage: one wide conversation; the panel pins the passage itself. */
  stage?: boolean;
};

const MIN_LEFT = 34;
const MAX_LEFT = 68;
const clamp = (value: number) => Math.max(MIN_LEFT, Math.min(MAX_LEFT, value));

const SESSION_PREF_KEY = 'writers-studio:p4r1:focus-view';

type FocusLayout = 'balanced' | 'passage' | 'maia' | 'stacked' | 'custom';
type ReadingSize = StudioReadingSize;
type LineSpacing = 'open' | 'more-open';

type SessionFocusPrefs = {
  layout: FocusLayout;
  leftPercent: number;
  readingSize: ReadingSize;
  lineSpacing: LineSpacing;
  showDirections: boolean;
  showWorkingDraft: boolean;
  showCraftDepth: boolean;
};

const DEFAULT_PREFS: SessionFocusPrefs = {
  layout: 'balanced',
  leftPercent: 50,
  readingSize: 'large',
  lineSpacing: 'open',
  showDirections: true,
  showWorkingDraft: true,
  showCraftDepth: true,
};

function isLayout(value: unknown): value is FocusLayout {
  return ['balanced', 'passage', 'maia', 'stacked', 'custom'].includes(String(value));
}

function isReadingSize(value: unknown): value is ReadingSize {
  return ['large', 'larger', 'largest'].includes(String(value));
}

function isLineSpacing(value: unknown): value is LineSpacing {
  return ['open', 'more-open'].includes(String(value));
}

function parseSessionPrefs(raw: string | null): SessionFocusPrefs | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SessionFocusPrefs>;
    return {
      layout: isLayout(parsed.layout) ? parsed.layout : DEFAULT_PREFS.layout,
      leftPercent: clamp(typeof parsed.leftPercent === 'number' ? parsed.leftPercent : DEFAULT_PREFS.leftPercent),
      readingSize: isReadingSize(parsed.readingSize) ? parsed.readingSize : DEFAULT_PREFS.readingSize,
      lineSpacing: isLineSpacing(parsed.lineSpacing) ? parsed.lineSpacing : DEFAULT_PREFS.lineSpacing,
      showDirections: typeof parsed.showDirections === 'boolean' ? parsed.showDirections : DEFAULT_PREFS.showDirections,
      showWorkingDraft: typeof parsed.showWorkingDraft === 'boolean' ? parsed.showWorkingDraft : DEFAULT_PREFS.showWorkingDraft,
      showCraftDepth: typeof parsed.showCraftDepth === 'boolean' ? parsed.showCraftDepth : DEFAULT_PREFS.showCraftDepth,
    };
  } catch {
    return null;
  }
}

function nearbyContext(text: string, side: 'before' | 'after'): string {
  const limit = 1200;
  if (text.length <= limit) return text.trim();
  if (side === 'before') {
    const slice = text.slice(-limit);
    const paragraph = slice.indexOf('\n\n');
    return '…' + (paragraph >= 0 ? slice.slice(paragraph + 2) : slice).trim();
  }
  const slice = text.slice(0, limit);
  const paragraph = slice.lastIndexOf('\n\n');
  return (paragraph > 0 ? slice.slice(0, paragraph) : slice).trim() + '…';
}

export default function IsolatedEditorialRoom({
  appearance,
  title,
  currentText,
  sectionBody,
  busy,
  editingLatitude,
  onEditingLatitude,
  mayRemoveParagraphs,
  onMayRemoveParagraphs,
  mayProposeImmediately,
  onMayProposeImmediately,
  onClose,
  onStartFresh,
  earlierConversations,
  onReopenEarlier,
  onNextPassage,
  nextPassageLabel,
  onAskWhereNext,
  revisionsPaused,
  onPauseRevisions,
  workRevisionsPaused,
  onPauseWorkRevisions,
  workPauseSaving,
  workPauseError,
  children,
  stage = false,
}: Props) {
  const [leftPercent, setLeftPercent] = useState(DEFAULT_PREFS.leftPercent);
  const [layout, setLayout] = useState<FocusLayout>(DEFAULT_PREFS.layout);
  const [readingSize, setReadingSize] = useState<ReadingSize>(DEFAULT_PREFS.readingSize);
  const [lineSpacing, setLineSpacing] = useState<LineSpacing>(DEFAULT_PREFS.lineSpacing);
  const [showDirections, setShowDirections] = useState(DEFAULT_PREFS.showDirections);
  const [showWorkingDraft, setShowWorkingDraft] = useState(DEFAULT_PREFS.showWorkingDraft);
  const [showCraftDepth, setShowCraftDepth] = useState(DEFAULT_PREFS.showCraftDepth);
  const [workingPace, setWorkingPace] = useState<WorkingPace>(DEFAULT_WORKING_STYLE.pace);
  const [explanationDepth, setExplanationDepth] = useState<ExplanationDepth>(DEFAULT_WORKING_STYLE.explanation);
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{ startX: number; startLeft: number; width: number } | null>(null);

  const context = useMemo(
    () => passageContext(sectionBody, currentText),
    [sectionBody, currentText],
  );

  /* The More menu is a <details>: close it on Escape or a press outside it, so it
     never sits over the conversation (live walk, 2026-11-13). */
  const moreRef = useRef<HTMLDetailsElement | null>(null);
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const closeMore = () => {
      const more = moreRef.current;
      if (!more?.open) return;
      more.querySelectorAll('details[open]').forEach((d) => d.removeAttribute('open'));
      more.open = false;
    };
    const onPointerDown = (event: PointerEvent) => {
      const more = moreRef.current;
      if (more?.open && event.target instanceof Node && !more.contains(event.target)) closeMore();
    };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') closeMore(); };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const saved = parseSessionPrefs(window.sessionStorage.getItem(SESSION_PREF_KEY));
    const sharedReadingSize = readSavedStudioReadingSize();
    if (saved) {
      setLayout(saved.layout);
      setLeftPercent(saved.leftPercent);
      setReadingSize(sharedReadingSize ?? saved.readingSize);
      setLineSpacing(saved.lineSpacing);
      setShowDirections(saved.showDirections);
      setShowWorkingDraft(saved.showWorkingDraft);
      setShowCraftDepth(saved.showCraftDepth);
    } else if (sharedReadingSize) {
      setReadingSize(sharedReadingSize);
    }
    const working = readWorkingStyle();
    setWorkingPace(working.pace);
    setExplanationDepth(working.explanation);
    setPrefsLoaded(true);
  }, []);

  useEffect(() => subscribeStudioReadingSize(setReadingSize), []);

  useEffect(() => {
    if (!prefsLoaded || typeof window === 'undefined') return;
    const snapshot: SessionFocusPrefs = {
      layout,
      leftPercent,
      readingSize,
      lineSpacing,
      showDirections,
      showWorkingDraft,
      showCraftDepth,
    };
    try {
      window.sessionStorage.setItem(SESSION_PREF_KEY, JSON.stringify(snapshot));
    } catch {
      // Presentation preference failure must never block editorial work.
    }
  }, [
    prefsLoaded,
    layout,
    leftPercent,
    readingSize,
    lineSpacing,
    showDirections,
    showWorkingDraft,
    showCraftDepth,
  ]);

  useEffect(() => {
    if (!prefsLoaded) return;
    writeWorkingStyle({ pace: workingPace, explanation: explanationDepth });
  }, [prefsLoaded, workingPace, explanationDepth]);

  const beginDrag = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!shellRef.current) return;
    const width = shellRef.current.getBoundingClientRect().width;
    drag.current = { startX: event.clientX, startLeft: leftPercent, width };
    event.currentTarget.setPointerCapture(event.pointerId);
  }, [leftPercent]);

  const moveDrag = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!drag.current) return;
    const delta = event.clientX - drag.current.startX;
    const next = drag.current.startLeft + (delta / drag.current.width) * 100;
    setLeftPercent(clamp(next));
    setLayout('custom');
  }, []);

  const endDrag = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }, []);

  const keyResize = useCallback((event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setLeftPercent((value) => clamp(value - 3));
      setLayout('balanced');
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      setLeftPercent((value) => clamp(value + 3));
      setLayout('balanced');
    } else if (event.key === 'Home') {
      event.preventDefault();
      setLeftPercent(MIN_LEFT);
      setLayout('maia');
    } else if (event.key === 'End') {
      event.preventDefault();
      setLeftPercent(MAX_LEFT);
      setLayout('passage');
    }
  }, []);

  const chooseLayout = useCallback((next: 'balanced' | 'passage' | 'maia' | 'stacked') => {
    setLayout(next);
    if (next === 'balanced') setLeftPercent(50);
    if (next === 'passage') setLeftPercent(62);
    if (next === 'maia') setLeftPercent(38);
  }, []);

  const resetView = useCallback(() => {
    setLayout('balanced');
    setLeftPercent(50);
    // Resetting this room must not erase the writer's Studio-wide reading size.
    setLineSpacing('open');
    setShowDirections(true);
    setShowWorkingDraft(true);
    setShowCraftDepth(true);
  }, []);

  return (
    <section
      className="p4r1-isolated-editorial"
      style={appearanceVars(appearance) as CSSProperties}
      data-appearance={appearance}
      data-isolated-editorial
      data-stage={stage ? 'true' : undefined}
      data-layout={layout}
      data-reading-size={readingSize}
      data-line-spacing={lineSpacing}
      data-show-directions={showDirections ? 'true' : 'false'}
      data-show-working={showWorkingDraft ? 'true' : 'false'}
      data-show-depth={showCraftDepth ? 'true' : 'false'}
      data-working-pace={workingPace}
      data-explanation-depth={explanationDepth}
      aria-label="Isolated passage editor"
    >
      <header className="p4r1-isolated-topbar">
        <div>
          <span className="p4r1-eyebrow">{stage ? 'Talking with MAIA' : 'Passage focus'}</span>
          <strong>{title}</strong>
        </div>
        <div className="p4r1-isolated-controls">
          {stage ? null : (
          <span className="p4r1-isolated-balance">
            {layout === 'custom' ? 'Custom · ' : ''}{Math.round(leftPercent)} / {100 - Math.round(leftPercent)}
          </span>
          )}
          {stage ? null : (
          <span className="p4r1-isolated-latitude-status" title={LATITUDE_BANDS[editingLatitude].description}>
            Edit · {EDIT_STRENGTH_LABEL[editingLatitude]}
          </span>
          )}

          {stage ? null : (
          <details className="p4r1-isolated-menu">
            <summary>Layout</summary>
            <div className="p4r1-isolated-menu-card">
              {([
                ['balanced', 'Balanced', 'Equal room for passage and MAIA'],
                ['passage', 'Passage wide', 'More room for the writing'],
                ['maia', 'MAIA wide', 'More room for options and working draft'],
                ['stacked', 'Stacked', 'Passage above, editorial work below'],
              ] as const).map(([id, label, note]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={layout === id}
                  onClick={() => chooseLayout(id)}
                >
                  <b>{label}</b>
                  <span>{note}</span>
                </button>
              ))}
            </div>
          </details>
          )}

          {(() => {
            const menus = (
              <>
          <details className="p4r1-isolated-menu">
            <summary>Tools</summary>
            <div className="p4r1-isolated-menu-card p4r1-isolated-tool-list">
              <label>
                <input type="checkbox" checked={showDirections} onChange={(e) => setShowDirections(e.target.checked)} />
                <span><b>Revision directions</b><small>Options and alternate directions</small></span>
              </label>
              <label>
                <input type="checkbox" checked={showWorkingDraft} onChange={(e) => setShowWorkingDraft(e.target.checked)} />
                <span><b>Working draft</b><small>Your editable version and Apply flow</small></span>
              </label>
              <label>
                <input type="checkbox" checked={showCraftDepth} onChange={(e) => setShowCraftDepth(e.target.checked)} />
                <span><b>Craft depth</b><small>Why this works · Teach me why · Advanced view</small></span>
              </label>
            </div>
          </details>

          <details className="p4r1-isolated-menu">
            <summary>Preferences</summary>
            <div className="p4r1-isolated-menu-card p4r1-isolated-preferences">
              <section className="p4r1-working-style" aria-label="Working style">
                <div className="p4r1-working-style-head">
                  <strong>Working style</strong>
                  <span>How MAIA works with your words</span>
                </div>
                <label className="p4r1-latitude-label" htmlFor="p4r1-editing-latitude">
                  <span>Edit strength</span>
                  <b>{EDIT_STRENGTH_LABEL[editingLatitude]}</b>
                </label>
                <input
                  id="p4r1-editing-latitude"
                  className="p4r1-latitude-slider"
                  type="range"
                  min={EDITORIAL_LATITUDES[0]}
                  max={EDITORIAL_LATITUDES[EDITORIAL_LATITUDES.length - 1]}
                  step={1}
                  value={editingLatitude}
                  disabled={busy}
                  aria-valuetext={EDIT_STRENGTH_LABEL[editingLatitude]}
                  onChange={(event) => onEditingLatitude(Number(event.target.value) as EditorialLatitude)}
                />
                <div className="p4r1-latitude-scale" aria-hidden="true">
                  {EDITORIAL_LATITUDES.map((value) => <span key={value}>{EDIT_STRENGTH_LABEL[value]}</span>)}
                </div>
                <p className="p4r1-latitude-description">{LATITUDE_BANDS[editingLatitude].description}</p>
                <p className="p4r1-latitude-law">Light stays close to your wording. Heavy allows a larger recast. Your voice remains the reference, and nothing is applied without you.</p>

                <div className="p4r1-working-axis">
                  <label className="p4r1-latitude-label" htmlFor="p4r1-working-pace">
                    <span>How much MAIA shows at once</span>
                    <b>{PACE_COPY[workingPace].label}</b>
                  </label>
                  <input
                    id="p4r1-working-pace"
                    className="p4r1-latitude-slider"
                    type="range"
                    min={0}
                    max={PACE_VALUES.length - 1}
                    step={1}
                    value={PACE_VALUES.indexOf(workingPace)}
                    aria-valuetext={PACE_COPY[workingPace].label}
                    onChange={(event) => setWorkingPace(PACE_VALUES[Number(event.target.value)] ?? DEFAULT_WORKING_STYLE.pace)}
                  />
                  <div className="p4r1-latitude-scale p4r1-scale-three" aria-hidden="true">
                    {PACE_VALUES.map((value) => <span key={value}>{PACE_COPY[value].label}</span>)}
                  </div>
                  <p className="p4r1-latitude-description">{PACE_COPY[workingPace].description}</p>
                </div>

                <div className="p4r1-working-axis">
                  <label className="p4r1-latitude-label" htmlFor="p4r1-explanation-depth">
                    <span>How MAIA explains what she sees</span>
                    <b>{EXPLANATION_COPY[explanationDepth].label}</b>
                  </label>
                  <input
                    id="p4r1-explanation-depth"
                    className="p4r1-latitude-slider"
                    type="range"
                    min={0}
                    max={EXPLANATION_VALUES.length - 1}
                    step={1}
                    value={EXPLANATION_VALUES.indexOf(explanationDepth)}
                    aria-valuetext={EXPLANATION_COPY[explanationDepth].label}
                    onChange={(event) => setExplanationDepth(EXPLANATION_VALUES[Number(event.target.value)] ?? DEFAULT_WORKING_STYLE.explanation)}
                  />
                  <div className="p4r1-latitude-scale" aria-hidden="true">
                    {EXPLANATION_VALUES.map((value) => <span key={value}>{EXPLANATION_COPY[value].label}</span>)}
                  </div>
                  <p className="p4r1-latitude-description">{EXPLANATION_COPY[explanationDepth].description}</p>
                  <div className="p4r1-working-preview" aria-live="polite">
                    <span>MAIA would say</span>
                    <p>{EXPLANATION_COPY[explanationDepth].preview}</p>
                  </div>
                </div>

                <label className="p4r1-working-style-check">
                  <input
                    type="checkbox"
                    checked={mayRemoveParagraphs}
                    disabled={busy}
                    onChange={(event) => onMayRemoveParagraphs(event.target.checked)}
                  />
                  <span><b>Allow paragraph-removal proposals</b><small>Separate permission; never implied by the slider.</small></span>
                </label>
                {onPauseWorkRevisions ? (
                  <label className="p4r1-working-style-check" data-pause-work-revisions>
                    <input
                      type="checkbox"
                      checked={Boolean(workRevisionsPaused)}
                      disabled={busy || workPauseSaving}
                      onChange={(event) => onPauseWorkRevisions(event.target.checked)}
                    />
                    <span>
                      <b>MAIA asks, never rewrites</b>
                      <small>For this whole Work: MAIA reflects and asks questions but never offers new wording. Every sentence stays yours. Good for a college essay.</small>
                      {workPauseError ? <small role="alert">{workPauseError}</small> : null}
                    </span>
                  </label>
                ) : null}
                {onPauseRevisions ? (
                  <label className="p4r1-working-style-check" data-pause-revisions>
                    <input
                      type="checkbox"
                      checked={Boolean(revisionsPaused)}
                      disabled={busy}
                      onChange={(event) => onPauseRevisions(event.target.checked)}
                    />
                    <span><b>Pause MAIA’s revisions</b><small>For this passage: MAIA keeps talking but offers no new wording until you resume.</small></span>
                  </label>
                ) : null}
                {editingLatitude === 1 ? (
                  <label className="p4r1-working-style-check">
                    <input
                      type="checkbox"
                      checked={mayProposeImmediately}
                      disabled={busy}
                      onChange={(event) => onMayProposeImmediately(event.target.checked)}
                    />
                    <span><b>Suggest wording straight away</b><small>Otherwise, when Edit strength is Light, MAIA’s first reply talks the passage through without offering wording, unless you press “Show me an edit”. A typed message is not read as a request for an edit.</small></span>
                  </label>
                ) : null}
              </section>

              <fieldset className="p4r1-reading-prefs">
                <legend>Reading size</legend>
                {([
                  ['large', 'Large'],
                  ['larger', 'Larger'],
                  ['largest', 'Largest'],
                ] as const).map(([id, label]) => (
                  <label key={id}>
                    <input
                      type="radio"
                      name="isolated-reading-size"
                      value={id}
                      checked={readingSize === id}
                      onChange={() => {
                        setReadingSize(id);
                        setStudioReadingSize(id);
                      }}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </fieldset>

              <fieldset>
                <legend>Line spacing</legend>
                <label>
                  <input
                    type="radio"
                    name="isolated-line-spacing"
                    checked={lineSpacing === 'open'}
                    onChange={() => setLineSpacing('open')}
                  />
                  <span>Open</span>
                </label>
                <label>
                  <input
                    type="radio"
                    name="isolated-line-spacing"
                    checked={lineSpacing === 'more-open'}
                    onChange={() => setLineSpacing('more-open')}
                  />
                  <span>More open</span>
                </label>
              </fieldset>

              <button type="button" className="p4r1-isolated-reset" onClick={resetView}>Reset view</button>
            </div>
          </details>

          {onNextPassage || onAskWhereNext ? (
            <details className="p4r1-isolated-menu" data-next-passage-menu>
              <summary>Next passage</summary>
              <div className="p4r1-isolated-menu-card">
                {onNextPassage ? (
                  <button type="button" disabled={busy} onClick={onNextPassage}>
                    <b>Go to the next passage</b>
                    <span>{nextPassageLabel ?? 'The next paragraph'}. Nothing here is saved or applied by moving.</span>
                  </button>
                ) : null}
                {onAskWhereNext ? (
                  <button type="button" disabled={busy} onClick={onAskWhereNext}>
                    <b>Ask MAIA where next</b>
                    <span>She suggests; you choose where to work.</span>
                  </button>
                ) : null}
              </div>
            </details>
          ) : null}
          {onStartFresh ? (
            <button type="button" disabled={busy} onClick={onStartFresh} title="The earlier conversation stays saved">
              Start a new conversation
            </button>
          ) : null}
          {onReopenEarlier && (earlierConversations?.length ?? 0) > 0 ? (
            <>
              {/* Direct children of the menu card, so they take its button styling. */}
              <p className="p4r1-isolated-earlier" data-earlier-conversations>
                <b>Earlier conversations in this chapter</b>
                <span>Their words are no longer on your page. Open one to read it and go on talking; nothing in it can change your text.</span>
              </p>
              {(earlierConversations ?? []).map((c) => (
                <button key={c.threadId} type="button" disabled={busy} data-earlier-conversation={c.threadId}
                  onClick={() => onReopenEarlier(c.threadId)}>
                  <b>“{c.excerpt}”</b>
                  <span>{earlierConversationWhen(c.lastSpokeAt)}</span>
                </button>
              ))}
            </>
          ) : null}
              </>
            );
            /* Design pass D4 (2026-11-05): during a conversation the top bar is quiet —
               "Back to the page" plus one "More" menu for everything else. */
            return stage ? (
              <details ref={moreRef} className="p4r1-isolated-menu p4r1-isolated-more" data-stage-more>
                <summary aria-label="More options">More ⋯</summary>
                <div className="p4r1-isolated-menu-card p4r1-isolated-more-card">{menus}</div>
              </details>
            ) : menus;
          })()}
          <button type="button" disabled={busy} onClick={onClose} data-stage-back>{stage ? 'Back to the page' : 'Return to manuscript'}</button>
        </div>
      </header>

      {stage ? (
        <div className="p4r1-isolated-stage" data-isolated-stage>{children}</div>
      ) : (
      <div
        ref={shellRef}
        className="p4r1-isolated-split"
        style={{ gridTemplateColumns: `${leftPercent}% 10px minmax(0, 1fr)` }}
      >
        <article className="p4r1-isolated-passage">
          <div className="p4r1-isolated-passage-inner">
            <span className="p4r1-eyebrow">Your passage</span>
            {context?.before ? <p className="p4r1-isolated-context">{nearbyContext(context.before, 'before')}</p> : null}
            <blockquote>{currentText}</blockquote>
            {context?.after ? <p className="p4r1-isolated-context">{nearbyContext(context.after, 'after')}</p> : null}
          </div>
        </article>

        <button
          type="button"
          className="p4r1-isolated-divider"
          aria-label="Resize passage and editorial panes"
          aria-valuemin={MIN_LEFT}
          aria-valuemax={MAX_LEFT}
          aria-valuenow={Math.round(leftPercent)}
          role="separator"
          onPointerDown={beginDrag}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onDoubleClick={() => chooseLayout('balanced')}
          onKeyDown={keyResize}
          title="Drag to resize · double-click to balance"
        >
          <span aria-hidden="true" />
        </button>

        <aside className="p4r1-isolated-maia">
          <div className="p4r1-isolated-maia-inner">
            {children}
          </div>
        </aside>
      </div>
      )}
    </section>
  );
}
