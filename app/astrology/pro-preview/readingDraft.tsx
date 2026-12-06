'use client';

/**
 * READING-DESK-01 — the astrologer's reading draft for the open chart.
 *
 * One provider holds the draft so that "My reading" and the MAIA dock share it:
 * "Add to my reading" in the dock appends to the same draft the panel shows.
 * It changes the draft only. Nothing reaches the server until the astrologer
 * presses Save in My reading; nothing here is sent to MAIA.
 *
 * The draft belongs to one scope, the verified member and the chart's source
 * revision, and is dropped when the chart closes or changes. Changing the house
 * system also closes the chart in this cockpit, so it drops the draft too.
 * Every path the astrologer starts that would drop unsaved changes (Close chart,
 * opening another chart, changing the house system) first asks them to confirm
 * (`dirtyRef` tells the cockpit whether there is anything unsaved). Closes the
 * cockpit forces (signed out, access withdrawn, page hidden) cannot ask; there
 * the browser's leave warning is the only guard.
 *
 * A stale save (409) is never merged: the draft stays as it is, the astrologer
 * is told the reading changed elsewhere, and what happens next is their choice:
 * reload the saved reading (theirs is replaced), or save theirs over it, which
 * replaces exactly the version the server named in the 409 and nothing newer.
 *
 * READING-DESK-01a: every failed save (409, 404, 413, 503, network) keeps the
 * draft on screen as it was. The draft is never written to browser storage:
 * a reading kept outside the server would escape deletion with its chart and
 * account erasure. Copying or printing is the astrologer's own act.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, type ReactNode } from 'react';
import { apiFetch } from '@/lib/http/apiBase';
import {
  appendBlocks, emptyReadingDoc, newBlockId, splitMaiaText, validateReadingDoc,
  type ReadingBlock, type ReadingDoc,
} from '@/lib/astrology/proReading';

export type LoadState = 'idle' | 'loading' | 'ready' | 'unavailable' | 'unreadable';
export type SaveState = 'idle' | 'saving' | 'conflict' | 'failed' | 'too_large' | 'gone' | 'deleting' | 'delete_failed';
export type AddResult = 'added' | 'full' | 'unavailable';

interface State {
  load: LoadState;
  save: SaveState;
  doc: ReadingDoc;
  /** The document as last loaded or saved, to tell whether the draft differs. */
  savedKey: string;
  version: number | null;
  /** After a 409: the version the server holds now (null when it was deleted elsewhere). */
  conflictVersion?: number | null;
}

type Action =
  | { type: 'reset' }
  | { type: 'loading' }
  | { type: 'loaded'; doc: ReadingDoc; version: number | null }
  | { type: 'load_failed'; unreadable?: boolean }
  | { type: 'edit'; doc: ReadingDoc }
  | { type: 'saving' }
  | { type: 'deleting' }
  | { type: 'deleted' }
  | { type: 'saved'; version: number; doc: ReadingDoc }
  | { type: 'save_failed'; save: Exclude<SaveState, 'idle' | 'saving' | 'deleting'>; conflictVersion?: number | null };

const keyOf = (doc: ReadingDoc) => JSON.stringify(doc);
const initial = (): State => ({ load: 'idle', save: 'idle', doc: emptyReadingDoc(), savedKey: keyOf(emptyReadingDoc()), version: null });

function reduce(state: State, action: Action): State {
  switch (action.type) {
    case 'reset': return initial();
    case 'loading': return { ...state, load: 'loading' };
    case 'loaded': return { load: 'ready', save: 'idle', doc: action.doc, savedKey: keyOf(action.doc), version: action.version };
    case 'load_failed': return { ...state, load: action.unreadable ? 'unreadable' : 'unavailable' };
    case 'edit': return { ...state, doc: action.doc, save: state.save === 'conflict' ? 'conflict' : 'idle' };
    case 'saving': return { ...state, save: 'saving' };
    case 'deleting': return { ...state, save: 'deleting' };
    case 'deleted': return { load: 'ready', save: 'idle', doc: emptyReadingDoc(), savedKey: keyOf(emptyReadingDoc()), version: null };
    // What was saved is what the draft held when Save was pressed; later edits stay unsaved.
    case 'saved': return { ...state, save: 'idle', version: action.version, savedKey: keyOf(action.doc) };
    case 'save_failed': return { ...state, save: action.save, conflictVersion: action.save === 'conflict' ? action.conflictVersion ?? null : undefined };
  }
}

