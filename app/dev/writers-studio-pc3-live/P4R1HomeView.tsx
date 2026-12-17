'use client';

import { useEffect, useMemo, useState } from 'react';
import { Shell } from '@/app/writers-studio/full-redesign/Shell';
import { HOME_GEOMETRY } from '@/app/writers-studio/full-redesign/tokens';
import { HOME_COPY, REMOVE_OR_DELETE } from '@/app/writers-studio/full-redesign/fixtures';
import type { LivingWork } from '@/app/writers-studio/useLivingWorks';
import type { CurrentManuscript } from '@/app/writers-studio/useCurrentManuscript';
import type { Arrival } from '@/app/writers-studio/homeState';
import {
  homeWritingExtent,
  manuscriptIdsOf,
  manuscriptsForWork,
  manuscriptsInOrder,
} from '@/app/writers-studio/homeState';
import type { NewWorkBegin } from './StudioInspirationOpening';
import type { SectionActivity } from '@/lib/writersStudio/sectionActivity';
import type { MarkedLine } from '@/app/writers-studio/useMarkedLines';
import type { StudioAct } from '@/app/writers-studio/studioHistory';
import P4R1WorkMaterialsSummary from './P4R1WorkMaterialsSummary';
import { WritingDeleteConfirm } from './WritingDeleteConfirm';
import { INITIAL_DOOR, useWorkDeleteDoor, writingDeleteKindFor, type DoorState } from './useWorkDeleteDoor';
import { P4R1HistoryContainer } from './P4R1HistoryPage';
import { NoticeList, useNoticeStack } from './useNoticeStack';
import { DeletionNotice, DeletionSharedMaterial, DeletionUnconfirmed, deleteConfirmCopy, type ActResult } from '@/lib/writersStudio/deleteWork';
import P4R1ProducePanel from './P4R1ProducePanel';
import type { Appearance } from '@/app/writers-studio/full-redesign/types';
import StudioInspirationOpening from './StudioInspirationOpening';
import { currentStage, studioPathById, type StudioPath } from '@/lib/writersStudio/studioPaths';
import { INSPIRATION_COPY, LOOK_AROUND_COPY, MAX_SPARK_CHARS, returnGreeting, writtenFact } from '@/lib/writersStudio/inspirationOpening';

function fixedDate(iso: string | null | undefined): string {
  if (!iso) return 'date not recorded';
  const value = new Date(iso);
  if (Number.isNaN(value.getTime())) return 'date not recorded';
  const now = new Date();
  const sameYear = value.getFullYear() === now.getFullYear();
  return value.toLocaleDateString(undefined, {
    month: 'long',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

function wordsFromChars(chars: number): number {
  return Math.max(0, Math.round(chars / 6));
}

/** What kind of Work this is, as the writer sees it on Home: its Studio program's own name first (e.g. "College essay"),
 *  then the form they gave it, then "Work" (case study F4, 2026-11-16). */
export function workKind(work: Pick<LivingWork, 'form' | 'studioPath' | 'studioStage'>): string {
  const program = studioPathById(work.studioPath ?? null);
  // A program Work also says where the writer has put it in the arc (founder 2026-11-16), e.g. "College essay · Meaning".
  if (program) return `${program.name} · ${currentStage(program, work.studioStage).stage}`;
  return work.form?.trim() || 'Work';
}

function workFacts(work: LivingWork, manuscripts: readonly CurrentManuscript[]): { extent: string; written: string } {
  const choices = manuscriptsForWork(work, manuscripts);
  if (choices.length > 1) {
    return {
      extent: `${choices.length} manuscripts`,
      written: 'Choose a manuscript to continue',
    };
  }
  const manuscript = choices[0] ?? null;
  if (!manuscript) return { extent: 'No manuscript yet', written: 'not yet written here' };
  const extent = homeWritingExtent(manuscript);
  const words = wordsFromChars(extent);
  return {
    extent: manuscript.sectionCount > 0
      ? `${manuscript.sectionCount} section${manuscript.sectionCount === 1 ? '' : 's'} · ~${words.toLocaleString()} words`
      : words > 0 ? `~${words.toLocaleString()} words` : 'No writing yet',
    written: writtenFact(manuscript.lastMemberDraftActivityAt
      ? `worked ${fixedDate(manuscript.lastMemberDraftActivityAt)}`
      : null),
  };
}

function WorkAnchor({ work, allWorks, manuscripts, activity, onOpen, onStartWriting, busy, produceInitially = false, onDeleteWork, onRemoveWork, onDeletionNotice, doorFor }: {
  work: LivingWork;
  /** Every Work the member has: the hero Work is a Work like any other, with the same way to delete or remove it. */
  allWorks: readonly LivingWork[];
  onDeleteWork: (workId: string, manuscriptId: string | null) => Promise<ActResult | void>;
  onRemoveWork: (workId: string) => Promise<ActResult | void>;
  onDeletionNotice: (message: string, urgent?: boolean) => void;
  /** This Work's delete/remove state lives in the page (keyed by Work id), so a re-read that moves the Work between cards loses nothing. */
  doorFor: (workId: string) => { readonly state: DoorState; readonly update: (patch: Partial<DoorState>) => void };
  manuscripts: readonly CurrentManuscript[];
  activity: SectionActivity | null;
  onOpen: (manuscriptId: string, sectionId?: string) => void;
  onStartWriting: (workId: string) => void;
  busy: boolean;
  produceInitially?: boolean;
}) {
  const choices = manuscriptsForWork(work, manuscripts);
  const manuscript = choices.length === 1 ? choices[0] : null;
  const [producing, setProducing] = useState(produceInitially);
  const hasWriting = choices.some((m) => homeWritingExtent(m) > 0);
  const greeting = returnGreeting({ title: work.title?.trim() || 'Untitled Work', hasWriting, distinctPlace: activity?.kind === 'distinct' });

  useEffect(() => {
    if (produceInitially) setProducing(true);
  }, [produceInitially]);
  const facts = workFacts(work, manuscripts);
  const title = work.title?.trim() || 'Untitled Work';
  const sectionId = activity?.kind === 'distinct' ? activity.sectionId : undefined;
  const hasManuscriptExpression = work.expressions.some((expression) => expression.expressionType === 'manuscript');
  const del = useWorkDeleteDoor({ work, title, manuscripts, allWorks, ...doorFor(work.id), onDeleteWork, onRemoveWork, onDeletionNotice });
  if (del.settled) {
    return (
      <section className="fr-home-anchor fr-home-return p4r1-home-anchor" data-field="anchor" data-removed>
        <p role="status">{del.settled}</p>
      </section>
    );
  }
  if (del.dialog) {
    return (
      <section
        className="fr-home-anchor fr-home-return p4r1-home-anchor"
        data-field="anchor"
        data-deleting-confirmation
        {...(del.dialogKind === 'remove-shared' ? { 'data-shared-writing': '' } : {})}
        {...(del.dialogKind === 'remove-many' ? { 'data-many-writings': '' } : {})}
      >
        {del.dialog}
      </section>
    );
  }
  return (
    <section className="fr-home-anchor fr-home-return p4r1-home-anchor p4r1-dawn" data-field="anchor" data-dawn>
      {/* Founder 2026-12-15, the dawn opening: the upper third is a threshold at first light. A painted sky (home-dawn.css; the same means
          as the approved Home sky, no photograph), the Work's name, the line that called it (its inspiration, which holds the
          field), and ONE way back in. The welcome names the Work only; the place line stays for a Work with nothing written. */}
      <header className="fr-home-arrive p4r1-dawn-welcome">
        <p className="fr-home-eyebrow">{hasWriting ? 'Welcome back' : 'Your Work'}</p>
        <h1 className="fr-home-greeting" data-work-title>{title}</h1>
        {work.purpose?.trim() ? <blockquote className="p4r1-home-purpose" data-spark>“{work.purpose.trim()}”</blockquote> : null}
        {!hasWriting ? <p className="fr-home-place" data-home-place="empty">{greeting.place}</p> : null}
        {manuscript ? (
          <div className="fr-home-actions p4r1-dawn-go">
            <button type="button" className="fr-home-primary" onClick={() => onOpen(manuscript.id, sectionId)}>
              {hasWriting ? 'Continue writing' : 'Begin writing'} <span aria-hidden="true">&rarr;</span>
            </button>
          </div>
        ) : null}
      </header>
      <div className="fr-home-recognize p4r1-home-recognize">
        <div className="p4r1-home-work-copy">
          <p className="p4r1-dawn-meta">
            <span className="fr-home-kind" data-work-kind>{workKind(work)}</span>
            <span className="fr-home-dot"> · </span>
            <span className="fr-home-facts">{facts.extent}</span>
          </p>
          {manuscript ? (
            <>
              <details className="p4r1-more" data-work-more>
                <summary aria-label={`More for ${title}`}><span aria-hidden="true">•••</span></summary>
                <div className="p4r1-more-body">
                  <button
                    type="button"
                    className="fr-home-quiet"
                    aria-expanded={producing}
                    onClick={() => setProducing((value) => !value)}
                  >
                    Publish
                  </button>
                  {del.door}
                </div>
              </details>
              {producing ? (
                <P4R1ProducePanel
                  manuscriptId={manuscript.id}
                  onClose={() => setProducing(false)}
                />
              ) : null}
            </>
          ) : choices.length > 1 ? (
            <ManuscriptChooser
              manuscripts={choices}
              heading="Choose a manuscript to continue"
              onChoose={(id) => onOpen(id, sectionId)}
            />
          ) : !hasManuscriptExpression ? (
            <div className="fr-home-actions">
              <button
                type="button"
                className="fr-home-primary"
                disabled={busy}
                onClick={() => onStartWriting(work.id)}
              >
                {busy ? 'Opening writing…' : 'Start writing'}
              </button>
              <span className="p4r1-home-start-note">
                Begins a blank writing place. Materials stay where they are.
              </span>
            </div>
          ) : null}
          {/* With a manuscript the door lives in •••, beside Publish. */}
          {manuscript ? null : del.door}
        </div>
      </div>
      <P4R1WorkMaterialsSummary work={work} />
    </section>
  );
}

function WorkShelfCard({ work, allWorks, manuscripts, onOpen, onStartWriting, busy, onDeleteWork, onRemoveWork, onDeletionNotice, doorFor }: {
  work: LivingWork;
  /** Every Work the member has, as Home last read them. Whether the writing is STILL shared is derived from this on every render. */
  allWorks: readonly LivingWork[];
  manuscripts: readonly CurrentManuscript[];
  onOpen: (manuscriptId: string) => void;
  onStartWriting: (workId: string) => void;
  busy: boolean;
  /** Permanently deletes this Work and its one manuscript (WS-DELETE-01). Rejects with a member-facing message. */
  onDeleteWork: (workId: string, manuscriptId: string | null) => Promise<ActResult | void>;
  /** Removes this Work only, leaving its writing(s) where they are. Offered after a shared-writing refusal, and for a Work with several writings. */
  onRemoveWork: (workId: string) => Promise<ActResult | void>;
  /** The card is unmounted once the server has removed the Work, so a message the member must still see lives with the page, not here. */
  onDeletionNotice: (message: string, urgent?: boolean) => void;
  doorFor: (workId: string) => { readonly state: DoorState; readonly update: (patch: Partial<DoorState>) => void };
}) {
  const choices = manuscriptsForWork(work, manuscripts);
  const manuscript = choices.length === 1 ? choices[0] : null;
  const facts = workFacts(work, manuscripts);
  const title = work.title?.trim() || 'Untitled Work';
  const hasManuscriptExpression = work.expressions.some((expression) => expression.expressionType === 'manuscript');
  const del = useWorkDeleteDoor({ work, title, manuscripts, allWorks, ...doorFor(work.id), onDeleteWork, onRemoveWork, onDeletionNotice });
  const [producing, setProducing] = useState(false);
  // The server removed this Work. Until the list is re-read (or if that read fails) the card says so and offers no door.
  if (del.settled) {
    return (
      <article className="fr-home-workcard p4r1-home-workcard" data-removed style={{ display: 'block' }}>
        <p role="status">{del.settled}</p>
      </article>
    );
  }
  if (del.dialog) {
    return (
      <article
        className="fr-home-workcard p4r1-home-workcard"
        data-deleting-confirmation
        {...(del.dialogKind === 'remove-shared' ? { 'data-shared-writing': '' } : {})}
        {...(del.dialogKind === 'remove-many' ? { 'data-many-writings': '' } : {})}
        style={{ display: 'block' }}
      >
        {del.dialog}
      </article>
    );
  }
  /* Founder 2026-12-15: the library is a quiet list. Each Work is its name, the line that called it, and one plain fact;
     Open, Publish and Delete wait behind •••. No cards, no badges, no pictures. */
  const spark = work.purpose?.trim();
  return (
    <article className="fr-home-workcard p4r1-home-workcard p4r1-work-row">
      <div className="p4r1-work-row-main">
        <h3>
          {manuscript
            ? <button type="button" className="p4r1-work-row-title" onClick={() => onOpen(manuscript.id)}>{title}</button>
            : title}
        </h3>
        {spark ? <p className="p4r1-work-row-spark" data-spark>“{spark}”</p> : null}
        <p className="p4r1-work-row-meta">
          <span className="fr-home-kind" data-work-kind>{workKind(work)}</span>
          <span className="fr-home-dot"> · </span>
          <span className="fr-home-facts">{facts.extent}</span>
        </p>
        {producing && manuscript ? <P4R1ProducePanel manuscriptId={manuscript.id} onClose={() => setProducing(false)} /> : null}
      </div>
      <details className="p4r1-more" data-work-more>
        <summary aria-label={`More for ${title}`}><span aria-hidden="true">•••</span></summary>
        <div className="p4r1-more-body">
          {manuscript ? (
            <>
              <button type="button" className="fr-home-link" onClick={() => onOpen(manuscript.id)}>Open</button>
              <button type="button" className="fr-home-link" aria-expanded={producing} onClick={() => setProducing((v) => !v)}>Publish</button>
            </>
          ) : choices.length > 1 ? (
            <ManuscriptChooser
              manuscripts={choices}
              heading="Choose a manuscript"
              onChoose={onOpen}
            />
          ) : !hasManuscriptExpression ? (
            <div className="p4r1-home-shelf-start">
              <button
                type="button"
                className="fr-home-link"
                disabled={busy}
                onClick={() => onStartWriting(work.id)}
              >
                {busy ? 'Opening writing…' : 'Start writing'}
              </button>
              <span>Blank page. Materials stay where they are.</span>
            </div>
          ) : null}
          {del.door}
        </div>
      </details>
    </article>
  );
}

function WritingCard({ manuscript, works, onOpen, onMakeWork, onAddToWork, onAskDelete, deletion }: {
  manuscript: CurrentManuscript;
  works: readonly LivingWork[];
  onOpen: (id: string) => void;
  onMakeWork: (id: string, title: string | null) => void;
  onAddToWork: (manuscriptId: string, workId: string) => void;
  onAskDelete: (id: string) => void;
  deletion: { confirming: boolean; busy: boolean; error: string | null; onConfirm: () => void; onCancel: () => void };
}) {
  const [choosing, setChoosing] = useState(false);
  const extent = homeWritingExtent(manuscript);
  if (deletion.confirming) {
    const writingTitle = manuscript.title?.trim() || 'Untitled writing';
    const words = deleteConfirmCopy(writingDeleteKindFor(manuscript.id, works), writingTitle);
    return (
      <article className="fr-home-writing p4r1-home-writing" data-kind="writing" data-deleting-confirmation style={{ display: 'block' }}>
        <WritingDeleteConfirm
          title={writingTitle}
          question={words.question}
          body={words.body}
          busy={deletion.busy}
          error={deletion.error}
          onConfirm={deletion.onConfirm}
          onCancel={deletion.onCancel}
        />
      </article>
    );
  }
  return (
    <article className="fr-home-writing p4r1-home-writing" data-kind="writing">
      <span className="fr-home-page" aria-hidden="true">◇</span>
      <div className="fr-home-writing-body">
        <span className="fr-home-chip">Writing</span>
        <h3>{manuscript.title?.trim() || 'Untitled writing'}</h3>
        <p className="fr-home-facts">
          ~{wordsFromChars(extent).toLocaleString()} words
          {manuscript.lastMemberDraftActivityAt ? <> <span className="fr-home-dot">·</span> {fixedDate(manuscript.lastMemberDraftActivityAt)}</> : null}
        </p>
        <div className="fr-home-actions">
          <button type="button" className="fr-home-primary" onClick={() => onOpen(manuscript.id)}>Open writing</button>
          <button type="button" className="fr-home-quiet" onClick={() => onMakeWork(manuscript.id, manuscript.title)}>Make this a Work</button>
          {works.length > 0 ? (
            <button type="button" className="fr-home-quiet" onClick={() => setChoosing((v) => !v)}>Add to a Work</button>
          ) : null}
          <button type="button" className="fr-home-quiet p4r1-home-delete-open" onClick={() => onAskDelete(manuscript.id)}>Delete</button>
        </div>
        {choosing ? (
          <ul className="fr-home-chooser">
            {works.map((work) => (
              <li key={work.id}><button type="button" onClick={() => onAddToWork(manuscript.id, work.id)}>{work.title || 'Untitled Work'}</button></li>
            ))}
          </ul>
        ) : null}
      </div>
    </article>
  );
}

export interface P4R1HomeViewProps {
  appearance: Appearance;
  arrival: Arrival;
  works: readonly LivingWork[];
  manuscripts: readonly CurrentManuscript[];
  resumeActivity: SectionActivity | null;
  returnWork: LivingWork | null;
  returnActivity: SectionActivity | null;
  markedLines: readonly MarkedLine[];
  historyActs: readonly StudioAct[];
  busy: boolean;
  error: string | null;
  publishRequested: boolean;
  pendingMode: {
    mode: 'write' | 'develop' | 'review' | 'publish' | 'listen';
    manuscriptIds: readonly string[];
  } | null;
  onMode: (mode: 'home' | 'write' | 'develop' | 'review' | 'publish' | 'listen') => void;
  onChooseManuscript: (mode: 'write' | 'develop' | 'review' | 'publish' | 'listen', manuscriptId: string) => void;
  onBegin: (title: string) => void;
  onOpen: (manuscriptId: string, sectionId?: string) => void;
  onMakeWork: (manuscriptId: string, title: string | null) => void;
  onAddToWork: (manuscriptId: string, workId: string) => void;
  /** Permanently deletes one writing through the product's own erase (WS-DELETE-01). Rejects with a member-facing message. */
  onDeleteWriting: (manuscriptId: string) => Promise<ActResult | void>;
  /** Permanently deletes one Work with its manuscript through the same governed erase. */
  onDeleteWork: (workId: string, manuscriptId: string | null) => Promise<ActResult | void>;
  /** Removes one Work and keeps its writing, offered only when Delete was refused because another Work holds the same writing. */
  onRemoveWork: (workId: string) => Promise<ActResult | void>;
  onStartWriting: (workId: string) => void;
  /** JARVIS-WRITERS-STUDIO-INSPIRATION-OPENING-01: a first visit (no Works, no writing) opens on the Spark door. */
  inspirationDoor?: boolean;
  /** The writer chose where to begin from the door. `purpose` is exactly what sparkCommitPlan allowed, or null. */
  onDoorBegin?: (destination: 'write' | 'import', purpose: string | null, form?: string | null) => void;
  /** "I don't know yet — look around" WITH a held spark: the Work is begun so the spark has somewhere to live. */
  /** `fromOpening`: the words come from New Work's conversation (kept only in Ordinary, asked again by the server). */
  onDoorLookWithSpark?: (purpose: string, fromOpening?: boolean, form?: string | null) => void;
  /** Studio paths: the environment the member's own link chose (`?path=`), shown at the door instead of the Spark question. */
  studioPath?: StudioPath | null;
  /** The member's Begin on a path: their title, their confirmation of each recommended setting, and any spark they held. */
  onPathBegin?: (choice: { title: string; revisionsPausedConfirmed: boolean; purpose: string | null }) => void;
  /** A member with Works chose a program on Home ("Start a college essay"): open that program's door. */
  onStartPath?: (pathId: string) => void;
  /** The member set the program door aside ("Look around first"): back to Home, the door closed. */
  onLeavePath?: () => void;
  /** Q3: later new Works carry one optional line, "What's calling this one?". */
  onBeginWithSpark?: (title: string, spark: string) => void;
  /** New Work's conversation is done and the writer goes to the page; `null` when there is nothing to keep (Sanctuary). */
  onBeginFromConversation?: (choice: NewWorkBegin) => void;
  openingKeepFailed?: boolean;
  onImport: () => void;
  onSources: () => void;
}

export default function P4R1HomeView(props: P4R1HomeViewProps) {
  const [beginning, setBeginning] = useState(false);
  // The full History view lives inside Home, so Back is this view's own state: nothing Home was showing is reset.
  const [viewingHistory, setViewingHistory] = useState(false);
  const [title, setTitle] = useState('');
  // The Spark door is set aside by "I don't know yet" with nothing held: Home's ordinary threshold for this visit only.
  const [doorSetAside, setDoorSetAside] = useState(false);
  const [sparkLine, setSparkLine] = useState('');
  const beginNewWork = () => {
    if (sparkLine.trim() && props.onBeginWithSpark) props.onBeginWithSpark(title, sparkLine);
    else props.onBegin(title);
  };
  // Only one deletion question is ever open: a confirmation the author has lost track of has stopped confirming anything.
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  // What the page has to tell the member about a deletion, in the order it happened. A card that was removed is gone once the list
  // is re-read, so what it had to say lives here, and a LATER notice can never replace an earlier one the member has not dismissed
  // (a plain "was removed" must not erase an unacknowledged custody alert).
  // Every Work's delete/remove state, by Work id (see DoorState).
  const [doors, setDoors] = useState<Readonly<Record<string, DoorState>>>({});
  const doorFor = (workId: string) => ({
    state: doors[workId] ?? INITIAL_DOOR,
    update: (patch: Partial<DoorState>) => setDoors((current) => ({ ...current, [workId]: { ...(current[workId] ?? INITIAL_DOOR), ...patch } })),
  });
  // The stack is shared with History (which is a view inside Home), so a message raised there is still here when the member goes back.
  const noticeStack = useNoticeStack();
  const showNotice = noticeStack.notify;
  const deletionFor = (manuscriptId: string) => ({
    confirming: confirmingDelete === manuscriptId,
    busy: deletingId === manuscriptId,
    error: confirmingDelete === manuscriptId ? deleteError : null,
    onCancel: () => { if (!deletingId) { setConfirmingDelete(null); setDeleteError(null); } },
    onConfirm: async () => {
      if (deletingId) return;
      setDeletingId(manuscriptId);
      setDeleteError(null);
      const writing = props.manuscripts.find((m) => m.id === manuscriptId)?.title?.trim() || 'Untitled writing';
      try {
        const result = await props.onDeleteWriting(manuscriptId);
        setConfirmingDelete(null);
        if (result && !result.refreshed) showNotice(`“${writing}” was deleted. We could not reload Home, so reload this page to see what is current.`, false);
      } catch (err) {
        // The card this question lives in may be gone by now (the re-read the act ran removed the writing from the loose list, or
        // moved it into a Work), so anything the member must still hear goes to the page, not to a dialog that may no longer exist.
        if (err instanceof DeletionUnconfirmed) {
          setConfirmingDelete(null);
          showNotice(`“${writing}”: ${err.message}`);
          return;
        }
        if (err instanceof DeletionNotice || err instanceof DeletionSharedMaterial) {
          setConfirmingDelete(null);
          showNotice(`“${writing}”: ${err.message}`, false);
          return;
        }
        setDeleteError(err instanceof Error ? err.message : 'That writing could not be deleted just now. Nothing was removed. Please try again.');
      } finally {
        setDeletingId(null);
      }
    },
  });

  const claimed = useMemo(
    () => new Set(props.works.flatMap(manuscriptIdsOf)),
    [props.works],
  );
  const unclaimed = props.manuscripts.filter((m) => !claimed.has(m.id));
  // ONE element, rendered once at the top of whichever layout the page falls into (including the welcome screen a member lands on
  // after deleting their last Work). A custody message is an alert (announced at once); a plain confirmation is a status.
  const deleteNoticeEl = noticeStack.notices.length > 0 ? <NoticeList stack={noticeStack} /> : null;
  // The mode-bar chooser keeps the order it was given (declaration order), never recency.
  const pendingManuscripts = props.pendingMode
    ? manuscriptsInOrder(props.pendingMode.manuscriptIds, props.manuscripts)
    : [];

  // History stays a short, plain list on Home; the full record (up to the route's maximum, deletable where the writing is
  // still held) is one gesture away. The control is present even when the short list is empty, so a member is never left
  // without a way in.
  // Founder 2026-12-15: History is one quiet link (beside "Your other works" when there are others, at the foot otherwise).
  // The full record is a view inside Home, as before; the short inline list is gone from the opening.
  const historyLink = (
    <button type="button" className="fr-home-quiet p4r1-home-history-all p4r1-history-link" onClick={() => setViewingHistory(true)}>
      History
    </button>
  );
  const historySection = <section className="fr-home-region p4r1-home-history" aria-label="History">{historyLink}</section>;

  const creationControls = (
    <section className="p4r1-home-create" aria-label="Start or bring writing">
      {/* Founder 2026-12-15: three quiet doors in one row, each with its line mark. */}
      <h2 className="p4r1-visually-hidden">Start or bring a Work</h2>
      {!beginning ? (
        <div className="fr-home-actions p4r1-entries">
          <button type="button" className="p4r1-entry" onClick={() => setBeginning(true)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M13.5 6.5l4 4" /></svg>New Work
          </button>
          <button type="button" className="p4r1-entry" onClick={props.onImport}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11" /><path d="M7.5 10.5L12 15l4.5-4.5" /><path d="M5 19h14" /></svg>Import writing
          </button>
          <button type="button" className="p4r1-entry" onClick={props.onSources}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h10l4 4v12H5z" /><path d="M14 4v5h5" /><path d="M8 13h8M8 16.5h5" /></svg>Notes &amp; sources
          </button>
        </div>
      ) : (
        <div className="p4r1-home-begin-form">
          {/* Founder Q3 (2026-11-11): later new Works carry the opening question in one line. Leaving it empty is the skip. */}
          {props.onBeginWithSpark ? (
            <>
              <label htmlFor="p4r1-work-spark">{INSPIRATION_COPY.nextWorkQuestion} <span className="wsio-optional">Optional. Leave it empty to skip.</span></label>
              <div>
                <input id="p4r1-work-spark" autoFocus value={sparkLine} maxLength={MAX_SPARK_CHARS} onChange={(e) => setSparkLine(e.target.value)} />
              </div>
            </>
          ) : null}
          <label htmlFor="p4r1-work-title">Give the new Work a name, or leave it blank for now.</label>
          <div>
            <input id="p4r1-work-title" autoFocus={!props.onBeginWithSpark} value={title} onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !props.busy) beginNewWork(); if (e.key === 'Escape') setBeginning(false); }} />
            <button type="button" className="fr-home-primary" disabled={props.busy} onClick={beginNewWork}>
              {props.busy ? 'Beginning…' : 'Start writing'}
            </button>
            <button type="button" className="fr-home-quiet" onClick={() => setBeginning(false)}>Cancel</button>
          </div>
        </div>
      )}
      {props.error ? <p className="p4r1-error">{props.error}</p> : null}
      {props.pendingMode ? (
        <ManuscriptChooser
          manuscripts={pendingManuscripts}
          heading={
            props.pendingMode.mode === 'write'
              ? 'Choose a manuscript to write'
              : props.pendingMode.mode === 'develop'
                ? 'Choose a manuscript to develop'
                : props.pendingMode.mode === 'review'
                  ? 'Choose a manuscript to review'
                  : props.pendingMode.mode === 'publish'
                    ? 'Choose a manuscript to publish'
                    : 'Choose a manuscript to listen to'
          }
          onChoose={(id) => props.onChooseManuscript(props.pendingMode!.mode, id)}
        />
      ) : null}
    </section>
  );

  const unclaimedWriting = unclaimed.length > 0 ? (
    <section className="fr-home-region" aria-label="Writing not yet in a Work">
      <p className="fr-home-here">{HOME_COPY.writingHere}</p>
      <div className="fr-home-writing-list">
        {unclaimed.map((manuscript) => (
          <WritingCard key={manuscript.id} manuscript={manuscript} works={props.works}
            onOpen={(id) => props.onOpen(id)} onMakeWork={props.onMakeWork} onAddToWork={props.onAddToWork}
            onAskDelete={(id) => { setDeleteError(null); setConfirmingDelete(id); }} deletion={deletionFor(manuscript.id)} />
        ))}
      </div>
    </section>
  ) : null;

  let work: React.ReactNode;
  if (props.returnWork) {
    work = (
      <div className="fr-home fr-home-returning p4r1-home-dawn" data-home-return-work={props.returnWork.id}>
        <div className="fr-home-field" data-field="room">
          {deleteNoticeEl}
          <WorkAnchor
            key={props.returnWork.id}
            work={props.returnWork}
            manuscripts={props.manuscripts}
            activity={props.returnActivity}
            onOpen={props.onOpen}
            onStartWriting={props.onStartWriting}
            busy={props.busy}
            produceInitially={props.publishRequested}
            allWorks={props.works}
            onDeleteWork={props.onDeleteWork}
            onRemoveWork={props.onRemoveWork}
            onDeletionNotice={showNotice}
            doorFor={doorFor}
          />
          {unclaimedWriting}
          {creationControls}
          {/* Returning to one Work must never hide the writer's others: an
              import placed in another Work was saved yet invisible on Home. */}
          {props.works.some((item) => item.id !== props.returnWork!.id) ? (
            <section className="fr-home-region" aria-label="Your other Works" data-home-other-works>
              <div className="p4r1-library-head">
                <p className="fr-home-eyebrow">Your other works</p>
                {historyLink}
              </div>
              <div className="fr-home-shelf">
                {props.works.filter((item) => item.id !== props.returnWork!.id).map((item) => (
                  <WorkShelfCard
                    key={item.id}
                    work={item}
                    manuscripts={props.manuscripts}
                    onOpen={props.onOpen}
                    onStartWriting={props.onStartWriting}
                    onDeleteWork={props.onDeleteWork}
                    onRemoveWork={props.onRemoveWork}
                    onDeletionNotice={showNotice}
                    doorFor={doorFor}
                    allWorks={props.works}
                    busy={props.busy}
                  />
                ))}
              </div>
            </section>
          ) : null}
          {props.works.some((item) => item.id !== props.returnWork!.id) ? null : historySection}
        </div>
      </div>
    );
  } else if (props.arrival.kind === 'begin') {
    work = (
      <div className="fr-home fr-home-begin">
        <div className="fr-home-field" data-field="room">
          {deleteNoticeEl}
          <section className="fr-home-anchor fr-home-threshold" data-field="anchor">
            {/* S5: arriving here from the door's "I don't know yet — look around" is not a demand to decide. */}
            {doorSetAside
              ? <h1 className="fr-home-welcome" data-look-around>{LOOK_AROUND_COPY.heading}</h1>
              : <h1 className="fr-home-welcome">{HOME_COPY.beginWelcome}</h1>}
            {doorSetAside && props.inspirationDoor ? (
              <button type="button" className="wsio-link" data-look-around-back onClick={() => setDoorSetAside(false)}>
                {LOOK_AROUND_COPY.back}
              </button>
            ) : null}
            {!beginning ? (
              <div className="fr-home-actions">
                <button type="button" className="fr-home-primary" onClick={() => setBeginning(true)}>Start writing</button>
                <button type="button" className="fr-home-quiet" onClick={props.onImport}>Import writing</button>
                <button type="button" className="fr-home-quiet" onClick={props.onSources}>Notes &amp; sources</button>
              </div>
            ) : (
              <div className="p4r1-home-begin-form">
                <label htmlFor="p4r1-work-title">Give it a name, or leave it blank for now.</label>
                <div>
                  <input id="p4r1-work-title" autoFocus value={title} onChange={(e) => setTitle(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !props.busy) props.onBegin(title); if (e.key === 'Escape') setBeginning(false); }} />
                  <button type="button" className="fr-home-primary" disabled={props.busy} onClick={() => props.onBegin(title)}>
                    {props.busy ? 'Beginning…' : 'Start writing'}
                  </button>
                  <button type="button" className="fr-home-quiet" onClick={() => setBeginning(false)}>Cancel</button>
                </div>
              </div>
            )}
            <p className="fr-home-trust">{HOME_COPY.trust}</p>
            {props.error ? <p className="p4r1-error">{props.error}</p> : null}
          </section>
        </div>
      </div>
    );
  } else if (props.arrival.kind === 'continue' && props.arrival.resume) {
    work = (
      <div className="fr-home fr-home-returning p4r1-home-dawn">
        <div className="fr-home-field" data-field="room">
          {deleteNoticeEl}
          <WorkAnchor
            key={props.arrival.resume.id}
            work={props.arrival.resume}
            manuscripts={props.manuscripts}
            activity={props.resumeActivity}
            onOpen={props.onOpen}
            onStartWriting={props.onStartWriting}
            busy={props.busy}
            allWorks={props.works}
            onDeleteWork={props.onDeleteWork}
            onRemoveWork={props.onRemoveWork}
            onDeletionNotice={showNotice}
            doorFor={doorFor}
          />
          {unclaimedWriting}
          {creationControls}
          {props.arrival.alsoWritten.length > 0 ? (
            <section className="fr-home-region">
              <div className="p4r1-library-head">
                <p className="fr-home-eyebrow">Also written</p>
                {historyLink}
              </div>
              <div className="fr-home-shelf">
                {props.arrival.alsoWritten.map((item) => (
                  <WorkShelfCard
                    key={item.id}
                    work={item}
                    manuscripts={props.manuscripts}
                    onOpen={props.onOpen}
                    onStartWriting={props.onStartWriting}
                    onDeleteWork={props.onDeleteWork}
                    onRemoveWork={props.onRemoveWork}
                    onDeletionNotice={showNotice}
                    doorFor={doorFor}
                    allWorks={props.works}
                    busy={props.busy}
                  />
                ))}
              </div>
            </section>
          ) : null}
          {/* The rest of the writer's Works. arrivalFor() puts every Work beyond
              the three most recently written (and every Work with no authored
              writing yet, such as an import) in `shelf`; this layout rendered
              none of it, so a saved import was invisible on Home. */}
          {props.arrival.shelf.length > 0 ? (
            <section className="fr-home-region" aria-label="Your other Works" data-home-shelf>
              <div className="p4r1-library-head">
                <p className="fr-home-eyebrow">Your other works</p>
                {props.arrival.alsoWritten.length > 0 ? null : historyLink}
              </div>
              <div className="fr-home-shelf">
                {props.arrival.shelf.map((item) => (
                  <WorkShelfCard
                    key={item.id}
                    work={item}
                    manuscripts={props.manuscripts}
                    onOpen={props.onOpen}
                    onStartWriting={props.onStartWriting}
                    onDeleteWork={props.onDeleteWork}
                    onRemoveWork={props.onRemoveWork}
                    onDeletionNotice={showNotice}
                    doorFor={doorFor}
                    allWorks={props.works}
                    busy={props.busy}
                  />
                ))}
              </div>
            </section>
          ) : null}
          {props.arrival.alsoWritten.length > 0 || props.arrival.shelf.length > 0 ? null : historySection}
        </div>
      </div>
    );
  } else if (unclaimed.length > 0) {
    work = (
      <div className="fr-home fr-home-unclaimed">
        <div className="fr-home-field" data-field="room">
          {deleteNoticeEl}
          <p className="fr-home-here">{HOME_COPY.writingHere}</p>
          <div className="fr-home-writing-list">
            {unclaimed.map((manuscript) => (
              <WritingCard key={manuscript.id} manuscript={manuscript} works={props.works}
                onOpen={(id) => props.onOpen(id)} onMakeWork={props.onMakeWork} onAddToWork={props.onAddToWork}
            onAskDelete={(id) => { setDeleteError(null); setConfirmingDelete(id); }} deletion={deletionFor(manuscript.id)} />
            ))}
          </div>
          {creationControls}
          {props.works.length > 0 ? (
            <section className="fr-home-region">
              <p className="fr-home-eyebrow">Your Works</p>
              <div className="fr-home-shelf">
                {props.works.map((item) => (
                  <WorkShelfCard
                    key={item.id}
                    work={item}
                    manuscripts={props.manuscripts}
                    onOpen={props.onOpen}
                    onStartWriting={props.onStartWriting}
                    onDeleteWork={props.onDeleteWork}
                    onRemoveWork={props.onRemoveWork}
                    onDeletionNotice={showNotice}
                    doorFor={doorFor}
                    allWorks={props.works}
                    busy={props.busy}
                  />
                ))}
              </div>
            </section>
          ) : null}
          {historySection}
        </div>
      </div>
    );
  } else {
    work = (
      <div className="fr-home fr-home-many p4r1-home-dawn">
        <div className="fr-home-field" data-field="room">
          {deleteNoticeEl}
          {/* Several Works and none with a place to return to: the same first light, a welcome without choosing for the writer. */}
          <section className="p4r1-dawn" data-dawn-many>
            <header className="p4r1-dawn-welcome">
              <h1 className="fr-home-greeting">Welcome back</h1>
              <p className="fr-home-place">Choose a Work to continue.</p>
            </header>
          </section>
          <section className="fr-home-region">
            <div className="p4r1-library-head">
              <p className="fr-home-eyebrow">Your works</p>
              {historyLink}
            </div>
            <div className="fr-home-shelf fr-home-shelf-4">
              {props.works.map((item) => (
                <WorkShelfCard
                  key={item.id}
                  work={item}
                  manuscripts={props.manuscripts}
                  onOpen={props.onOpen}
                  onStartWriting={props.onStartWriting}
                  onDeleteWork={props.onDeleteWork}
                  onRemoveWork={props.onRemoveWork}
                  onDeletionNotice={showNotice}
                  doorFor={doorFor}
                  allWorks={props.works}
                  busy={props.busy}
                />
              ))}
            </div>
          </section>
          {creationControls}
        </div>
      </div>
    );
  }

  /* Founder ruling 2026-12-14 (supersedes Q3 of 2026-11-11; build design §6.1): New Work is a creative encounter with MAIA, not a one-line form. A writer who already
     has Works meets the same conversation as the first-visit door (StudioInspirationOpening): one question at a time, no
     question limit, and nothing opens Write until the writer chooses to. "Just let me write" stays the skip. When they
     are ready they go straight to the page, and in Ordinary the whole conversation stays with the Work and opens beside it
     (founder 2026-12-14, build design §6.2). Back to Home leaves with nothing created. */
  if (beginning && props.arrival.kind !== 'begin' && !props.studioPath) {
    return (
      <Shell mode="home" appearance={props.appearance} geometry={HOME_GEOMETRY} memberInitial="" threshold
        work={
          <div data-new-work-conversation>
            <StudioInspirationOpening
              busy={props.busy}
              error={props.error}
              keepFailed={props.openingKeepFailed}
              onReady={(choice) => {
                // "I don't know yet": as on the first-visit door, only a spark gives the Work somewhere to live; nothing else is kept.
                if (choice.destination === 'look') {
                  if (choice.spark !== null && props.onDoorLookWithSpark) props.onDoorLookWithSpark(choice.spark, true, choice.form ?? null);
                  setBeginning(false);
                } else if (props.onBeginFromConversation) props.onBeginFromConversation(choice);
                else if (choice.destination === 'write') props.onBegin('');
                else props.onImport();
              }}
              onLeave={() => setBeginning(false)}
              onJustWrite={() => props.onBegin('')}
              onHavePages={props.onImport}
            />
          </div>
        }
      />
    );
  }

  /* A program door for a member who already has Works (their own link, or "Start a college essay" on Home). The first-visit
     door below already covers a member with nothing yet. Every Begin creates a NEW Work; existing Works are untouched. */
  if (props.studioPath && props.onPathBegin && !props.inspirationDoor) {
    return (
      <Shell
        mode="home"
        appearance={props.appearance}
        geometry={HOME_GEOMETRY}
        memberInitial=""
        threshold
        work={
          <StudioInspirationOpening
            busy={props.busy}
            error={props.error}
            onBegin={(_destination, purpose) => {
              // "Look around first": a spark the writer chose to hold is never dropped (the same rule as the first-visit door).
              if (purpose !== null && props.onDoorLookWithSpark) props.onDoorLookWithSpark(purpose);
              else props.onLeavePath?.();
            }}
            onJustWrite={() => props.onBegin('')}
            onHavePages={props.onImport}
            studioPath={props.studioPath}
            onPathBegin={props.onPathBegin}
          />
        }
      />
    );
  }

  if (props.inspirationDoor && !doorSetAside && props.arrival.kind === 'begin' && props.onDoorBegin) {
    const onDoorBegin = props.onDoorBegin;
    return (
      <Shell
        mode="home"
        appearance={props.appearance}
        geometry={HOME_GEOMETRY}
        memberInitial=""
        threshold
        work={
          <StudioInspirationOpening
            busy={props.busy}
            error={props.error}
            onBegin={(destination, purpose, form) => {
              if (destination !== 'look') onDoorBegin(destination, purpose, form ?? null);
              else if (purpose !== null && props.onDoorLookWithSpark) props.onDoorLookWithSpark(purpose, false, form ?? null);
              else setDoorSetAside(true);
            }}
            onJustWrite={() => props.onBegin('')}
            onHavePages={props.onImport}
            studioPath={props.studioPath ?? null}
            onPathBegin={props.onPathBegin}
          />
        }
      />
    );
  }

  if (viewingHistory) {
    return (
      <Shell
        mode="home"
        appearance={props.appearance}
        geometry={HOME_GEOMETRY}
        memberInitial=""
        onSelectMode={(mode) => { if (mode === 'home') setViewingHistory(false); else props.onMode(mode); }}
        work={
          <P4R1HistoryContainer
            manuscripts={props.manuscripts}
            works={props.works}
            onOpen={(id) => props.onOpen(id)}
            onDeleteWriting={props.onDeleteWriting}
            noticeStack={noticeStack}
            onBack={() => setViewingHistory(false)}
          />
        }
      />
    );
  }

  return (
    <Shell
      mode="home"
      appearance={props.appearance}
      geometry={HOME_GEOMETRY}
      memberInitial=""
      onSelectMode={props.onMode}
      work={work}
    />
  );
}

function ManuscriptChooser({
  manuscripts,
  heading = 'Choose a manuscript',
  onChoose,
}: {
  manuscripts: readonly CurrentManuscript[];
  heading?: string;
  onChoose: (manuscriptId: string) => void;
}) {
  if (manuscripts.length < 2) return null;

  return (
    <div className="mt-4" data-manuscript-choice="">
      <p className="text-[13px] opacity-55 mb-2">{heading}</p>
      <ul className="grid gap-2 max-w-xl" aria-label={heading}>
        {manuscripts.map((manuscript) => (
          <li key={manuscript.id}>
            <button
              type="button"
              onClick={() => onChoose(manuscript.id)}
              className="block w-full text-left px-4 py-3 border border-current rounded-[2px] opacity-75 hover:opacity-100 transition-opacity"
            >
              {manuscript.title?.trim() || 'Untitled manuscript'}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