export interface ReadingDraft {
  /** 'own' or the saved chart's id, as the cockpit names the open subject. */
  subject: string;
  /** The chart is the astrologer's own (not a saved chart), which changes what "deleted with" can truthfully say. */
  own: boolean;
  load: LoadState;
  save: SaveState;
  doc: ReadingDoc;
  dirty: boolean;
  /** True when a reading has been saved for this chart (so there is something to delete). */
  saved: boolean;
  /** Open the saved reading, if it has not been opened for this chart. Never writes. */
  open: () => Promise<boolean>;
  /** Discard the draft and take the saved reading (the astrologer's choice after a conflict). */
  reload: () => Promise<boolean>;
  edit: (change: (doc: ReadingDoc) => ReadingDoc) => void;
  /** The astrologer pressed Save. */
  saveNow: () => Promise<void>;
  /**
   * After a conflict, the astrologer chose to keep theirs: replace the version the
   * server named in the 409 (or recreate it, if it was deleted elsewhere). A newer
   * change made meanwhile is still refused with another 409, never overwritten.
   */
  saveOver: () => Promise<void>;
  /** After a conflict: true when the other copy was deleted rather than changed. */
  conflictDeleted: boolean;
  /** Delete the stored reading (readable or not) and clear the draft. On failure the draft is kept. */
  remove: () => Promise<boolean>;
  /** Append a MAIA answer, as passages marked from MAIA, to the draft only. */
  addMaia: (text: string) => Promise<AddResult>;
}

const Ctx = createContext<ReadingDraft | null>(null);

/** The open chart's reading draft, or null outside a cockpit with a chart open. */
export function useReadingDraft(): ReadingDraft | null {
  return useContext(Ctx);
}

const chartParam = (subject: string) => (subject === 'own' ? 'mine' : subject);

export function ReadingDraftProvider({ scope, subject, dirtyRef, children }: {
  /** The verified member and chart revision; null while no chart is open. */
  scope: string | null;
  subject: string;
  /** Kept current with whether the draft has unsaved changes, for the cockpit's leave-without-saving check. */
  dirtyRef?: { current: boolean };
  children: ReactNode;
}) {
  const [state, dispatch] = useReducer(reduce, undefined, initial);
  // The latest state, updated the moment an action is applied rather than on the next render,
  // so an addition that follows a load in the same breath lands on what was loaded.
  const live = useRef<State>(state);
  const apply = useCallback((action: Action) => {
    live.current = reduce(live.current, action);
    dispatch(action);
  }, []);
  const scopeRef = useRef(scope);
  const subjectRef = useRef(subject);
  const inFlight = useRef<Promise<boolean> | null>(null);

  // A new chart, or none, starts from nothing; replies still on their way are dropped.
  const heldScope = useRef(scope);
  if (heldScope.current !== scope) {
    heldScope.current = scope;
    inFlight.current = null;
    apply({ type: 'reset' });
  }
  scopeRef.current = scope;
  subjectRef.current = subject;

  const fetchReading = useCallback((): Promise<boolean> => {
    const startedIn = scopeRef.current;
    if (!startedIn) return Promise.resolve(false);
    const chart = chartParam(subjectRef.current);
    apply({ type: 'loading' });
    const run = (async () => {
      try {
        const reply = await apiFetch('/api/astrology/pro/readings?chart=' + encodeURIComponent(chart), { method: 'GET', cache: 'no-store' });
        if (scopeRef.current !== startedIn) return false;
        if (!reply.ok) {
          // A stored reading that cannot be opened is its own state: it can be deleted, never edited over.
          const unreadable = reply.status === 503 && (await reply.json().catch(() => null))?.error === 'reading_unreadable';
          if (scopeRef.current === startedIn) apply({ type: 'load_failed', unreadable });
          return false;
        }
        const body = await reply.json();
        const stored = body?.reading;
        if (stored === null || stored === undefined) {
          apply({ type: 'loaded', doc: emptyReadingDoc(), version: null });
          return true;
        }
        const checked = validateReadingDoc(stored.doc);
        if (!checked.ok || !Number.isInteger(stored.version)) throw new Error('unreadable');
        apply({ type: 'loaded', doc: checked.doc, version: stored.version });
        return true;
      } catch {
        if (scopeRef.current === startedIn) apply({ type: 'load_failed' });
        return false;
      }
    })();
    inFlight.current = run;
    return run;
  }, [apply]);

  const open = useCallback(async (): Promise<boolean> => {
    if (live.current.load === 'ready') return true;
    if (inFlight.current && live.current.load === 'loading') return inFlight.current;
    return fetchReading();
  }, [fetchReading]);

  const reload = useCallback(() => fetchReading(), [fetchReading]);

  const edit = useCallback((change: (doc: ReadingDoc) => ReadingDoc) => {
    if (live.current.load !== 'ready') return;
    const next = change(live.current.doc);
    apply({ type: 'edit', doc: next });
  }, [apply]);

  const send = useCallback(async (expectedVersion: number | null) => {
    const startedIn = scopeRef.current;
    const current = live.current;
    if (!startedIn || current.load !== 'ready' || current.save === 'saving' || current.save === 'deleting') return;
    const sent = current.doc;
    apply({ type: 'saving' });
    try {
      const reply = await apiFetch('/api/astrology/pro/readings', {
        method: 'PUT', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chart: chartParam(subjectRef.current), doc: sent, expectedVersion }),
      });
      if (scopeRef.current !== startedIn) return;
      if (reply.ok) {
        const body = await reply.json();
        if (scopeRef.current !== startedIn) return;
        apply({ type: 'saved', version: Number(body.version), doc: sent });
      } else if (reply.status === 409) {
        const body = await reply.json().catch(() => null) as { version?: unknown } | null;
        if (scopeRef.current !== startedIn) return;
        const held = Number.isInteger(body?.version) ? Number(body?.version) : null;
        apply({ type: 'save_failed', save: 'conflict', conflictVersion: held });
      } else if (reply.status === 413) {
        apply({ type: 'save_failed', save: 'too_large' });
      } else if (reply.status === 404) {
        apply({ type: 'save_failed', save: 'gone' });
      } else {
        apply({ type: 'save_failed', save: 'failed' });
      }
    } catch {
      if (scopeRef.current === startedIn) apply({ type: 'save_failed', save: 'failed' });
    }
  }, [apply]);

  const saveNow = useCallback(() => send(live.current.version), [send]);
  const saveOver = useCallback(async () => {
    const now = live.current;
    if (now.save !== 'conflict') return;
    await send(now.conflictVersion ?? null);
  }, [send]);

  const remove = useCallback(async (): Promise<boolean> => {
    const startedIn = scopeRef.current;
    const now = live.current;
    // A reading that cannot be opened may still be deleted; one being saved or deleted may not.
    if (!startedIn || (now.load !== 'ready' && now.load !== 'unreadable') || now.save === 'saving' || now.save === 'deleting') return false;
    apply({ type: 'deleting' });
    try {
      const reply = await apiFetch('/api/astrology/pro/readings?chart=' + encodeURIComponent(chartParam(subjectRef.current)), { method: 'DELETE', cache: 'no-store' });
      if (scopeRef.current !== startedIn) return false;
      if (!reply.ok) throw new Error('not_deleted');
      apply({ type: 'deleted' });
      return true;
    } catch {
      if (scopeRef.current === startedIn) apply({ type: 'save_failed', save: 'delete_failed' });
      return false;
    }
  }, [apply]);

  const addMaia = useCallback(async (text: string): Promise<AddResult> => {
    // The saved reading is read first, so an addition never lands on a blank page that hides one.
    if (!(await open())) return 'unavailable';
    const at = new Date().toISOString();
    let result: AddResult = 'full';
    const doc = live.current.doc;
    const blocks: ReadingBlock[] = [];
    for (const passage of splitMaiaText(text)) {
      blocks.push({ id: newBlockId({ v: 1, blocks: [...doc.blocks, ...blocks] }), kind: 'maia', text: passage, at });
    }
    const next = blocks.length ? appendBlocks(doc, blocks) : null;
    if (next) {
      apply({ type: 'edit', doc: next });
      result = 'added';
    }
    return result;
  }, [open, apply]);

  // A reading with unsaved changes is not lost to a closed tab without a word.
  const dirty = state.load === 'ready' && keyOf(state.doc) !== state.savedKey;
  if (dirtyRef) dirtyRef.current = scope !== null && dirty;
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const value = useMemo<ReadingDraft | null>(() => scope ? {
    subject, own: subject === 'own', load: state.load, save: state.save, doc: state.doc, dirty, saved: state.version !== null, open, reload, edit, saveNow, saveOver,
    conflictDeleted: state.save === 'conflict' && state.conflictVersion === null, remove, addMaia,
  } : null, [scope, subject, state.load, state.save, state.doc, dirty, state.version, state.conflictVersion, open, reload, edit, saveNow, saveOver, remove, addMaia]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
