'use client';

import { conversationIsAbout } from '@/lib/writersStudio/conversationPassage';
import { TRY_EXAMPLE_WORDS } from '@/lib/writersStudio/exampleOrigin';
import type { ExampleOriginRef } from '@/lib/writersStudio/exampleOrigin';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { apiFetch, getValidMemberId } from '@/lib/http/apiBase';
import { MaiaNotYetNote } from './MaiaQuestionsOnlyCopy';
import { studioPathById, unheadedPlaceName } from '@/lib/writersStudio/studioPaths';
import { Shell } from '@/app/writers-studio/full-redesign/Shell';
import { capturePagePlace, restorePagePlace, type PagePlace } from '@/lib/writersStudio/pageReturn';
import { bookmarkRestorePlan, caretOffsetsIn, loadLivingBookmark, placeCaretIn, saveLivingBookmark } from '@/lib/writersStudio/livingBookmark';
import { WriteManuscriptRail, WriteRoom, isWriteRoomReadbackCurrent, type WriteBlock, type WriteRoomReadback } from '@/app/writers-studio/full-redesign/WriteRoom';
import { WRITE_COPY } from '@/app/writers-studio/full-redesign/fixtures';
import { WRITE_GEOMETRY, appearanceVars } from '@/app/writers-studio/full-redesign/tokens';
import { EditorialLetterPanel, type PassIssueTarget } from './EditorialLetterPanel';
import { CoverageLine, sessionReadFor, type PageReadReceipt, type SessionRead } from './CoverageLine';
import { CONTINUING_THREAD_EXPLAINER, CONTINUING_THREAD_HEADLINE } from '@/lib/writersStudio/continuingThreadCopy';

export const UNDO_RESTORED_MESSAGES = {
  complete: 'Undone. Your own wording is back.',
  /* ⛔ Says only what Undo guarantees. The conversation could not be re-read, so whether an earlier accepted edit or the
     writer's own wording is what came back is not known here (review 2026-12-02). */
  historyPending: 'Undone. The page reads as it did before that edit, but I couldn’t refresh our conversation just now.',
  /* An earlier accepted edit is involved but is not what can be claimed: said plainly, with no promise of a further Undo. */
  steppedBack: 'Undone. The page reads as it did before that edit.',
  /* Undo steps back one accepted edit at a time (founder ruling 2026-12-02). When an earlier accepted edit is what
     came back, the page does not yet read the writer's own wording, and is not said to. */
  earlierEdit: 'Undone. The edit you accepted before this one is back. Undo again to step back further.',
} as const;

export function undoMessageForVisibleDraft(
  message: string | null,
  readback: WriteRoomReadback | null,
  sectionId: string | null,
  body: string,
): string | null {
  const claimsRestoration = message === UNDO_RESTORED_MESSAGES.complete
    || message === UNDO_RESTORED_MESSAGES.historyPending
    || message === UNDO_RESTORED_MESSAGES.earlierEdit
    || message === UNDO_RESTORED_MESSAGES.steppedBack;
  return claimsRestoration && !isWriteRoomReadbackCurrent(readback, sectionId, body)
    ? 'The words on this page have not been confirmed against the saved draft. Your current writing remains visible.'
    : message;
}

const WRITE_RELATIONAL_GEOMETRY = {
  ...WRITE_GEOMETRY,
  padRight: 9,
  maiaWidth: 360,
  maiaFloor: 300,
  gapRight: 13,
};
import { projectPc3LiveWrite } from '@/app/writers-studio/full-redesign/liveWriteAdapter';
import WorkConversation from '@/app/writers-studio/canvas/WorkConversation';
import { BEGINNING_WORDS } from '@/lib/writersStudio/beginningTurn';
import type { KeepWordsResult } from '@/lib/writersStudio/keepWords';
import { threadsOn, threadsOnLivingWorkAsk } from '@/lib/writersStudio/askClient';
import { priorConversationLabel, priorConversationOffer, type PriorConversationOffer } from '@/lib/writersStudio/priorConversation';
import { WholeManuscriptSurface, type WholeManuscriptSurfaceHandle } from '@/app/writers-studio/canvas/WholeManuscriptSurface';
import { requestConversationDeparture } from '@/lib/writersStudio/conversationDeparture';
import RevisionDesk, { type CarryChooserPresentation, type MemberRevisionDraft } from '@/app/writers-studio/insight/RevisionDesk';
import InsightReadings from '@/app/writers-studio/insight/InsightReadings';
import type { LivingWork } from '@/app/writers-studio/useLivingWorks';
import type { SectionWriting } from '@/lib/writersStudio/useSectionWriting';
import { chapterSpanFor, type RebuildSection } from '@/lib/writersStudio/rebuild/model';
import { typesetManuscriptBody } from '@/app/writers-studio/full-redesign/manuscriptTypesetting';
import { passagePlaceLabel } from '@/lib/writersStudio/passagePlace';
import { locateUniquePassage, type AdoptionWireOutcome, type RebuildEditorialRelationship, type RebuildEditorialThread } from '@/lib/writersStudio/rebuild/editorialCollaboration';
import ObservationManuscriptLayer from './ObservationManuscriptLayer';
import RevisionManuscriptLayer, { type RevisionEdit } from './RevisionManuscriptLayer';
import EditorialDancePanel, { type PassageAct } from './EditorialDancePanel';
import NotebookTalkLine from './NotebookTalkLine';
import { placeNow, plainRequest, tellable, wordsAt, wordsFromEditor, type PickedWords } from './notebookSelection';
import IsolatedEditorialRoom from './IsolatedEditorialRoom';
import P4R1FocusMaterials from './P4R1FocusMaterials';
import P4R1BlankWritingArrival from './P4R1BlankWritingArrival';
import StudioFirstPageMaia from './StudioFirstPageMaia';
import { firstPageEligible, letterOfferVisible } from '@/lib/writersStudio/inspirationOpening';
import { whatNextInWrite, WHAT_NEXT_LABEL, WHAT_NEXT_ASK_LABEL, WHAT_NEXT_CLOSE_LABEL } from '@/lib/writersStudio/whatNext';
import CraftsmansTableR1 from './CraftsmansTableR1';
import CraftFocusToolsR1 from './CraftFocusToolsR1';
import MaiaCraftCompanionR1, { type MaiaCraftComposerPort, type MaiaCraftComposerSnapshot } from './MaiaCraftCompanionR1';
import { adjacentCraftTarget, craftParagraphLabel, craftTargetKey, paragraphTargets, targetStillMatches, type CraftFocusTarget, type CraftTablePort, type CraftTableSnapshot } from '@/lib/writersStudio/craftFocusR1';
import { craftMaiaDialogueTurn, type CraftSendOptions } from '@/lib/writersStudio/craftDialogueR1';
import { assessCraftNavigation, craftNavigationRefusal } from '@/lib/writersStudio/craftNavigationGuardR1';
import { composeSelected, editorialSegments } from '@/lib/writersStudio/editorialDiff';
import type { CanvasInsight } from '@/lib/writersStudio/insightCanvas';
import type { EditorialDepth } from '@/lib/writersStudio/editorialDepth';
import type { EditorialLatitude } from '@/lib/manuscript/editorialScope/contract';
import type { CurrentPostureRead } from '@/lib/sanctuary/currentClientPosture';
import type { Appearance } from '@/app/writers-studio/full-redesign/types';
import { focusPassageShown } from '@/lib/writersStudio/heldPassageContinuity';
import { lastSpokeLabel, RETURN_OFFER_HEADING, RETURN_OFFER_OPEN, type EarlierConversation, type ReturnOffer } from '@/lib/writersStudio/earlierConversations';
import { resolveEditorialReturnBinding, type A2RelationshipSummary, type EligibleCarrySource } from '@/lib/writersStudio/rebuild/relationshipOrchestration';
import type { CraftWorkingSaveDraft } from '@/lib/writersStudio/craftSaveContractR1';
import { teachingQuestion, type TeachingAnchor } from '@/lib/writersStudio/teachingTurn';
import type { TurnShape } from '@/lib/writersStudio/conversationTurn';
import { passageActQuestion, type PassageAct as PassageActId } from '@/lib/writersStudio/passageActs';
import type { ArrivalOriginRef } from '@/lib/writersStudio/arrivalOrigin';
import { pausedSendOptions } from '@/lib/writersStudio/revisionPause';
import type { StudioActionId } from '@/lib/writersStudio/studioActions';
import StudioStageCard from './StudioStageCard';

export type Pc3HeldPassage = {
  draftSectionId: string;
  start: number;
  end: number;
  text: string;
  revisionNumber: number;
};

export type P4R1Pc3WriteEditViewProps = {
  context: {
    manuscriptId: string;
    title: string | null;
    version: number;
    /** the current draft's revision number (the one MAIA's readings are frozen against); null/absent = not established */
    draftRevision?: number | null;
    sections: RebuildSection[];
  };
  /** the writer chose "Show me options" on a place in MAIA's letter: open the passage desk on those exact, verified words */
  onOpenPassIssue?: (target: PassIssueTarget) => void;
  /** "Show me where" on a place in the letter: hold and mark its words in the centre */
  onShowPassIssue?: (target: PassIssueTarget) => void;
  /** "Talk about it" on a place in the letter: the centre desk opens on its words; nothing is asked of MAIA until the writer writes */
  onTalkPassIssue?: (target: PassIssueTarget) => void;
  writing: SectionWriting;
  work: LivingWork | null;
  appearance: Appearance;
  pathname: string;
  initialSearch: string;
  initial: string;

  focusId: string | null;
  /** Unit 3: the return chose this chapter from the saved place, with no hand-off; put the writer back where they were in it */
  livingBookmarkReturn?: { sectionId: string; nonce: number } | null;
  held: Pc3HeldPassage | null;
  onFocusSection: (id: string) => void;
  onHoldPassage: (section: RebuildSection, start: number, end: number, text: string) => void;
  onMode: (mode: 'home' | 'write' | 'develop' | 'review' | 'publish' | 'listen') => void;

  workspaceOpen: boolean;
  carriedInsight: CanvasInsight | null;
  carriedInsightReturnMode: 'develop' | 'review' | null;
  attentionReturnItemId: string | null;
  lineageReturnChapterId: string | null;
  lineageReturnCandidateId: string | null;
  workspaceInsight: { readingId: string; key: string } | null;
  editorialThread: RebuildEditorialThread | null;
  /** The Living Work, so the passage room can offer to keep a correction (#2358 route). */
  livingWorkId?: string | null;
  /** Conversation Stage: the conversation still holding an undoable edit after Use this. */
  earlierEditorialThread?: RebuildEditorialThread | null;
  relationshipChoices: readonly RebuildEditorialRelationship[];
  /** Several of this Work's conversations on the passage; the writer chooses (2026-11-05). */
  conversationChoices?: readonly RebuildEditorialThread[];
  onChooseConversation?: (threadId: string) => void;
  onStartNewFromChoice?: () => void;
  maiaRelationship: A2RelationshipSummary | null;
  maiaRelationshipChoices: readonly A2RelationshipSummary[];
  maiaRelationshipPhase: 'idle' | 'loading' | 'ready' | 'unavailable';
  maiaRelationshipBusy: boolean;
  maiaRelationshipMessage: string | null;
  carrySourceAvailable: boolean;
  carryChooser: CarryChooserPresentation;
  selectedCarrySource: EligibleCarrySource | null;
  suggestedVersion: RebuildEditorialThread['versions'][number] | null;
  appliedVersionId: string | null;
  editorialDraft: string;
  editorialDepth: EditorialDepth;
  editLatitude: EditorialLatitude;
  mayRemoveParagraphs: boolean;
  mayProposeImmediately: boolean;
  voiceNotice: string | null;
  sessionPosture: CurrentPostureRead;
  onChooseSessionPosture: (sanctuary: boolean) => void;
  editorialBusy: boolean;
  adoptionBusy: boolean;
  memberVersionBusy: boolean;
  editorialFailure: string | null;
  /** A plan-step hand-off that was refused, said where the writer is. */
  planHandoffNotice?: string | null;
  onDismissPlanHandoffNotice?: () => void;
  editorialNotice: string | null;
  adoptionOutcome: AdoptionWireOutcome | null;
  undoMessage: string | null;
  lastMaiaEditorialTurn: RebuildEditorialThread['turns'][number] | null;
  onOpenWorkspace: (insight?: { readingId: string; key: string }) => void;
  onDismissCarriedInsight: () => void;
  onCloseWorkspace: () => void;
  onReturnToStartingPassage: () => void;
  canReturnToStartingPassage: boolean;
  onDepth: (depth: EditorialDepth) => void;
  onInstruction: (text: string) => void;
  /** Keep my words: put the writer's own message onto the page they are on, through the writing queue. */
  onKeepWords?: (text: string) => Promise<KeepWordsResult> | KeepWordsResult;
  onSendEditorial: (text?: string, options?: {
    proposalPolicy?: 'allow' | 'reply_only';
    proposalRequested?: boolean;
    /** Safe local presentation only; never a durable author turn or permission. */
    displayText?: string;
    /** The teaching button pressed (F1). The server owns the answer's shape. */
    teachingAnchor?: TeachingAnchor;
    /** The free Ask box (Design 3C); the server owns the answer's shape. */
    turnShape?: TurnShape;
    /** The card pressed (conversation-first Focus, step 1); the server owns its instruction. */
    passageAct?: PassageActId;
    /** Where the writer arrived from (F1): identities only; the server loads the observation. */
    origin?: ArrivalOriginRef;
    /** "Try this on my page" (founder 2026-11-24): MAIA's own earlier example, by reference; the server loads it. */
    exampleOrigin?: ExampleOriginRef;
  }) => void | Promise<boolean>;
  /** Retire pending visible editorial result after an author STOP. */
  onStopEditorial: () => void;
  /** R2 "MAIA opens": ask MAIA to speak first in a new conversation. The controller owns the laws. */
  onOpenWithMaia?: () => void | Promise<boolean>;
  openingFailure?: string | null;
  onSelectVersion: (id: string) => void;
  onApply: () => void;
  onUndo?: () => void;
  onSaveMember: (draft: MemberRevisionDraft) => Promise<boolean>;
  /** Step 3: "Use this" saves MAIA's wording as the writer's version and applies it. */
  onUseVersion?: (draft: MemberRevisionDraft) => Promise<boolean>;
  /** Step 3: the writer's just-sent words while MAIA answers (display only). */
  pendingEditorialText?: string | null;
  onSaveWorking: (draft: CraftWorkingSaveDraft) => Promise<boolean>;
  onKeep: () => void;
  onLatitude: (v: EditorialLatitude) => void;
  onMayRemoveParagraphs: (v: boolean) => void;
  onMayProposeImmediately: (v: boolean) => void;
  onReviseInsight: NonNullable<Parameters<typeof InsightReadings>[0]['onRevise']>;
  onChoosePassage: NonNullable<Parameters<typeof InsightReadings>[0]['onChoosePassage']>;
  onStartFreshConversation?: () => void;
  /** This chapter's earlier conversations whose words are no longer on the page (`earlierConversations.ts`). */
  earlierConversations?: readonly EarlierConversation[];
  onReopenEarlierConversation?: (threadId: string) => void;
  /** Unit 2: MAIA's last conversation in a returned chapter, offered; opened only by the writer's click. */
  returnOffer?: ReturnOffer | null;
  /** The conversation on the stage is one of those, reopened by the writer: readable, nothing applicable. */
  reopenedEarlier?: boolean;
  /** Design 1B: open a Develop place for this Work (navigation only). */
  onStudioPlace?: (place: 'develop-overview' | 'editorial-pass') => void;
  onChooseRelationship: (threadId: string) => void;
  onBeginMaiaRelationship: () => void;
  onChooseMaiaRelationship: (relationshipId: string) => void;
  onLeaveMaiaRelationship: () => void;
  onOpenCarryChooser: () => void;
  onCloseCarryChooser: () => void;
  onSelectCarrySource: (source: EligibleCarrySource) => void;
  onRemoveCarrySource: () => void;
};

/* The words MAIA is being asked about stay marked on the page while the writer types to her (the browser drops its own selection
   then). A painted mark only: the page's text and markup are untouched. */
function markWords(range: Range | null): void {
  const registry = typeof CSS === 'undefined' ? undefined
    : (CSS as unknown as { highlights?: { set(name: string, value: unknown): void; delete(name: string): void } }).highlights;
  const Mark = typeof window === 'undefined' ? undefined
    : (window as unknown as { Highlight?: new (range: Range) => unknown }).Highlight;
  if (!registry || !Mark) return;
  if (range) registry.set('maia-words', new Mark(range)); else registry.delete('maia-words');
}


type PageSelection = {
  sectionId: string;
  rect: DOMRect;
  range: Range | null;
  locate: (body: string) => { start: number; end: number; text: string } | null;
};

function selectionInPc3Editor(): PageSelection | null {
  if (typeof window === 'undefined') return null;

  /* Whole-chapter Edit uses virtualized textareas rather than the legacy
     data-write-editor surface. Text-control selections do not appear in
     window.getSelection(), so read the active textarea directly and preserve
     its owning section id from the always-mounted manuscript shell. */
  const active = document.activeElement;
  if (active instanceof HTMLTextAreaElement) {
    const shell = active.closest<HTMLElement>('[data-whole-manuscript-section]');
    const sectionId = shell?.dataset.wholeManuscriptSection;
    const { selectionStart: start, selectionEnd: end, value } = active;
    if (sectionId && value.slice(start, end).trim()) {
      return {
        sectionId, rect: active.getBoundingClientRect(), range: null,
        locate: (body) => {
          if (body === value) return wordsAt(body, start, end);
          const text = value.slice(start, end).trim();
          const only = locateUniquePassage(body, text);
          return only ? { start: only.start, end: only.end, text } : null;
        },
      };
    }
  }

  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0).cloneRange();
  const start = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
  const end = range.endContainer instanceof Element ? range.endContainer : range.endContainer.parentElement;
  const editor = start?.closest<HTMLElement>('[data-write-editor]');
  if (!editor || !end || !editor.contains(end)) return null;
  const sectionId = editor.dataset.sectionId;
  if (!sectionId || !range.toString().trim()) return null;
  return { sectionId, range, rect: range.getBoundingClientRect(), locate: (body) => wordsFromEditor(editor, range, body) };
}

const PRIVATE_PASSAGE_NOTICE = 'This session is private, so nothing about these words was sent. Turn private off in the ••• menu when you’d like to talk about them.';

const pageOf = (range: Range): HTMLElement | null => {
  const at = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
  return at?.closest<HTMLElement>('.fr-write-scroll') ?? null;
};

/* "Ask MAIA" stands in the margin beside the marked words, so it covers none of them. Where there is no margin it stands just
   below them (a phone's own menu stands above). It goes when the words have scrolled off the page. */
function askPlace(rect: DOMRect, range: Range): { left: number; top: number } | null {
  if (rect.bottom < 40 || rect.top > window.innerHeight - 40) return null;
  const page = pageOf(range)?.getBoundingClientRect();
  if (page && page.height > 0 && (rect.bottom < page.top + 8 || rect.bottom > page.bottom - 8)) return null;
  const at = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
  const text = at?.closest<HTMLElement>('[data-write-editor]')?.getBoundingClientRect();
  if (text && text.width > 0 && text.right + 148 < (page?.right ?? window.innerWidth)) {
    return { left: Math.round(text.right + 20), top: Math.round(Math.max(60, Math.min(rect.bottom - 40, window.innerHeight - 140))) };
  }
  return {
    left: Math.round(Math.max(12, Math.min(rect.left + rect.width / 2 - 54, window.innerWidth - 120))),
    top: Math.round(Math.max(60, Math.min(rect.bottom + 10, window.innerHeight - 140))),
  };
}

/* The page stays where it is unless the conversation has come up over the very words it is about; then it moves just enough. */
function keepWordsInView(range: Range | null): void {
  const page = range ? pageOf(range) : null;
  if (!range || !page) return;
  const words = range.getBoundingClientRect();
  const seen = page.getBoundingClientRect();
  if (words.height <= 0 || seen.height <= 0) return;
  if (words.bottom > seen.bottom - 16) page.scrollTop += Math.min(words.bottom - seen.bottom + 24, Math.max(0, words.top - seen.top - 24));
}

function cleanProseBlockText(block: WriteBlock): string {
  const text = block.text.trim();
  const wrapped = /^(\*|_)([\s\S]+)\1$/.exec(text);
  return wrapped ? wrapped[2]!.trim() : text;
}

function ChapterProseSurface({ sections, activeId, bodyOf, onEdit }: {
  sections: readonly RebuildSection[];
  activeId: string | null;
  bodyOf: (sectionId: string) => string;
  onEdit: (sectionId: string) => void;
}) {
  const root = sections[0] ?? null;
  if (!root) return null;
  return (
    <div className="p4r1-prose-view" data-prose-view>
      <article className="p4r1-prose-page">
        <h1>{root.heading?.trim() || 'Untitled chapter'}</h1>
        {sections.map((section, index) => {
          const blocks = typesetManuscriptBody(bodyOf(section.draftSectionId));
          const Heading = section.headingDepth === 2 ? 'h2' : 'h3';
          return (
            <section key={section.draftSectionId} className="p4r1-prose-section" data-current={section.draftSectionId === activeId ? 'true' : undefined}>
              {index > 0 && section.heading?.trim() ? <Heading>{section.heading.trim()}</Heading> : null}
              {blocks.map((block, blockIndex) => {
                if (block.kind === 'folio') return null;
                const text = cleanProseBlockText(block);
                if (block.kind === 'epigraph') return <blockquote key={blockIndex}>{text}</blockquote>;
                if (block.kind === 'subhead') return <h3 key={blockIndex}>{text}</h3>;
                if (block.kind === 'list') return <p key={blockIndex} className="p4r1-prose-list">{text}</p>;
                return <p key={blockIndex}>{text}</p>;
              })}
              <button type="button" className="p4r1-prose-edit" onClick={() => onEdit(section.draftSectionId)}>Edit this section</button>
            </section>
          );
        })}
      </article>
    </div>
  );
}

export function P4R1Pc3WriteEditView(props: P4R1Pc3WriteEditViewProps) {
  const [canvas, setCanvas] = useState(false);
  const [writeReadback, setWriteReadback] = useState<WriteRoomReadback | null>(null);
  const onWriteReadback = useCallback((next: WriteRoomReadback) => {
    setWriteReadback((previous) => previous?.sectionId === next.sectionId
      && previous.requestedBody === next.requestedBody && previous.visibleBody === next.visibleBody
      && previous.state === next.state ? previous : next);
  }, []);
  const workConversationScope = JSON.stringify([props.work?.id ?? null, props.context.manuscriptId]);
  /* A stage note the writer chose to show MAIA opens a fresh conversation if the Work already has several (live walk 2026-11-16). */
  const [stageNoteStarter, setStageNoteStarter] = useState<string | null>(null);
  const [workConversationState, setWorkConversationState] = useState(() => ({
    scope: workConversationScope, open: false, starter: '',
  }));
  // Scope is checked during render: a new Work must never receive even one
  // frame of the previous Work's starter or open conversation state.
  const workConversationOpen = workConversationState.scope === workConversationScope && workConversationState.open;
  const workConversationStarter = workConversationState.scope === workConversationScope ? workConversationState.starter : '';
  const setWorkConversationOpen = (open: boolean) => setWorkConversationState(previous => ({
    scope: workConversationScope, open,
    starter: previous.scope === workConversationScope ? previous.starter : '',
  }));
  const setWorkConversationStarter = (starter: string) => setWorkConversationState(previous => ({
    scope: workConversationScope,
    open: previous.scope === workConversationScope && previous.open, starter,
  }));
  useEffect(() => {
    setWorkConversationState(previous => previous.scope === workConversationScope
      ? previous : { scope: workConversationScope, open: false, starter: '' });
  }, [workConversationScope]);
  const [maiaRelationshipChooserOpen, setMaiaRelationshipChooserOpen] = useState(false);
  /* "See options" belongs to ONE Work: opened for Work A, it is closed on first entry to Work B (review 2026-11-16). */
  const [relationshipOptionsWorkId, setRelationshipOptionsWorkId] = useState<string | null>(null);
  const [blankArrivalDismissed, setBlankArrivalDismissed] = useState(false);
  const [selectedRevisionEdits, setSelectedRevisionEdits] = useState<ReadonlySet<number>>(new Set());
  /* THE NOTEBOOK (founder 2026-12-14). The page opens as the Work, the chapter and the words. One thing at a time may stand beside
     it, and only when the writer asks: the conversation about some words, the conversation about the Work, or everything else
     MAIA offers ("guide": her letter, what she has read, the stage card, the relationship). */
  const [companion, setCompanion] = useState<'passage' | 'work' | 'guide' | null>(null);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [picked, setPicked] = useState<PickedWords | null>(null);
  const [askAt, setAskAt] = useState<{ left: number; top: number } | null>(null);
  const [lineFocus, setLineFocus] = useState(0);
  const [talkQueue, setTalkQueue] = useState<{ words: string; on: PickedWords | 'passage' | 'work'; place: string } | null>(null);
  const [talkAsked, setTalkAsked] = useState<{ n: number; words: string; intent?: 'find-a-beginning' } | null>(null);
  const [talkReturned, setTalkReturned] = useState<{ n: number; words: string } | null>(null);
  const [workTalkBusy, setWorkTalkBusy] = useState(false);
  const [betaDoors, setBetaDoors] = useState<{ journey: boolean; feedback: boolean }>({ journey: false, feedback: false });
  const talkCount = useRef(0);
  const lastPassageWords = useRef<string | null>(null);
  const [passageNotice, setPassageNotice] = useState<string | null>(null);
  const [requestedPassageAct, setRequestedPassageAct] = useState<(PassageAct & { key: number }) | null>(null);
  const [isolatedEditorial, setIsolatedEditorial] = useState(false);
  /* Unit 2: the conversation the writer chose to open from the return offer. Once it is bound, its room opens: the
     writer sees it, with nothing sent (walk 2026-12-06: it was bound and nothing showed). Cleared on a chapter change. */
  const [openingOffered, setOpeningOffered] = useState<string | null>(null);
  // Craftsman's Table is entered only by an author's explicit passage action.
  // Default Write and its already-authorized editorial room remain unchanged.
  const [craftOpen, setCraftOpen] = useState(false);
  // Step 5b: which held passage has MAIA's revisions paused (per passage, presentation only).
  const [pausedPassageKey, setPausedPassageKey] = useState<string | null>(null);
  // Presentation custody is scoped to the Work/manuscript in which the
  // writer explicitly opened Craft. It is NOT a substitute for server auth.
  const [craftOwnerScope, setCraftOwnerScope] = useState<string | null>(null);
  const currentCraftScope = props.work?.id && props.context.manuscriptId
    ? JSON.stringify([props.work.id, props.context.manuscriptId]) : null;
  const craftVisible = craftOpen && currentCraftScope !== null
    && craftOwnerScope === currentCraftScope;
  const craftScopeChanged = craftOpen && !craftVisible;
  const [craftPickerRequest, setCraftPickerRequest] = useState(0);
  const [craftNotice, setCraftNotice] = useState<string | null>(null);
  const craftPort = useRef<CraftTablePort | null>(null);
  const maiaComposerPort = useRef<MaiaCraftComposerPort | null>(null);
  // This is a local, exact-passage gate, not a new durable author preference.
  const craftRevisionPauseRef = useRef(false);
  const pendingCraftDeparture = useRef<{ action: () => void; proof: string; label: string } | null>(null);
  const [craftDiscardOffer, setCraftDiscardOffer] = useState<string | null>(null);
  const [railSelectionId, setRailSelectionId] = useState<string | null>(null);
  const [whatNextOpen, setWhatNextOpen] = useState(false);
  /* Relationship visibility (live walk WS-LIVE-WALK-01 W5): a returning writer is told a conversation exists, in MAIA's column,
     instead of being greeted as on day one. Discovery only READS which threads exist (the same GET WorkConversation makes); it opens,
     adopts and sends nothing. An unavailable answer offers nothing, never "no conversations". Re-read when a conversation closes. */
  const [priorConversation, setPriorConversation] = useState<PriorConversationOffer>({ kind: 'none' });
  /* Conversation space contract: the letter is on demand while a conversation is open; closing the conversation resets it. */
  const [letterShownWhileTalking, setLetterShownWhileTalking] = useState(false);
  useEffect(() => { if (!workConversationOpen) setLetterShownWhileTalking(false); }, [workConversationOpen]);
  const priorWorkId = props.work?.id ?? null;
  const priorManuscriptId = props.context.manuscriptId ?? null;
  useEffect(() => {
    if (!priorWorkId || workConversationOpen) return;
    let cancelled = false;
    void (async () => {
      const discovery = priorManuscriptId
        ? await threadsOn(priorManuscriptId, { on: 'work' })
        : await threadsOnLivingWorkAsk(priorWorkId);
      if (!cancelled) setPriorConversation(priorConversationOffer(discovery));
    })();
    return () => { cancelled = true; };
  }, [priorWorkId, priorManuscriptId, workConversationOpen]);
  const [proseView, setProseView] = useState(false);
  const wholeEditRef = useRef<WholeManuscriptSurfaceHandle | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (props.held || props.carriedInsight || props.workspaceOpen || isolatedEditorial) setProseView(false);
  }, [props.held, props.carriedInsight, props.workspaceOpen, isolatedEditorial]);

  /* Conversation-stage step 5: "Back to the page" returns to the same passage and scroll position. The place is recorded on every
     scroll of the page while the page is in view (so opening the room cannot overwrite it), and restored after the room closes. */
  const pagePlace = useRef<PagePlace | null>(null);
  /* Only the separate editing room covers the page. A conversation beside it never does, so the page is never put back. */
  const pageCovered = props.workspaceOpen && isolatedEditorial;
  const roomOpen = useRef(pageCovered);
  const focusNow = useRef(props.focusId);
  focusNow.current = props.focusId;
  useEffect(() => {
    const onScroll = (event: Event) => {
      const el = event.target;
      if (roomOpen.current || !(el instanceof HTMLElement) || !el.classList.contains('fr-write-scroll')) return;
      pagePlace.current = capturePagePlace(el, focusNow.current ?? null);
    };
    document.addEventListener('scroll', onScroll, true);
    return () => document.removeEventListener('scroll', onScroll, true);
  }, []);
  useEffect(() => {
    const wasOpen = roomOpen.current;
    roomOpen.current = pageCovered;
    if (pageCovered && !wasOpen) {
      /* the offset is the page's last known position (recorded on scroll); the passage is the one the room opens on */
      pagePlace.current = pagePlace.current
        ? { scrollTop: pagePlace.current.scrollTop, focusId: props.focusId ?? null }
        : capturePagePlace(document.querySelector<HTMLElement>('.fr-write-scroll'), props.focusId ?? null);
    }
    if (!pageCovered && wasOpen) {
      const place = pagePlace.current;
      const sectionId = props.focusId ?? null;
      const restore = () => {
        const passageEl = sectionId ? document.querySelector<HTMLElement>(`[data-write-editor][data-section-id="${CSS.escape(sectionId)}"]`) : null;
        const scrollerEl = document.querySelector<HTMLElement>('.fr-write-scroll');
        restorePagePlace(scrollerEl, place, sectionId, passageEl);
        pagePlace.current = capturePagePlace(scrollerEl, sectionId);
      };
      /* two frames: the page has re-rendered and laid out before the position is set */
      requestAnimationFrame(() => requestAnimationFrame(restore));
    }
  }, [pageCovered, props.focusId]);

  useEffect(() => {
    setBlankArrivalDismissed(false);
  }, [props.focusId]);

  /* Unit 3, the Living Bookmark (founder 2026-12-06): where the writer was in each chapter is kept on this device, per account,
     as numbers only (lib/writersStudio/livingBookmark.ts). Nothing is kept until the writer has done something on this visit, so
     an arrival can never overwrite the place it is about to restore; and once the writer has acted, nothing is restored over it. */
  const writerActed = useRef(false);
  const lastCaret = useRef<{ sectionId: string; start: number; end: number } | null>(null);
  const bodyOfNow = useRef(props.writing.bodyOf);
  bodyOfNow.current = props.writing.bodyOf;
  const savedRevisionNow = useRef(props.writing.currentRevisionId);
  savedRevisionNow.current = props.writing.currentRevisionId;
  const savedRevision = (): number | null => {
    try {
      const r = savedRevisionNow.current();
      return Number.isSafeInteger(r) && r >= 0 ? r : null;
    } catch {
      return null;
    }
  };
  const bookmarkManuscript = useRef(props.context.manuscriptId);
  bookmarkManuscript.current = props.context.manuscriptId;
  const bookmarkSurface = (sectionId: string) => {
    const editor = document.querySelector<HTMLElement>(`[data-write-editor][data-section-id="${CSS.escape(sectionId)}"]`);
    const area = editor ? null : document.querySelector<HTMLTextAreaElement>(`[data-whole-manuscript-section="${CSS.escape(sectionId)}"] textarea`);
    /* the element that actually scrolls the chapter: its own pane on wide screens, the whole page on a phone (walk 2026-12-06) */
    let scroller: HTMLElement | null = null;
    for (let el = (editor ?? area)?.parentElement ?? null; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
      if (/(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight) { scroller = el; break; }
    }
    scroller = scroller ?? (document.scrollingElement as HTMLElement | null);
    return { editor, area, scroller };
  };
  const keepBookmark = (sectionId: string | null) => {
    if (!sectionId || !writerActed.current || roomOpen.current) return;
    const { editor, area, scroller } = bookmarkSurface(sectionId);
    if (!scroller) return;
    const caretNow = editor ? caretOffsetsIn(editor)
      : area && document.activeElement === area ? { start: area.selectionStart, end: area.selectionEnd } : null;
    if (caretNow) lastCaret.current = { sectionId, ...caretNow };
    const caret = lastCaret.current?.sectionId === sectionId ? lastCaret.current : { start: 0, end: 0 };
    saveLivingBookmark(getValidMemberId(), bookmarkManuscript.current, sectionId, {
      caretStart: caret.start, caretEnd: caret.end, scrollTop: scroller.scrollTop, bodyLength: bodyOfNow.current(sectionId).length,
      /* only when nothing is waiting to save: then the acknowledged revision describes the words on the page */
      draftRevision: props.writing.hasUnsavedWork() ? null : savedRevision(),
    });
  };
  const keepBookmarkNow = useRef(keepBookmark);
  keepBookmarkNow.current = keepBookmark;
  useEffect(() => {
    let timer: number | null = null;
    const soon = () => {
      if (timer !== null) return;
      timer = window.setTimeout(() => { timer = null; keepBookmarkNow.current(focusNow.current ?? null); }, 600);
    };
    const acted = () => { writerActed.current = true; soon(); };
    const leave = () => keepBookmarkNow.current(focusNow.current ?? null);
    /* beforeinput: dictation, IME and other input that arrives without a key or pointer still counts as the writer acting */
    const gestures = ['pointerdown', 'keydown', 'beforeinput', 'wheel', 'touchstart'] as const;
    gestures.forEach((g) => document.addEventListener(g, acted, { capture: true, passive: true }));
    document.addEventListener('scroll', soon, true);
    document.addEventListener('selectionchange', soon);
    window.addEventListener('pagehide', leave);
    const hidden = () => { if (document.visibilityState === 'hidden') leave(); };
    document.addEventListener('visibilitychange', hidden);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      leave();
      gestures.forEach((g) => document.removeEventListener(g, acted, { capture: true }));
      document.removeEventListener('scroll', soon, true);
      document.removeEventListener('selectionchange', soon);
      window.removeEventListener('pagehide', leave);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, []);
  /* when a save is acknowledged, the kept place takes the new revision, so a cursor kept just after typing can still return */
  const revisionShown = savedRevision();
  const unsavedShown = props.writing.hasUnsavedWork();
  useEffect(() => {
    if (!unsavedShown) keepBookmarkNow.current(focusNow.current ?? null);
  }, [revisionShown, unsavedShown]);
  /* the chapter the writer is leaving keeps its place before the next one shows */
  const bookmarkedFocus = useRef(props.focusId);
  if (bookmarkedFocus.current !== props.focusId) {
    keepBookmark(bookmarkedFocus.current ?? null);
    bookmarkedFocus.current = props.focusId;
  }
  useEffect(() => {
    const ask = props.livingBookmarkReturn;
    if (!ask || ask.sectionId !== props.focusId || writerActed.current) return;
    const kept = loadLivingBookmark(getValidMemberId(), props.context.manuscriptId, ask.sectionId);
    if (!kept) return;
    /* the page may still be laying out: wait (up to five seconds) until the chapter is on the page and tall enough to reach
       the kept position, then put it back, held inside the page as it is */
    const started = Date.now();
    let timer = 0;
    const apply = () => {
      if (writerActed.current || focusNow.current !== ask.sectionId) return;
      const { editor, area, scroller } = bookmarkSurface(ask.sectionId);
      const body = bodyOfNow.current(ask.sectionId);
      const shown = (editor || area) && (body.length === 0 || (editor ? (editor.textContent ?? '').length > 0 : area!.value.length > 0));
      const reach = scroller ? scroller.scrollHeight - scroller.clientHeight : -1;
      const waited = Date.now() - started > 5000;
      if (!scroller || !shown || (reach < kept.scrollTop && !waited)) {
        if (!waited) timer = window.setTimeout(apply, 100);
        return;
      }
      const textLength = editor ? (editor.textContent ?? '').length : area ? area.value.length : 0;
      const plan = bookmarkRestorePlan(kept, {
        bodyLength: body.length, editorTextLength: textLength, maxScrollTop: reach,
        draftRevision: props.writing.hasUnsavedWork() ? null : savedRevision(),
      });
      scroller.scrollTop = plan.scrollTop;
      if (plan.caret) {
        lastCaret.current = { sectionId: ask.sectionId, ...plan.caret };
        /* the cursor is put back without focusing the editor, so no keyboard opens on a touch screen */
        if (editor) placeCaretIn(editor, plan.caret.start, plan.caret.end);
        else if (area) area.setSelectionRange(plan.caret.start, plan.caret.end);
      }
    };
    timer = window.setTimeout(apply, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.livingBookmarkReturn?.nonce, props.focusId]);

  useEffect(() => {
    if (!props.workspaceOpen) {
      if (isolatedEditorial) setIsolatedEditorial(false);
      if (craftOpen) setCraftOpen(false);
      if (craftOwnerScope !== null) setCraftOwnerScope(null);
    }
  }, [props.workspaceOpen, props.held, isolatedEditorial, craftOpen, craftOwnerScope]);

  useEffect(() => {
    craftRevisionPauseRef.current = false;
  }, [currentCraftScope]);

  useEffect(() => { setOpeningOffered(null); }, [props.focusId]);
  useEffect(() => {
    if (!openingOffered || props.editorialThread?.threadId !== openingOffered) return;
    setOpeningOffered(null);
    props.onOpenWorkspace();
    setCompanion('passage');
  }, [openingOffered, props.editorialThread?.threadId]);

  useEffect(() => {
    if (!craftScopeChanged) return;
    // A retained React shell may change Works without unmounting. Never let
    // another Work see the previous Work's unsent local text or MAIA composer.
    craftPort.current = null;
    maiaComposerPort.current = null;
    pendingCraftDeparture.current = null;
    setCraftDiscardOffer(null);
    setCraftOpen(false);
    setCraftOwnerScope(null);
    setCraftNotice(null);
    setIsolatedEditorial(false);
  }, [craftScopeChanged]);

  useEffect(() => {
    if (!craftVisible) return;
    // Best-effort browser exit warning, never an assertion of durable recovery.
    // The currently mounted author's Table holds the only trusted local draft.
    // Browsers can suppress confirmation dialogs and SPA/sign-out transitions
    // do not emit beforeunload; those require separate authenticated controls.
    const warnBeforeLeaving = (event: BeforeUnloadEvent) => {
      const maia = maiaComposerPort.current?.snapshot();
      if (assessCraftNavigation(craftPort.current?.snapshot() ?? null).allowed
        && !maia?.text.length) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnBeforeLeaving);
    return () => window.removeEventListener('beforeunload', warnBeforeLeaving);
  }, [craftVisible]);

  useEffect(() => {
    setSelectedRevisionEdits(new Set());
  }, [
    props.suggestedVersion?.id,
    props.held?.draftSectionId,
    props.held?.start,
    props.held?.end,
    props.held?.text,
  ]);

  /* A Studio program Work (e.g. a college essay) speaks in its own words; an ordinary Work keeps "Manuscript" / "Section n". */
  const stageProgram = studioPathById(props.work?.studioPath ?? null);
  const programCopy = stageProgram?.studioCopy ?? null;
  const editableCount = props.context.sections.filter((section) => section.editable).length;
  const placeName = (position: number) => unheadedPlaceName(programCopy, position, editableCount);
  const projection = projectPc3LiveWrite({
    sections: props.context.sections,
    activeId: props.writing.activeId,
    bodyOf: props.writing.bodyOf,
    statusOf: props.writing.statusOf,
    workTitle: props.work?.title ?? null,
    manuscriptTitle: props.context.title,
    names: programCopy
      ? { heading: programCopy.railHeading, unheaded: (position, total) => unheadedPlaceName(programCopy, position, total) }
      : undefined,
  });
  const proseSections = props.focusId
    ? (chapterSpanFor(props.context.sections, props.focusId)?.sections
      ?? props.context.sections.filter((section) => section.draftSectionId === props.focusId))
    : [];
  const proseAvailable = proseSections.length > 1;
  const chapterWriting = useMemo<SectionWriting>(() => {
    const ids = new Set(proseSections.map((section) => section.draftSectionId));
    const sections = props.writing.sections.filter((section) => ids.has(section.id));
    const active = sections.find((section) => section.id === props.writing.activeId) ?? sections[0] ?? null;
    return {
      ...props.writing,
      sections,
      activeId: active?.id ?? null,
      active,
      activeBody: active ? props.writing.bodyOf(active.id) : '',
    };
  }, [props.writing, proseSections]);

  // One departure boundary for every Craft navigation action. Draft authority
  // stays inside the mounted author-owned Table; no URL/local storage recovery.
  const discardProof = (snapshot: CraftTableSnapshot, maia: MaiaCraftComposerSnapshot) => JSON.stringify({
    snapshot, maia,
    workId: props.work?.id ?? null,
    sectionId: props.focusId,
    revision: props.writing.currentRevisionId(),
    held: props.held,
  });
  const clearPendingDeparture = () => {
    pendingCraftDeparture.current = null;
    setCraftDiscardOffer(null);
  };
  const requestCraftDeparture = (label: string, action: () => void): boolean => {
    if (craftScopeChanged) {
      clearPendingDeparture();
      setCraftNotice('The Work changed. This Craft session is no longer available. Nothing moved.');
      return false;
    }
    if (!craftOpen) { action(); return true; }
    if (!props.workspaceOpen || props.editorialBusy || props.adoptionBusy || props.memberVersionBusy) {
      setCraftNotice('This Craft session is busy or unavailable. Nothing was moved.');
      return false;
    }
    const snapshot = craftPort.current?.snapshot();
    const maiaDraft = maiaComposerPort.current?.snapshot();
    const held = props.held;
    const expectedKey = held ? craftTargetKey({
      sectionId: held.draftSectionId, start: held.start, end: held.end, text: held.text,
    }) : null;
    const currentBody = held ? props.writing.bodyOf(held.draftSectionId) : '';
    const aligned = held && held.draftSectionId === props.focusId
      && held.revisionNumber === props.writing.currentRevisionId()
      && Array.from(currentBody).slice(held.start, held.end).join('') === held.text;
    if (!snapshot || !maiaDraft || !expectedKey || snapshot.key !== expectedKey
      || maiaDraft.focusKey !== expectedKey
      || snapshot.original !== held?.text || !aligned || !props.work?.id) {
      clearPendingDeparture();
      setCraftNotice('The author-owned Craft draft or passage could not be verified. Nothing was moved.');
      return false;
    }
    // One pure policy now governs the adjacent passage tools, room switches,
    // manuscript rail and explicit Next Focus. Current version storage carries
    // wording, not kept marks: do not classify session-only decisions as saved.
    const decision = assessCraftNavigation(snapshot);
    if (!decision.allowed) {
      if (decision.reason === 'unsaved') {
        pendingCraftDeparture.current = { action, proof: discardProof(snapshot, maiaDraft), label };
        setCraftDiscardOffer(label);
      } else {
        clearPendingDeparture();
      }
      setCraftNotice(craftNavigationRefusal(decision.reason));
      return false;
    }
    // The manuscript working copy and the MAIA composer are separate author
    // intentions. Neither may be silently dropped during a Focus transition.
    if (maiaDraft.text.length > 0) {
      pendingCraftDeparture.current = { action, proof: discardProof(snapshot, maiaDraft), label };
      setCraftDiscardOffer(label);
      setCraftNotice('Your MAIA wording has not been confirmed as delivered. Stay and keep it, or explicitly discard it before moving. Nothing was saved, sent or applied by this navigation.');
      return false;
    }
    clearPendingDeparture();
    action();
    return true;
  };
  const confirmCraftDiscard = () => {
    const pending = pendingCraftDeparture.current;
    const snapshot = craftPort.current?.snapshot();
    const maiaDraft = maiaComposerPort.current?.snapshot();
    const held = props.held;
    const expectedKey = held ? craftTargetKey({
      sectionId: held.draftSectionId, start: held.start, end: held.end, text: held.text,
    }) : null;
    if (!pending || !snapshot || !maiaDraft || !expectedKey || !held
      || maiaDraft.focusKey !== expectedKey || snapshot.key !== expectedKey
      || snapshot.directEditing || snapshot.customEditId !== null
      || pending.proof !== discardProof(snapshot, maiaDraft)
      || held.draftSectionId !== props.focusId
      || held.revisionNumber !== props.writing.currentRevisionId()
      || Array.from(props.writing.bodyOf(held.draftSectionId)).slice(held.start, held.end).join('') !== held.text) {
      clearPendingDeparture();
      setCraftNotice('The draft or Source changed since the discard request. Nothing was discarded or moved.');
      return;
    }
    clearPendingDeparture();
    pending.action();
  };

  useEffect(() => {
    pendingCraftDeparture.current = null;
    setCraftDiscardOffer(null);
  }, [craftOpen, props.work?.id, props.focusId, props.held?.draftSectionId, props.held?.start, props.held?.end]);

  const go = useCallback((sectionId: string | null) => {
    if (!sectionId) return;
    /* With the conversation in the centre, going to a place brings the manuscript back there (the conversation is kept as a thread;
       only an unsent draft is asked about). */
    if (workConversationOpen) {
      if (!requestConversationDeparture()) return;
      setWorkConversationOpen(false);
      setWorkConversationStarter('');
    }
    /* Same section is an attention gesture, not a destructive transition. */
    if (sectionId === props.writing.activeId) { setRailSelectionId(sectionId); return; }
    requestCraftDeparture('Move to another manuscript section', () => {
      // Revalidate section membership and editability at the author gesture.
      if (!props.context.sections.some(section => section.draftSectionId === sectionId)) return;
      setRailSelectionId(sectionId);
      props.writing.goToSection(sectionId);
      props.onFocusSection(sectionId);
    });
  }, [props, craftOpen, workConversationOpen]);

  /* What stands beside the page now. A conversation is shown only while it is really open. */
  const companionShown = companion === 'work' ? (workConversationOpen ? 'work' : null)
    : companion === 'passage' ? (props.workspaceOpen && props.held ? 'passage' : null)
    : companion;
  const talkingAboutPassage = useRef(false);
  talkingAboutPassage.current = companionShown === 'passage' || (props.workspaceOpen && Boolean(props.held));
  const sendQueuedTalk = useRef<() => void>(() => undefined);
  const returnTalk = (words: string) => setTalkReturned({ n: ++talkCount.current, words });
  const pageSettled = !props.writing.hasUnsavedWork();
  useEffect(() => {
    if (!talkQueue) return;
    if (pageSettled) { sendQueuedTalk.current(); return; }
    const gaveUp = window.setTimeout(() => {
      setTalkQueue(null);
      returnTalk(talkQueue.words);
      setPassageNotice('Your latest words are still saving. Your question is back in the line; send it again in a moment.');
    }, 12000);
    return () => window.clearTimeout(gaveUp);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [talkQueue, pageSettled]);
  useEffect(() => {
    const words = lastPassageWords.current;
    if (!props.editorialFailure || !words) return;
    lastPassageWords.current = null;
    const kept = props.editorialThread?.turns.some((turn) => turn.speaker === 'author' && turn.body.trim() === words);
    if (!kept) returnTalk(words);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.editorialFailure]);
  /* A passage opened from elsewhere (Develop, Review, a returned conversation) also opens beside the page. */
  const passageOpen = props.workspaceOpen && Boolean(props.held);
  useEffect(() => { if (passageOpen) setCompanion('passage'); else markWords(null); }, [passageOpen]);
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

  const privateSession = props.sessionPosture.resolved && props.sessionPosture.sanctuary;
  useEffect(() => { if (!privateSession) setPassageNotice((was) => was === PRIVATE_PASSAGE_NOTICE ? null : was); }, [privateSession]);

  /* A selection the Studio puts back on return is the writer's place, not a question: only their own gesture offers MAIA. */
  const selectedByHand = useRef(false);
  useEffect(() => {
    const touched = (event: Event) => {
      if ((event.target as Element | null)?.closest?.('[data-write-editor]')) selectedByHand.current = true;
    };
    const gestures = ['pointerdown', 'mousedown', 'touchstart', 'keydown'] as const;
    gestures.forEach((name) => document.addEventListener(name, touched, true));
    return () => gestures.forEach((name) => document.removeEventListener(name, touched, true));
  }, []);

  useEffect(() => {
    const inspect = () => {
      if (!selectedByHand.current) return;
      // Typing to MAIA in the door moves focus out of the manuscript, which drops the
      // browser's text selection. The passage is already held; the door must stay open.
      if (typeof document !== 'undefined'
        && document.activeElement?.closest?.('[data-p4r1-selection-affordance]')) return;
      const picked = selectionInPc3Editor();
      if (!picked) {
        setPicked(null);
        setAskAt(null);
        if (!talkingAboutPassage.current) markWords(null);
        return;
      }
      const section = props.context.sections.find((candidate) => candidate.draftSectionId === picked.sectionId);
      const live = section ? props.writing.bodyOf(section.draftSectionId) : '';
      const found = section ? picked.locate(live) : null;
      const located = found ? tellable(live, found) : null;
      if (!section || !located) {
        setPicked(null);
        setAskAt(null);
        return;
      }
      setPicked((was) => was?.sectionId === picked.sectionId && was.start === located.start && was.end === located.end && was.text === located.text
        ? was : { sectionId: picked.sectionId, ...located });
      setAskAt(picked.range ? askPlace(picked.rect, picked.range) : null);
      if (!talkingAboutPassage.current) markWords(picked.range);
      /* While a conversation about other words is open, selecting (to edit, copy or read) leaves it alone. It moves to these
         words only when the writer asks about them. */
      if (!talkingAboutPassage.current) props.onHoldPassage(section, located.start, located.end, located.text);
    };

    document.addEventListener('selectionchange', inspect);
    document.addEventListener('scroll', inspect, true);
    return () => {
      document.removeEventListener('selectionchange', inspect);
      document.removeEventListener('scroll', inspect, true);
    };
  }, [props.context.sections, props.writing, props.onHoldPassage]);

  if (!projection) {
    return <main className="fr-root"><div style={{ padding: 32 }}>This manuscript has no editable place to open.</div></main>;
  }

  /* While MAIA waits for the writer to choose which conversation, nothing is being worked
     on: the writer must be free to leave (which cancels the waiting request). */
  const awaitingConversationChoice = (props.conversationChoices?.length ?? 0) > 1;
  const busy = (props.editorialBusy && !awaitingConversationChoice) || props.adoptionBusy || props.memberVersionBusy;
  const currentBody = props.focusId ? props.writing.bodyOf(props.focusId) : '';
  /** The section whose body `currentBody` is: what MAIA is shown on a first page. */
  const shownSectionId = props.focusId ?? null;
  const visibleUndoMessage = undoMessageForVisibleDraft(props.undoMessage, writeReadback, props.focusId, currentBody);
  const currentText = props.held?.draftSectionId === props.focusId
    ? props.held.text
    : currentBody;
  /* Focus's "Your passage" panel shows the passage as it stands. After the writer's own
     apply rewrites it, the held text is the old wording; the conversation's live
     application locates the new words (Undo puts the held text back in place). */
  const heldStillLive = props.held?.draftSectionId === props.focusId
    && Array.from(currentBody).slice(props.held.start, props.held.end).join('') === props.held.text;
  const appliedPassage = !heldStillLive && props.editorialThread
    ? resolveEditorialReturnBinding(props.editorialThread, currentBody)
    : null;
  const passageShown = focusPassageShown({ currentText, heldStillLive, binding: appliedPassage });

  const focusRealEditor = () => {
    setBlankArrivalDismissed(true);
    const sectionId = props.focusId;
    const reveal = () => {
      const selector = sectionId
        ? `[data-write-editor][data-section-id="${CSS.escape(sectionId)}"]`
        : '[data-write-editor]';
      const editor = document.querySelector<HTMLElement>(selector);
      if (!editor) return false;
      editor.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' });
      editor.focus({ preventScroll: true });
      if (document.activeElement !== editor) return false;
      // A focused EMPTY contentEditable div can have no insertion range in
      // Chromium, even though activeElement is correct. Put the caret in its
      // already-rendered empty paragraph; do not seed or modify any author text.
      // If the writer has already begun typing in the two frames before this
      // runs, the browser has placed the caret correctly: leave it alone.
      const alreadyBegun = (editor.textContent ?? '').length > 0;
      const selection = window.getSelection();
      if (selection && !alreadyBegun) {
        const firstLine = editor.querySelector('p') ?? editor;
        const insertion = document.createRange();
        insertion.selectNodeContents(firstLine);
        insertion.collapse(true);
        selection.removeAllRanges();
        selection.addRange(insertion);
      }
      return true;
    };
    // The arrival overlay and editor share the same room. Give React one paint
    // to remove the overlay, then reveal the already-mounted editor. A short
    // fallback covers slower Safari layout without minting another editor.
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (!reveal()) window.setTimeout(reveal, 80);
      });
    });
  };

  const navigateMode: P4R1Pc3WriteEditViewProps['onMode'] = (mode) => {
    if (!requestConversationDeparture()) return;
    requestCraftDeparture('Switch Studio room', () => props.onMode(mode));
  };

  const openWorkConversation = (starter = '') => {
    if (workConversationOpen && starter !== workConversationStarter && !requestConversationDeparture()) return;
    setWorkConversationStarter(starter);
    setWorkConversationOpen(true);
    setCompanion('work');
    if (starter === BEGINNING_WORDS) setTalkAsked({ n: ++talkCount.current, words: BEGINNING_WORDS, intent: 'find-a-beginning' });
    else if (starter.trim()) setTalkReturned({ n: ++talkCount.current, words: starter });
    /* B0: the conversation lives in MAIA's column, which Full Canvas folds to zero width, so opening it leaves Full Canvas
       (the page stays where it is). On a phone the column follows the page, so bring the conversation into view. */
    setCanvas(false);
  };

  const blankArrivalVisible = Boolean(
    props.work
    && props.focusId
    && currentBody.trim().length === 0
    && !blankArrivalDismissed
    && !workConversationOpen
    && !props.workspaceOpen
    && !isolatedEditorial
    && !canvas,
  );

  const proposalMarkable = Boolean(
    props.editorialThread
    && props.suggestedVersion
    && props.held
    && props.focusId
    && props.held.draftSectionId === props.focusId
    && props.editorialThread.targetSectionId === props.focusId
    && props.editorialThread.locusText === props.held.text
    && props.suggestedVersion.wording !== props.held.text
  );

  const toggleRevisionEdit = (editId: number) => {
    setSelectedRevisionEdits((previous) => {
      const next = new Set(previous);
      if (next.has(editId)) next.delete(editId);
      else next.add(editId);
      return next;
    });
  };

  const whyRevisionEdit = (edit: RevisionEdit) => {
    props.onOpenWorkspace();
    // F1: only the writer's words are stored; how MAIA answers is the server-owned
    // change-why act, the same one Craftsman's Table's "Why?" sends.
    props.onSendEditorial(passageActQuestion(
      'change-why',
      edit.from ? `the change from "${edit.from.trim()}" to "${edit.to.trim()}"` : `adding "${edit.to.trim()}"`,
    ), { proposalPolicy: 'reply_only', passageAct: 'change-why' });
  };

  const teachRevisionEdit = (edit: RevisionEdit) => {
    props.onDepth('learning');
    props.onOpenWorkspace();
    props.onSendEditorial(teachingQuestion(
      'change',
      edit.from ? `changing "${edit.from.trim()}" to "${edit.to.trim()}"` : `adding "${edit.to.trim()}"`,
    ), { teachingAnchor: 'change' });
  };

  const changeRevisionEdit = (edit: RevisionEdit) => {
    props.onOpenWorkspace();
    props.onInstruction(
      edit.from
        ? `I want a different direction for "${edit.from.trim()}". Keep my intention and voice, but show me another possibility.`
        : `I want a different direction for this proposed addition: "${edit.to.trim()}". Keep my intention and voice.`,
    );
  };

  const saveSelectedRevision = async () => {
    if (!props.editorialThread || !props.suggestedVersion || !props.held || selectedRevisionEdits.size === 0) return;
    const text = composeSelected(
      editorialSegments(props.held.text, props.suggestedVersion.wording),
      selectedRevisionEdits,
    );
    const ok = await props.onSaveMember({
      threadId: props.editorialThread.threadId,
      sectionId: props.held.draftSectionId,
      supersedes: props.suggestedVersion.id,
      text,
      purpose: 'Member-selected changes from MAIA proposal',
    });
    if (ok) setSelectedRevisionEdits(new Set());
  };


  /* Design 1B: a control MAIA offered and the writer clicked. Each one only
     takes the writer somewhere; nothing is sent, read, saved or applied. */
  // Craftsman's Table on the held passage, only if its words are still exactly
  // the ones held. Shared by the passage menu and MAIA's offered control (1B).
  const openCraftOnHeld = () => {
    if (!props.held || !currentCraftScope) return;
    const body = props.writing.bodyOf(props.held.draftSectionId);
    const exact = Array.from(body).slice(props.held.start, props.held.end).join('');
    if (exact !== props.held.text
      || props.held.revisionNumber !== props.writing.currentRevisionId()) {
      setCraftNotice('The passage changed. Select its current words again; nothing was applied.');
      return;
    }
    setCraftNotice(null);
    setCanvas(false);
    setIsolatedEditorial(false);
    setCraftOwnerScope(currentCraftScope);
    setCraftOpen(true);
    props.onOpenWorkspace();
  };

  const onStudioAction = (id: StudioActionId) => {
    if (id === 'craftsmans-table') {
      if (!requestConversationDeparture()) return;
      openCraftOnHeld();
      return;
    }
    if (id === 'develop-overview' || id === 'editorial-pass') {
      requestCraftDeparture('Switch Studio room', () => props.onStudioPlace?.(id));
      return;
    }
    props.onStartFreshConversation?.();
  };

  /* Work-wide "MAIA asks, never rewrites" (ledger #1938, 2026-11-13). The writer's own
     durable setting on the Work, saved through the member's Work PATCH; the server
     enforces it on every editorial turn whatever this view sends. Here it only keeps
     the controls honest: while it is on, every passage behaves as paused. */
  /* The Work's Studio program speaks in its own words (founder 2026-11-15). Null: the ordinary Studio. */
  const workStudioCopy = programCopy;
  const [workRevisionsPaused, setWorkRevisionsPaused] = useState(props.work?.maiaRevisionsPaused === true);
  const [workPauseSaving, setWorkPauseSaving] = useState(false);
  const [workPauseError, setWorkPauseError] = useState<string | null>(null);
  useEffect(() => {
    setWorkRevisionsPaused(props.work?.maiaRevisionsPaused === true);
    setWorkPauseError(null);
  }, [props.work?.id, props.work?.maiaRevisionsPaused]);
  const saveWorkRevisionsPaused = useCallback(async (paused: boolean) => {
    const workId = props.work?.id;
    if (!workId) return;
    setWorkPauseSaving(true);
    setWorkPauseError(null);
    try {
      const res = await apiFetch(`/api/sovereign/living-works/${workId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ maiaRevisionsPaused: paused }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setWorkRevisionsPaused(paused);
    } catch {
      setWorkPauseError('Could not save that just now. Nothing changed.');
    } finally {
      setWorkPauseSaving(false);
    }
  }, [props.work?.id]);
  // Every passage action needs a Living Work. Without one the MAIA panel (where
  // refusals are normally shown) is not on screen, so an action used to do
  // nothing at all. Say why, here, where the writer just clicked.
const NO_WORK_NOTICE = 'I work with you inside a Living Work, and this manuscript isn’t in exactly one yet, so I haven’t read it and I haven’t sent anything. Make it a Work (or choose one, if several include it), and I’m here.';
  const requireWork = (): boolean => {
    if (props.work) { setPassageNotice(null); return true; }
    setPassageNotice(NO_WORK_NOTICE);
    return false;
  };
  const passageGatesOpen = () => props.sessionPosture.resolved && !props.sessionPosture.sanctuary
    && Boolean(props.maiaRelationship);
  // One path for every MAIA-backed passage act. If a gate (privacy posture, MAIA
  // relationship) is still open the act is HELD and continues once the writer has
  // answered it, never sent early and never dropped. Under Sanctuary it never runs.
  // MAIA mid-reply (`editorialBusy`) is one more thing to wait for. The controller refuses a send
  // while it is busy and says nothing (it returns false), so sending then dropped the writer's request
  // in silence: the passage desk opened and only MAIA's opening arrived (re-walk 2026-12-01,
  // "Show me an edit" answered by a greeting). Held, the act continues when she is free, and the
  // panel says so with a way to call it back. Only `editorialBusy` holds: that is the one state
  // the controller refuses on; an Apply or a save in flight is left exactly as it was.
  const runPassageAct = (requested: PassageAct, isolate = false) => {
    // While the Work is "MAIA asks, never rewrites", every passage act, sent now or held
    // behind a gate, asks for a reply only (the server enforces this regardless).
    const act: PassageAct = { ...requested, options: pausedSendOptions(requested.options, workRevisionsPaused) };
    if (!requireWork()) return;
    setCompanion('passage');
    if (passageGatesOpen() && !props.editorialBusy) {
      if (act.depth) props.onDepth(act.depth);
      props.onOpenWorkspace();
      if (isolate) setIsolatedEditorial(true);
      props.onSendEditorial(act.prompt, act.options);
      return;
    }
    setRequestedPassageAct({ key: Date.now(), ...act });
    props.onOpenWorkspace();
    if (isolate) setIsolatedEditorial(true);
  };

  /* ONE LINE TO MAIA. Selected words make it about those words; otherwise it continues the conversation already open, or
     speaks about the Work from where the writer is. The question waits for the writer's latest words to be saved, so MAIA reads
     the page as it stands; it is then sent once. */
  const spoken: PassageAct['options'] = { turnShape: 'conversation' };
  /* Where a question was asked. If the writer has moved to another Work or other words while the page was saving, it comes back. */
  const talkPlace = (on: PickedWords | 'passage' | 'work'): string => [props.work?.id ?? '', props.context.manuscriptId,
    on === 'passage' && props.held ? `${props.held.draftSectionId}:${props.held.start}:${props.held.end}:${props.held.text}` : ''].join('|');
  const speakToMaia = (words: string): boolean => {
    if (!requireWork()) return false;
    lastPassageWords.current = null;
    const on = picked ?? (companionShown === 'passage' ? 'passage' : 'work');
    /* A conversation about a passage is kept, so it never begins in a private session. The words stay in the line. (The Work
       conversation answers privately and keeps nothing: founder ruling 2026-11-09.) */
    if (on !== 'work' && privateSession) { setPassageNotice(PRIVATE_PASSAGE_NOTICE); return false; }
    setTalkQueue({ words, on, place: talkPlace(on) });
    return true;
  };
  sendQueuedTalk.current = () => {
    if (!talkQueue) return;
    const { words, on, place } = talkQueue;
    setTalkQueue(null);
    if (place !== talkPlace(on)) {
      returnTalk(words);
      setPassageNotice('You’ve moved to another place since you asked. Your question is back in the line.');
      return;
    }
    if (on !== 'work' && privateSession) { returnTalk(words); setPassageNotice(PRIVATE_PASSAGE_NOTICE); return; }
    if (on === 'work') {
      setCompanion('work');
      setWorkConversationOpen(true);
      setTalkAsked({ n: ++talkCount.current, words });
      return;
    }
    if (on !== 'passage') {
      const section = props.context.sections.find((candidate) => candidate.draftSectionId === on.sectionId);
      const located = section ? placeNow(props.writing.bodyOf(on.sectionId), on) : null;
      if (!section || !located) {
        returnTalk(words);
        setPassageNotice('Those words have changed on your page. Select them again and I’m with you.');
        return;
      }
      props.onHoldPassage(section, located.start, located.end, on.text);
    }
    lastPassageWords.current = words;
    /* The three old buttons still work, said in the writer's own words: "show me an edit" may be answered with one straight away,
       "teach me" is answered as teaching. A Work set to "MAIA asks, never rewrites" still refuses wording (here and on the server). */
    const asked = plainRequest(words);
    setPicked(null);
    setAskAt(null);
    setCompanion('passage');
    setRequestedPassageAct({
      key: Date.now(),
      label: words.length > 40 ? `${words.slice(0, 40)}…` : words,
      prompt: words,
      ...(asked === 'teaching' ? { depth: 'learning' as const } : {}),
      options: pausedSendOptions(asked === 'teaching' ? { proposalPolicy: 'reply_only', teachingAnchor: 'passage' }
        : asked === 'wording' ? { ...spoken, proposalPolicy: 'allow', proposalRequested: true } : spoken, workRevisionsPaused),
    });
    props.onOpenWorkspace();
  };
  /* HIGHLIGHT, TAP, TALK (founder 2026-12-14). Tapping brings the words into the conversation and sends nothing. */
  const askMaiaAboutPicked = () => {
    if (!picked || !requireWork()) return;
    const section = props.context.sections.find((candidate) => candidate.draftSectionId === picked.sectionId);
    const located = section ? placeNow(props.writing.bodyOf(picked.sectionId), picked) : null;
    if (!section || !located) return;
    const words = selectionInPc3Editor()?.range ?? null;
    markWords(words);
    props.onHoldPassage(section, located.start, located.end, picked.text);
    setPicked(null);
    setAskAt(null);
    setCompanion('passage');
    props.onOpenWorkspace();
    setLineFocus((n) => n + 1);
    window.setTimeout(() => keepWordsInView(words), 60);
  };
  const talkStatus = passageNotice ? (
    <>
      <span>{passageNotice}</span>
      {passageNotice === NO_WORK_NOTICE ? (
        <button type="button" data-open-home-to-declare onClick={() => props.onMode('home')}>Make it a Work</button>
      ) : null}
      <button type="button" aria-label="Dismiss" onClick={() => setPassageNotice(null)}>OK</button>
    </>
  ) : talkQueue ? <span>Saving your latest words first…</span> : null;

  /* First entry is quiet (founder polish 2026-11-16): with no relationship chosen, one plain line and one quiet button. Every
     existing choice is still there behind "See options"; nothing begins on the writer's behalf. */
  const relationshipUnchosen = !props.maiaRelationship
    && props.maiaRelationshipPhase !== 'loading' && props.maiaRelationshipPhase !== 'unavailable';
  const maiaRelationshipCard = props.work && !canvas && relationshipUnchosen && relationshipOptionsWorkId !== (props.work?.id ?? null) ? (
    <section className="p4r1-maia-relationship p4r1-maia-relationship-quiet" data-p4r1-maia-relationship data-quiet="true" aria-label="Working with MAIA over time">
      <p className="p4r1-empty">
        You can write here on your own. A continuing thread with MAIA across this Work is optional, and only if you choose it.
      </p>
      <button type="button" className="wsio-link" data-relationship-options onClick={() => setRelationshipOptionsWorkId(props.work?.id ?? null)}>
        See options
      </button>
      {props.maiaRelationshipMessage ? <p className="p4r1-empty" role="status">{props.maiaRelationshipMessage}</p> : null}
    </section>
  ) : props.work && !canvas ? (
    <section
      className="p4r1-context-card p4r1-maia-relationship"
      data-p4r1-maia-relationship
      aria-label="Relationship with MAIA"
    >
      <header className="p4r1-context-head">
        <div>
          <span>Relationship with MAIA</span>
          <strong>
            {props.maiaRelationship
              ? CONTINUING_THREAD_HEADLINE
              : 'Choose whether this Work should carry a continuing MAIA relationship'}
          </strong>
        </div>
        {props.maiaRelationship ? (
          <button
            type="button"
            disabled={props.maiaRelationshipBusy}
            onClick={() => setMaiaRelationshipChooserOpen((open) => !open)}
          >
            {maiaRelationshipChooserOpen ? 'Close' : 'Change'}
          </button>
        ) : null}
      </header>

      {props.maiaRelationshipPhase === 'loading' ? (
        <p className="p4r1-empty">Restoring your relationship with MAIA…</p>
      ) : props.maiaRelationshipPhase === 'unavailable' ? (
        <p className="p4r1-empty">
          {props.maiaRelationshipMessage ?? 'Your MAIA relationships are unavailable just now. Nothing was changed.'}
        </p>
      ) : props.maiaRelationship ? (
        <div>
          <p className="p4r1-empty">
            {CONTINUING_THREAD_EXPLAINER}
          </p>
          <p className="p4r1-empty" data-continuing-thread-started>
            Started {new Date(props.maiaRelationship.createdAt).toLocaleString()}
          </p>
          {maiaRelationshipChooserOpen ? (
            <div className="p4r1-relationships" data-p4r1-maia-relationship-chooser>
              {props.maiaRelationshipChoices
                .filter((choice) => choice.id !== props.maiaRelationship?.id)
                .map((choice) => (
                  <button
                    key={choice.id}
                    type="button"
                    disabled={props.maiaRelationshipBusy}
                    onClick={() => {
                      props.onChooseMaiaRelationship(choice.id);
                      setMaiaRelationshipChooserOpen(false);
                    }}
                  >
                    Continue relationship · {new Date(choice.createdAt).toLocaleDateString()}
                  </button>
                ))}
              <button
                type="button"
                disabled={props.maiaRelationshipBusy}
                onClick={() => {
                  props.onBeginMaiaRelationship();
                  setMaiaRelationshipChooserOpen(false);
                }}
              >
                Begin another relationship
              </button>
              <button
                type="button"
                disabled={props.maiaRelationshipBusy}
                onClick={() => {
                  props.onLeaveMaiaRelationship();
                  setMaiaRelationshipChooserOpen(false);
                }}
              >
                Leave relationship · nothing is deleted
              </button>
            </div>
          ) : null}
        </div>
      ) : (
        <div>
          <p className="p4r1-empty">
            No continuing MAIA relationship is selected. Ordinary writing remains fully available.
          </p>
          <div className="p4r1-relationships">
            <button
              type="button"
              disabled={props.maiaRelationshipBusy}
              onClick={props.onBeginMaiaRelationship}
            >
              {props.maiaRelationshipBusy ? 'Beginning…' : 'Begin relationship with MAIA'}
            </button>
            {props.maiaRelationshipChoices.map((choice) => (
              <button
                key={choice.id}
                type="button"
                disabled={props.maiaRelationshipBusy}
                onClick={() => props.onChooseMaiaRelationship(choice.id)}
              >
                Continue relationship · {new Date(choice.createdAt).toLocaleDateString()}
              </button>
            ))}
          </div>
          {props.maiaRelationshipMessage ? (
            <p className="p4r1-empty" role="status">{props.maiaRelationshipMessage}</p>
          ) : null}
        </div>
      )}
    </section>
  ) : null;

  /* B0 (founder ruling 2026-11-19, live walk WS-LIVE-WALK-01): "The manuscript remains primary. MAIA accompanies the writing.
     Conversation must not replace the page." The conversation lives in MAIA's own column, beside the page, at every width.
     It must not carry `p4r1-context-card`: that class is a fixed floating card (position: fixed; right: 18px), which is what
     painted the conversation over MAIA's column while the centre stood empty from 2026-11-12 on. */
  const workConversation = props.work && workConversationOpen ? (
    <div className="p4r1-work-conversation" data-p4r1-work-conversation data-write-conversation-beside="true">
      <WorkConversation
        key={`${props.work.id}:${workConversationStarter}`}
        work={props.work}
        manuscriptId={props.context.manuscriptId}
        sectionId={props.focusId}
        /* Newcomer walk 2026-11-23: "Help me find a beginning" opens with a closed intent, never instruction prose in the box. */
        quiet
        hideHoldings
        asked={talkAsked}
        onAskedReturned={returnTalk}
        onBusy={setWorkTalkBusy}
        startFresh={stageNoteStarter !== null && workConversationStarter === stageNoteStarter}
        onStudioPlace={props.onStudioPlace}
        onKeepWords={props.onKeepWords}
        /* Founder 2026-11-24 ("Yes, via the passage"): an example goes to the page only through the passage path. MAIA proposes
           a real edit there, measured against the writer's level; the writer applies it with "Use this", or not. */
        onTryExampleOnPage={(exampleOrigin) => runPassageAct({
          label: 'Try this on my page', prompt: TRY_EXAMPLE_WORDS,
          options: { proposalPolicy: 'allow', proposalRequested: true, passageAct: 'revise', exampleOrigin },
        })}
        onClose={() => {
          setWorkConversationOpen(false);
          setWorkConversationStarter('');
        }}
      />
    </div>
  ) : null;


  const craftRevision = props.writing.currentRevisionId();
  const craftSection = props.held
    ? props.context.sections.find(section => section.draftSectionId === props.held!.draftSectionId) ?? null
    : null;
  const craftBody = props.held ? props.writing.bodyOf(props.held.draftSectionId) : '';
  const craftAligned = Boolean(props.held && craftSection && craftSection.editable
    && props.held.draftSectionId === props.focusId
    && craftRevision === props.held.revisionNumber
    && Array.from(craftBody).slice(props.held.start, props.held.end).join('') === props.held.text);
  const craftTarget: CraftFocusTarget | null = craftAligned && props.held && craftSection ? {
    sectionId: props.held.draftSectionId,
    start: props.held.start,
    end: props.held.end,
    text: props.held.text,
    revisionNumber: props.held.revisionNumber,
    label: craftParagraphLabel(props.held.text),
    sectionLabel: craftSection.heading || 'Untitled section',
    source: 'writer',
  } : null;
  const craftThread = craftTarget && props.editorialThread
    && props.editorialThread.targetSectionId === craftTarget.sectionId
    && conversationIsAbout(props.editorialThread, craftTarget.text)
    ? props.editorialThread : null;
  const craftVersion = craftThread && props.suggestedVersion
    && craftThread.versions.some(version => version.id === props.suggestedVersion?.id)
    ? props.suggestedVersion : null;
  const craftTargets = craftTarget
    ? paragraphTargets(props.context.sections, props.writing.bodyOf, craftRevision)
    : [];
  const nextCraft = adjacentCraftTarget(craftTargets, craftTarget, 'next');

  /* Conversation-first step 5b: pausing MAIA's revisions is per passage. While paused,
     every Focus request asks for a reply only (no new wording); talking continues. */
  const heldKey = props.held
    ? JSON.stringify([props.held.draftSectionId, props.held.start, props.held.end, props.held.text])
    : null;
  const passageRevisionsPaused = heldKey !== null && pausedPassageKey === heldKey;
  const revisionsPaused = passageRevisionsPaused || workRevisionsPaused;
  const focusSend: P4R1Pc3WriteEditViewProps['onSendEditorial'] = (text, options) => {
    return props.onSendEditorial(text, pausedSendOptions(options, revisionsPaused));
  };
  // Step 5b: the next paragraph, from Craftsman's Table's own passage logic. Moving
  // opens that passage's own conversation; nothing is saved or applied by moving.
  const focusNextPassage = nextCraft && props.workspaceOpen ? () => {
    if (busy || !targetStillMatches(nextCraft, props.writing.bodyOf(nextCraft.sectionId), craftRevision)) return;
    const section = props.context.sections.find((s) => s.draftSectionId === nextCraft.sectionId);
    if (!section?.editable || !requestConversationDeparture()) return;
    if (nextCraft.sectionId !== props.focusId) {
      props.writing.goToSection(nextCraft.sectionId);
      props.onFocusSection(nextCraft.sectionId);
    }
    props.onHoldPassage(section, nextCraft.start, nextCraft.end, nextCraft.text);
  } : undefined;
  const focusAskWhereNext = props.held ? () => {
    if (busy) return;
    focusSend(passageActQuestion('where-next'), { proposalPolicy: 'reply_only', passageAct: 'where-next' });
  } : undefined;

  /* Conversation-first step 5 (founder adoption 2026-11-03): Craftsman's Table's
     change-by-change mode lives inside Focus, opened by Adjust on the option card.
     Same component and the same save/apply props; its sends go into this conversation. */
  const focusDeeper = props.held && props.editorialThread ? (
    <CraftsmansTableR1
      compact
      sections={props.context.sections}
      bodyOf={props.writing.bodyOf}
      held={props.held}
      thread={props.editorialThread}
      version={props.suggestedVersion ?? null}
      busy={busy}
      onSend={(text, options) => {
        if (!text?.trim() || busy) return;
        focusSend(text, {
          proposalPolicy: options?.proposalPolicy === 'reply_only' ? 'reply_only' : 'allow',
          ...(options?.proposalRequested ? { proposalRequested: true } : {}),
          ...(options?.teachingAnchor ? { teachingAnchor: options.teachingAnchor } : {}),
          ...(options?.passageAct ? { passageAct: options.passageAct } : {}),
        });
      }}
      onSaveMember={props.onSaveMember}
      onSaveWorking={props.onSaveWorking}
      onApply={props.onApply}
      appliedVersionId={props.appliedVersionId}
      onUndo={props.onUndo}
    />
  ) : undefined;

  const editorial = props.workspaceOpen && !isolatedEditorial && !props.held ? (
    <div className="p4r1-context-card p4r1-editorial" data-p4r1-editorial>
      <header className="p4r1-context-head">
        <div>
          <span>In relation to this passage</span>
          <strong>{passagePlaceLabel(
            props.context.sections.find((s) => s.draftSectionId === props.focusId),
            currentBody,
            null,
          )}</strong>
        </div>
        <div>
          <button type="button" disabled={busy} onClick={() => setIsolatedEditorial(true)}>Isolate passage</button>
          {props.canReturnToStartingPassage ? (
            <button type="button" disabled={busy} onClick={props.onReturnToStartingPassage}>Return</button>
          ) : null}
          <button type="button" disabled={busy} onClick={props.onCloseWorkspace}>Close</button>
        </div>
      </header>

      <EditorialDancePanel
        livingWorkId={props.livingWorkId ?? null}
        notYetCopy={workStudioCopy?.notYet}
        stage
        conversationChoices={props.conversationChoices ?? []}
        onChooseConversation={props.onChooseConversation}
        onStartNewConversation={props.onStartNewFromChoice}
        earlierThread={props.earlierEditorialThread ?? null}
        onStudioAction={onStudioAction}
        onUseVersion={props.onUseVersion}
        deeper={focusDeeper}
        revisionsPaused={revisionsPaused}
        pendingQuestion={props.pendingEditorialText ?? null}
        manuscriptTitle={props.context.sections.find((s) => s.draftSectionId === props.focusId)?.heading ?? 'this passage'}
        /* A reopened earlier conversation holds no passage: the stage shows what it WAS about, labelled as that. */
        currentText={props.reopenedEarlier && props.editorialThread ? props.editorialThread.locusText : currentText}
        reopenedEarlier={props.reopenedEarlier === true}
        sectionBody={currentBody}
        thread={props.editorialThread}
        version={props.suggestedVersion}
        lastMaiaTurn={props.lastMaiaEditorialTurn}
        appliedVersionId={props.appliedVersionId}
        busy={busy}
        sessionPosture={props.sessionPosture}
        onChooseSessionPosture={props.onChooseSessionPosture}
        notice={props.editorialNotice}
        maiaRelationship={props.work ? {
          active: Boolean(props.maiaRelationship),
          busy: props.maiaRelationshipBusy,
          choices: props.maiaRelationshipChoices,
          message: props.maiaRelationshipMessage,
          onBegin: props.onBeginMaiaRelationship,
          onChoose: props.onChooseMaiaRelationship,
        } : null}
        message={props.editorialFailure ?? (props.adoptionOutcome && props.appliedVersionId === props.suggestedVersion?.id
          ? props.adoptionOutcome.kind === 'applied' ? null : 'The Work could not accept this revision. Nothing was changed.'
          : null)}
        undoMessage={visibleUndoMessage}
        onSelectVersion={props.onSelectVersion}
        onSend={focusSend}
        requestedAct={requestedPassageAct}
        onRequestedActTaken={() => setRequestedPassageAct(null)}
        onSaveMember={props.onSaveMember}
        onApply={props.onApply}
        onUndo={props.onUndo}
        onKeep={props.onKeep}
        onDepth={props.onDepth}
      />

      <details className="p4r1-editorial-deeper">
        <summary>More editorial controls</summary>
        <RevisionDesk
          active
          inline={false}
          depth={props.editorialDepth}
          onDepth={props.onDepth}
          showInspiration={!props.workspaceInsight}
          scopeKey={JSON.stringify([props.context.manuscriptId, props.focusId, currentText])}
          manuscriptId={props.context.manuscriptId}
          title={props.context.sections.find((s) => s.draftSectionId === props.focusId)?.heading ?? 'this passage'}
          currentText={currentText}
          sectionBody={currentBody}
          thread={props.editorialThread}
          version={props.suggestedVersion}
          instruction={props.editorialDraft}
          onInstruction={props.onInstruction}
          onSend={props.onSendEditorial}
          onSelectVersion={props.onSelectVersion}
          onApply={props.onApply}
          onSaveMember={props.onSaveMember}
          busy={busy}
          message={props.editorialFailure ?? (props.adoptionOutcome && props.appliedVersionId === props.suggestedVersion?.id
            ? props.adoptionOutcome.kind === 'applied' ? null : 'The Work could not accept this revision. Nothing was changed.'
            : null)}
          response={props.lastMaiaEditorialTurn?.body ?? null}
          onKeep={props.onKeep}
          appliedVersionId={props.appliedVersionId}
          /* ⛔ "Undo this change" / "Undo that application" here name THIS conversation's applied version. They are
             offered only when the server offers Undo for it (founder 2026-12-03; review found these two ungated).
             Otherwise the press did nothing, or reached another conversation's edit. */
          onUndo={props.editorialThread?.application && !props.editorialThread.application.undone
            && props.editorialThread.application.canUndo ? props.onUndo : undefined}
          undoMessage={visibleUndoMessage}
          latitude={props.editLatitude}
          onLatitude={props.onLatitude}
          mayRemoveParagraphs={props.mayRemoveParagraphs}
          onMayRemoveParagraphs={props.onMayRemoveParagraphs}
          mayProposeImmediately={props.mayProposeImmediately}
          onMayProposeImmediately={props.onMayProposeImmediately}
          voiceNotice={props.voiceNotice}
          carrySourceAvailable={props.carrySourceAvailable}
          carryChooser={props.carryChooser}
          selectedCarrySource={props.selectedCarrySource}
          onOpenCarryChooser={props.onOpenCarryChooser}
          onCloseCarryChooser={props.onCloseCarryChooser}
          onSelectCarrySource={props.onSelectCarrySource}
          onRemoveCarrySource={props.onRemoveCarrySource}
        />
      </details>

      {props.workspaceInsight ? (
        <details className="p4r1-related" open={!props.suggestedVersion}>
          <summary>{props.suggestedVersion ? 'Reading behind these edits' : 'Observation and related passages'}</summary>
          <InsightReadings
            key={props.context.manuscriptId}
            refreshKey={props.context.version}
            manuscriptId={props.context.manuscriptId}
            readingId={props.workspaceInsight.readingId}
            observationKey={props.workspaceInsight.key}
            onRevise={props.onReviseInsight}
            onChoosePassage={props.onChoosePassage}
            proposalActive={Boolean(props.suggestedVersion)}
            busy={busy}
          />
        </details>
      ) : null}

    </div>
  ) : null;

  const railSection = props.context.sections.find(
    (section) => section.draftSectionId === (railSelectionId ?? props.focusId),
  ) ?? null;
  const railLabel = railSection
    ? railSection.heading?.trim() || placeName(railSection.position)
    : 'this section';

  const [coverageEpoch, setCoverageEpoch] = useState(0);
  /* What MAIA read with the writer in this visit (first page). Bound to this manuscript and page: a different Work or page says
     nothing, and an edit since makes it 'changed'. Set only by a successful authorized reading. */
  const [pageReadWithMaia, setPageReadWithMaia] = useState<PageReadReceipt | null>(null);
  /* The receipt names the exact section MAIA was shown: the page sent is the FOCUSED section's body (currentBody), so the
     receipt is keyed to props.focusId, never to the editor's active section, which can differ or be unset (review 2026-11-16). */
  /* …and to the Work: two Works may share one manuscript (#2298), and a change of Work never inherits the other's receipt. */
  const sessionRead: SessionRead = sessionReadFor(pageReadWithMaia, {
    workId: props.work?.id ?? null,
    manuscriptId: props.context.manuscriptId,
    focusId: props.focusId,
    bodyOf: props.writing.bodyOf,
  });
  // Recomputed every render, so the answer always describes the screen as it is now.
  const whatNext = whatNextInWrite({
    pageEmpty: currentBody.trim().length === 0,
    firstPage: firstPageEligible({ sections: props.context.sections.length, body: currentBody }),
    chosenPlace: railSelectionId && railSection ? railLabel : null,
    proseSwitchShown: proseAvailable && !canvas,
    proseView,
    isBook: letterOfferVisible({
      sections: props.context.sections.length,
      bodies: props.context.sections.map((section) => props.writing.bodyOf(section.draftSectionId)),
    }),
    /* The label exactly as the door renders it (priorConversationLabel: it changes when a conversation already exists). */
    talkWholeLabel: priorConversationLabel(priorConversation, workStudioCopy ? workStudioCopy.whole : 'Talk about the whole Work').label,
    pageRead: sessionRead,
  });
  const guideMaia = props.work ? (
    <div className="fr-maia-inner p4r1-write-maia">
      <div className="fr-maia-head">
        <div className="fr-orb" aria-hidden="true" />
        <div className="fr-maia-name">
          <h2>MAIA</h2>
          <span>{railSelectionId ? `In relation to ${railLabel}` : 'In relation to this writing place'}</span>
        </div>
        <span className="fr-dots" aria-hidden="true">•••</span>
      </div>
      <div className="fr-mbody">
        {/* What she has read of this draft, always first, never a guess (WS-RELATIONAL-ARCHITECTURE step 1). */}
        <div data-write-coverage="true" style={{ marginBottom: 10 }}>
          <CoverageLine
            manuscriptId={props.context.manuscriptId}
            sessionRead={sessionRead}
            refreshKey={`${props.context.draftRevision ?? 'x'}:${coverageEpoch}`}
            labelOf={(id) => { const sec = props.context.sections.find((x) => x.draftSectionId === id); return sec ? (sec.heading?.trim() || placeName(sec.position)) : 'a section'; }}
          />
        </div>
        {/* A program Work's stage, its own words and the writer's private notes (founder 2026-11-16). Coaching beside the
            page, never in it; notes reach MAIA only when the writer shows her. */}
        {stageProgram && props.work ? (
          <StudioStageCard
            key={props.work.id}
            workId={props.work.id}
            program={stageProgram}
            declaredStage={props.work.studioStage ?? null}
            draftWords={props.context.sections.filter((section) => section.editable)
              .reduce((n, section) => n + (props.writing.bodyOf(section.draftSectionId).trim().match(/\S+/g)?.length ?? 0), 0)}
            onShowMaia={(text) => { setStageNoteStarter(text); openWorkConversation(text); }}
            manuscriptId={props.context.manuscriptId}
            writing={props.writing}
            currentText={props.context.sections.filter((section) => section.editable)
              .map((section) => props.writing.bodyOf(section.draftSectionId)).join('\n\n')}
          />
        ) : null}
        {/* MAIA's letter and the walk: beside the manuscript, never instead of it. It stays mounted while the writer talks with
            MAIA, so the place they were on in the walk is still theirs when they come back. */}
        {/* S5 (F16): no "Read my book" when there is no book yet; on a first page, B's "Show MAIA this page" is the offer.
            Not mounted at all then, so reading by herself (when switched on) cannot start on an empty Work or a first page. */}
        {letterOfferVisible({
          sections: props.context.sections.length,
          bodies: props.context.sections.map((section) => props.writing.bodyOf(section.draftSectionId)),
        }) ? (
          <div data-write-letter="true" data-letter-yields={workConversationOpen && !letterShownWhileTalking ? 'true' : 'false'} style={{ marginBottom: 12 }}>
            {/* Conversation space contract (founder direction 2026-11-19): while a conversation is open the letter yields to it and
                is one line away, on demand. It stays mounted (nothing it holds is lost) and returns in full when the conversation
                closes. */}
            {workConversationOpen ? (
              <button type="button" className="p4r1-talk" data-write-letter-toggle="true" aria-expanded={letterShownWhileTalking}
                onClick={() => setLetterShownWhileTalking((v) => !v)} style={{ fontSize: 12, padding: '2px 10px', marginBottom: 6 }}>
                {letterShownWhileTalking ? 'Hide MAIA’s letter' : 'MAIA’s letter'}
              </button>
            ) : null}
            <EditorialLetterPanel
              revisionsPaused={workRevisionsPaused}
              manuscriptId={props.context.manuscriptId}
              sections={props.context.sections}
              draftRevision={props.context.draftRevision ?? null}
              onShowSection={go}
              onEditOptions={(target) => props.onOpenPassIssue?.(target)}
              onShowPassage={props.onShowPassIssue ? (target) => props.onShowPassIssue!(target) : undefined}
              onTalk={(words) => openWorkConversation(words)}
              onTalkPassage={props.onTalkPassIssue ? (target) => props.onTalkPassIssue!(target) : undefined}
              onRead={() => setCoverageEpoch((n) => n + 1)}
            />
          </div>
        ) : null}
        {/* B0 (founder ruling 2026-11-19) supersedes the 2026-11-12 "conversation in the centre": the page stays in the centre and
            the conversation happens here, in MAIA's column, beside the writing. Focus widens this column; the page stays usable. */}
        {workConversationOpen ? (
          workConversation
        ) : railSelectionId && railSection ? (
          <div className="p4r1-locus-support" data-write-locus-support={railSection.draftSectionId}>
            <span className="p4r1-eyebrow">You selected</span>
            <h3>{railLabel}</h3>
            <p>
              I’m with this exact place now. You do not need to hunt through another panel
              before we can work with it.
            </p>
              <button
                type="button"
                className="p4r1-talk"
                /* WS-STEP4 B (founder decision B, 2026-11-20): the door opens the conversation EMPTY. The chapter travels as
                   context (the "You selected" panel and the conversation's sectionId); no app-written words are placed in the
                   writer's composer, where they could be sent under her name (Benchmark 01, S4/S6). */
                onClick={() => openWorkConversation('')}
              >
                Talk about this place
              </button>
            <details className="p4r1-locus-more">
              <summary>More ways to work here</summary>
              <div>
                <button type="button" onClick={() => navigateMode('develop')}>Develop this place</button>
                <button type="button" onClick={() => navigateMode('review')}>Review this place</button>
              </div>
            </details>
            <p className="fr-also">Select exact words in the manuscript for passage-level revision.</p>
          </div>
        ) : (
          <>
            {/* B · The First Page: on a Work's first page, MAIA waits to be shown it (S3). */}
            {props.work?.id && firstPageEligible({ sections: props.context.sections.length, body: currentBody }) ? (
              <StudioFirstPageMaia
                page={currentBody}
                workId={props.work.id}
                sanctuary={!props.sessionPosture.resolved || props.sessionPosture.sanctuary}
                onAnswer={(starter) => openWorkConversation(starter)}
                onRead={(page) => {
                  // The section whose body was sent (currentBody = bodyOf(focusId)). No focused section: no receipt.
                  if (shownSectionId) setPageReadWithMaia({ workId: props.work?.id ?? null, manuscriptId: props.context.manuscriptId, sectionId: shownSectionId, page });
                }}
              />
            ) : null}
            <div className="fr-say">
              <p>
                {workStudioCopy
                  ? workStudioCopy.orient
                  : 'Choose a chapter or section at left and I’ll orient to that place immediately. Or select exact words in the manuscript for passage-level work.'}
              </p>
            </div>
            {/* Unit 2 (founder 2026-12-06): the conversation is kept apart from Undo. Offered here; never opened for the writer. */}
            {props.returnOffer && props.onReopenEarlierConversation ? (
              <div className="p4r1-return-offer" data-return-offer={props.returnOffer.threadId}>
                <b>{RETURN_OFFER_HEADING}</b>
                <span className="p4r1-return-offer-passage">“{props.returnOffer.excerpt}”</span>
                <span className="p4r1-return-offer-when">{lastSpokeLabel(props.returnOffer.lastSpokeAt)}</span>
                <button type="button" data-return-offer-open
                  onClick={() => {
                    const id = props.returnOffer!.threadId;
                    setOpeningOffered(id);
                    props.onReopenEarlierConversation?.(id);
                  }}>
                  {RETURN_OFFER_OPEN}
                </button>
              </div>
            ) : null}
            {/* Named for what it opens (the conversation about the whole Work), so it is never confused with the passage door's
                "Talk with MAIA" now that this column is always beside the manuscript. */}
            {(() => {
              const door = priorConversationLabel(priorConversation, workStudioCopy ? workStudioCopy.whole : 'Talk about the whole Work');
              return (
                <>
                  {door.note ? <p className="fr-say" data-write-prior-conversation={priorConversation.kind} style={{ margin: '0 0 6px' }}>{door.note}</p> : null}
                  <button type="button" className="p4r1-talk" data-write-talk-book="true" onClick={() => openWorkConversation('')}>
                    {door.label}
                  </button>
                </>
              );
            })()}
          </>
        )}
        {/* "What do I do next?" (persona walk 2026-11-19): MAIA's answer from what is on screen, at full size. It reads no
            manuscript text and sends nothing; "Ask MAIA more" only places a question for the writer to send. */}
        {!workConversationOpen ? (
          <div data-write-what-next="true" style={{ marginTop: 12 }}>
            <button type="button" className="p4r1-talk" aria-expanded={whatNextOpen} data-write-what-next-button="true"
              onClick={() => setWhatNextOpen((open) => !open)}
              style={{ width: '100%', fontSize: 15, fontWeight: 600 }}>
              {WHAT_NEXT_LABEL}
            </button>
            {whatNextOpen ? (
              <div role="status" data-write-what-next-answer="true" style={{ marginTop: 10, fontSize: 15, lineHeight: 1.5 }}>
                {whatNext.say.map((line) => <p key={line} style={{ margin: '0 0 8px' }}>{line}</p>)}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <button type="button" className="p4r1-talk" data-write-what-next-ask="true"
                    onClick={() => { setWhatNextOpen(false); openWorkConversation(whatNext.ask); }}>
                    {WHAT_NEXT_ASK_LABEL}
                  </button>
                  <button type="button" className="p4r1-talk" data-write-what-next-close="true" onClick={() => setWhatNextOpen(false)}>
                    {WHAT_NEXT_CLOSE_LABEL}
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
        {maiaRelationshipCard}
      </div>
      <div className="fr-foot">{programCopy ? programCopy.foot : 'The manuscript stays primary; support follows your attention.'}</div>
    </div>
  ) : undefined;

  const blankArrival = blankArrivalVisible && props.work ? (
    <P4R1BlankWritingArrival
      work={props.work}
      onStartWriting={focusRealEditor}
      onTalkWithMaia={() => openWorkConversation('')}
      onHelpBegin={() => openWorkConversation(BEGINNING_WORDS)}
    />
  ) : null;

  const writeRoom = (
    <WriteRoom
      fixture={projection.data}
      copy={{ ...WRITE_COPY, editorLabel: projection.data.title }}
      quiet
      canvas={canvas}
      onCanvasChange={setCanvas}
      live={{
        saveState: projection.data.saveState,
        canonicalBody: projection.canonicalBody,
        onEditBody: props.writing.edit,
        onReadback: onWriteReadback,
        onPrevious: () => go(projection.previousId),
        onNext: () => go(projection.nextId),
        hasPrevious: Boolean(projection.previousId),
        hasNext: Boolean(projection.nextId),
        onOpenChapter: go,
      }}
    />
  );

  /* A refusal (e.g. a plan step that no longer fits) must be visible where the writer is, not only inside the desk. */
  const pageNotice = props.planHandoffNotice
    ? <p role="status" data-write-page-notice style={{ margin: '8px 0', fontSize: '0.9em' }}>{props.planHandoffNotice}{' '}
        <button type="button" onClick={props.onDismissPlanHandoffNotice} style={{ background: 'none', border: 'none', color: 'inherit', textDecoration: 'underline', cursor: 'pointer', font: 'inherit' }}>OK</button></p>
    : null;
  const modeSwitch = proseAvailable && proseView ? (
    <div className="p4r1-write-view-switch" aria-label="Writing view">
      <button type="button" onClick={() => setProseView(false)}>Back to writing</button>
    </div>
  ) : null;

  const proseRoom = proseAvailable ? (
    <div className="p4r1-prose-host">
      {modeSwitch}
      {pageNotice}
      <ChapterProseSurface
        sections={proseSections}
        activeId={props.focusId}
        bodyOf={props.writing.bodyOf}
        onEdit={(sectionId) => {
          go(sectionId);
          setProseView(false);
        }}
      />
    </div>
  ) : null;

  const exactRoom = (
    <div className="p4r1-edit-host">
      {modeSwitch}
      {pageNotice}
      {proseAvailable ? (
        <div className="p4r1-chapter-edit" data-chapter-edit>
          <WholeManuscriptSurface
            ref={wholeEditRef}
            writing={chapterWriting}
            initialOpenAt={props.focusId}
            showHeadings
          />
        </div>
      ) : writeRoom}
    </div>
  );

  const baseWorkSurface = proseView && proseRoom ? proseRoom : blankArrival ? (
    <div className="p4r1-blank-write-host">
      {exactRoom}
      {blankArrival}
    </div>
  ) : exactRoom;

  const lineageReturnActive = Boolean(
    props.lineageReturnChapterId && props.lineageReturnCandidateId,
  );
  /* Arrived from an observation whose evidence names THIS section, but none of
     it verifies against the current text: the marking layer draws nothing, so
     say why instead of landing the writer with no orientation at all. */
  const insightEvidenceChanged = Boolean(
    props.carriedInsight && !props.workspaceOpen && !isolatedEditorial
    && props.carriedInsight.passages.some((passage) => passage.sectionId === props.focusId)
    && !props.carriedInsight.passages.some((passage) =>
      passage.sectionId === props.focusId && passage.verified && passage.range),
  );
  const workSurface = (props.attentionReturnItemId || lineageReturnActive) && !canvas ? (
    <div
      className="p4r1-attention-write-return"
      data-attention-return={props.attentionReturnItemId ?? undefined}
      data-lineage-return={lineageReturnActive ? props.lineageReturnCandidateId ?? undefined : undefined}
    >
      <div className="p4r1-attention-write-return-bar">
        {props.attentionReturnItemId ? (
          <>
            <span><b>From Attention Map</b> · this is one exact place behind the synthesis.</span>
            <button type="button" onClick={() => navigateMode('develop')}>Return to Attention Map</button>
          </>
        ) : (
          <>
            <span><b>From intellectual lineage</b> · this is one manuscript locus behind the provenance question.</span>
            <button type="button" onClick={() => navigateMode('develop')}>Return to lineage</button>
          </>
        )}
      </div>
      {baseWorkSurface}
    </div>
  ) : insightEvidenceChanged && !canvas ? (
    <div className="p4r1-attention-write-return" data-insight-evidence-changed>
      <div className="p4r1-attention-write-return-bar" role="status">
        <span>
          <b>From {props.carriedInsightReturnMode === 'review' ? 'Review' : 'Develop'} · {props.carriedInsight!.observation.phenomenonLabel}</b>
          {' · '}this section has changed since MAIA read it, so her evidence can’t be marked here. Nothing was changed.
        </span>
        {props.carriedInsightReturnMode ? (
          <button type="button" onClick={() => navigateMode(props.carriedInsightReturnMode!)}>
            Return to {props.carriedInsightReturnMode === 'review' ? 'Review' : 'Develop'}
          </button>
        ) : null}
        <button type="button" onClick={props.onDismissCarriedInsight}>Dismiss</button>
      </div>
      {baseWorkSurface}
    </div>
  ) : baseWorkSurface;

  /* An explicitly chosen Craft session gets its own passage-bound manuscript
     workbench. No Source, version or member identity is inferred from a URL. */
  const craftDialogue = craftThread
    ? craftThread.turns.flatMap(turn => {
        const mapped = craftMaiaDialogueTurn(craftThread.threadId, turn);
        return mapped ? [mapped] : [];
      })
    : [];

  const moveCraftFocus = (target: CraftFocusTarget): boolean => {
    if (!craftVisible || busy || !props.workspaceOpen
      || !targetStillMatches(target, props.writing.bodyOf(target.sectionId), craftRevision)) return false;
    const section = props.context.sections.find(s => s.draftSectionId === target.sectionId);
    if (!section?.editable) return false;
    return requestCraftDeparture('Move to another passage', () => {
      if (!targetStillMatches(target, props.writing.bodyOf(target.sectionId), props.writing.currentRevisionId())) return;
      if (target.sectionId !== props.focusId) {
        props.writing.goToSection(target.sectionId);
        props.onFocusSection(target.sectionId);
      }
      props.onHoldPassage(section, target.start, target.end, target.text);
      setCraftNotice('Focus moved by your choice. Nothing was saved or applied.');
    });
  };

  const sendCraft = (text?: string, options?: CraftSendOptions) => {
    if (craftRevisionPauseRef.current) {
      setCraftNotice('You paused MAIA revisions in this passage. Resume them explicitly before making another request. Your words remain untouched.');
      return;
    }
    if (busy || !text?.trim()) return;
    if (!craftVisible || !craftTarget || !props.workspaceOpen) {
      setCraftNotice('This passage is no longer held at the Craftsman\'s Table. Select it again. Nothing was sent.');
      return;
    }
    if (!props.sessionPosture.resolved || props.sessionPosture.sanctuary) {
      setCraftNotice('Choose an available Ordinary editorial session first. No request was sent.');
      return;
    }
    // The existing service supports allow/reply_only, not "require".
    // A requested suggestion is permitted but never assumed to exist.
    // Never claim the request went out: the controller may refuse it (for
    // example, no MAIA relationship for this Work yet) and says so itself.
    setCraftNotice(null);
    props.onSendEditorial(text, {
      proposalPolicy: options?.proposalPolicy === 'reply_only' ? 'reply_only' : 'allow',
      // The writer pressed a control that explicitly asks for wording ("Suggest
      // an edit", "Try wording", "Another way"). That press is the visible act that
      // releases the discuss-first gate for this one turn; dropping it left the
      // button unable to produce an edit on a first request at the default latitude.
      ...(options?.proposalRequested === true ? { proposalRequested: true } : {}),
      // Distinct author-authored display payload. The larger prompt remains
      // internal; the controller must not confuse this with stored author
      // transcript custody or a server acknowledgement.
      ...(options?.displayText !== undefined ? { displayText: options.displayText } : {}),
      ...(options?.teachingAnchor ? { teachingAnchor: options.teachingAnchor } : {}),
      ...(options?.passageAct ? { passageAct: options.passageAct } : {}),
    });
  };

  const exitCraft = () => {
    if (busy) return;
    requestCraftDeparture('Return to Focus', () => {
      setCraftOpen(false);
      setCraftOwnerScope(null);
      setIsolatedEditorial(true);
      setCraftNotice(null);
    });
  };

  const craftWork = craftVisible && craftTarget ? (
    <div className="p4r1-craft-work-host" data-live-craft-work>
      <div className="p4r1-craft-return-row">
        <span>Craft is a working copy, not a manuscript change.</span>
        <button type="button" disabled={busy} onClick={exitCraft}>Back to Focus</button>
      </div>
      {craftNotice || props.editorialFailure ? <p role="status" className="p4r1-craft-notice">{craftNotice ?? props.editorialFailure}</p> : null}
      {props.work && !props.maiaRelationship && props.maiaRelationshipPhase === 'ready' ? (
        <div className="p4r1-craft-notice" role="group" aria-label="Begin with MAIA" data-craft-begin-with-maia>
          <MaiaNotYetNote paused={revisionsPaused} />
          <button type="button" disabled={busy || props.maiaRelationshipBusy} onClick={props.onBeginMaiaRelationship}>
            {props.maiaRelationshipBusy ? 'Starting…' : 'Begin with MAIA'}
          </button>
          {props.maiaRelationshipMessage ? <p role="status">{props.maiaRelationshipMessage}</p> : null}
        </div>
      ) : null}
      {craftDiscardOffer ? (
        <div className="p4r1-craft-discard-confirm" role="group" aria-label="Confirm leaving unsaved Craft work" data-craft-discard-confirm>
          <p><b>{craftDiscardOffer}</b> would discard any unsaved working copy, unsent MAIA wording, or session-only marks for this passage.</p>
          <button type="button" disabled={busy} onClick={confirmCraftDiscard}>Discard local changes and continue</button>
          <button type="button" onClick={() => { clearPendingDeparture(); setCraftNotice('Staying with your existing working copy. Nothing was discarded.'); }}>Stay and keep writing</button>
        </div>
      ) : null}
      <CraftsmansTableR1
        editLatitude={props.editLatitude}
        onEditLatitude={props.onLatitude}
        sections={props.context.sections}
        bodyOf={props.writing.bodyOf}
        held={props.held}
        thread={craftThread}
        version={craftVersion}
        busy={busy}
        onSend={sendCraft}
        onSaveMember={props.onSaveMember}
        onSaveWorking={props.onSaveWorking}
        onApply={props.onApply}
        appliedVersionId={props.appliedVersionId}
        onUndo={props.onUndo}
        onConnect={port => { craftPort.current = port; }}
        focusTools={<CraftFocusToolsR1
          sections={props.context.sections}
          bodyOf={props.writing.bodyOf}
          revisionNumber={craftRevision}
          current={craftTarget}
          pickerRequest={craftPickerRequest}
          busy={busy}
          receipt={craftNotice}
          onMove={moveCraftFocus}
          onStay={() => { clearPendingDeparture(); setCraftNotice('Staying with this passage. Nothing was applied.'); }}
          onAsk={() => sendCraft('Suggest one or two passages for a next focus, only if grounded in words I have already authorized in this conversation. Do not move focus or revise anything.', { proposalPolicy: 'reply_only' })}
        />}
        nextFocus={{
          nextLabel: nextCraft?.label ?? null,
          onContinue: () => nextCraft ? moveCraftFocus(nextCraft) : false,
          onChoose: () => setCraftPickerRequest(value => value + 1),
          // G-5 (founder: "Yes, route it", 2026-11-09): the writer's words, with the server-owned act.
          onAskMaia: () => sendCraft(passageActQuestion('where-next'), { proposalPolicy: 'reply_only', passageAct: 'where-next' }),
        }}
      />
    </div>
  ) : craftVisible ? (
    <div className="p4r1-craft-work-host" role="alert">
      This passage changed or is no longer editable. Select its current words again.
      Nothing was saved or applied.
      <button type="button" onClick={exitCraft}>Back to Focus</button>
    </div>
  ) : null;

  const craftMaia = craftVisible && craftTarget && props.work ? (
    <MaiaCraftCompanionR1
      title={craftTarget.sectionLabel}
      thread={craftThread}
      version={craftVersion}
      lastMaiaTurn={props.lastMaiaEditorialTurn}
      busy={busy}
      message={props.editorialFailure}
      activity={null}
      currentFocus={craftTarget}
      dialogue={craftDialogue}
      editLatitude={props.editLatitude}
      onEditLatitude={props.onLatitude}
      mayRemoveParagraphs={props.mayRemoveParagraphs}
      onMayRemoveParagraphs={props.onMayRemoveParagraphs}
      mayProposeImmediately={props.mayProposeImmediately}
      onMayProposeImmediately={props.onMayProposeImmediately}
      sessionPosture={props.sessionPosture}
      onChooseSessionPosture={props.onChooseSessionPosture}
      onSend={sendCraft}
      onStopRevisions={() => {
        craftRevisionPauseRef.current = true;
        props.onStopEditorial();
        setCraftNotice('You asked MAIA to stop. No more editorial requests in this selected passage until you resume.');
      }}
      onResumeRevisions={() => {
        craftRevisionPauseRef.current = false;
        setCraftNotice(null);
      }}
      onKeepExactWords={(phrase) => {
        if (!craftVisible || !craftTarget || !props.workspaceOpen
          || !targetStillMatches(craftTarget, props.writing.bodyOf(craftTarget.sectionId), craftRevision)
          || !craftPort.current) {
          return { ok: false, message: 'The current exact passage could not be verified for this mark. Nothing was protected or changed.' };
        }
        // Existing Craft author-owned Keep/STET API. No Source or manuscript
        // mutation; the author must separately save a working version.
        const receipt = craftPort.current.keepOriginal(phrase);
        if (receipt.ok) setCraftNotice(receipt.message);
        return receipt;
      }}
      onConnect={port => { maiaComposerPort.current = port; }}
      onDepth={props.onDepth}
      onReturn={exitCraft}
    />
  ) : undefined;

  const passagePanel = (
      <EditorialDancePanel
        livingWorkId={props.livingWorkId ?? null}
        notYetCopy={workStudioCopy?.notYet}
        stage
        conversationChoices={props.conversationChoices ?? []}
        onChooseConversation={props.onChooseConversation}
        onStartNewConversation={props.onStartNewFromChoice}
        /* Beside the page the writer speaks first; only the separate editing room opens with MAIA's own reading. */
        autoOpenWithMaia={isolatedEditorial}
        onOpenWithMaia={props.onOpenWithMaia}
        openingFailure={props.openingFailure ?? null}
        earlierThread={props.earlierEditorialThread ?? null}
        onBackToPage={props.onCloseWorkspace}
        onStudioAction={onStudioAction}
        onUseVersion={props.onUseVersion}
        deeper={focusDeeper}
        revisionsPaused={revisionsPaused}
        pendingQuestion={props.pendingEditorialText ?? null}
        manuscriptTitle={props.context.sections.find((s) => s.draftSectionId === props.focusId)?.heading ?? 'this passage'}
        showOriginal={false}
        origin={props.carriedInsight && props.carriedInsightReturnMode ? {
          source: props.carriedInsightReturnMode,
          readingId: props.carriedInsight.readingId,
          observationKey: props.carriedInsight.observation.key,
        } : null}
        /* A reopened earlier conversation holds no passage: the stage shows what it WAS about, labelled as that. */
        currentText={props.reopenedEarlier && props.editorialThread ? props.editorialThread.locusText : currentText}
        reopenedEarlier={props.reopenedEarlier === true}
        sectionBody={currentBody}
        thread={props.editorialThread}
        version={props.suggestedVersion}
        lastMaiaTurn={props.lastMaiaEditorialTurn}
        appliedVersionId={props.appliedVersionId}
        busy={busy}
        sessionPosture={props.sessionPosture}
        onChooseSessionPosture={props.onChooseSessionPosture}
        notice={props.editorialNotice}
        maiaRelationship={props.work ? {
          active: Boolean(props.maiaRelationship),
          busy: props.maiaRelationshipBusy,
          choices: props.maiaRelationshipChoices,
          message: props.maiaRelationshipMessage,
          onBegin: props.onBeginMaiaRelationship,
          onChoose: props.onChooseMaiaRelationship,
        } : null}
        message={props.editorialFailure ?? (props.adoptionOutcome && props.appliedVersionId === props.suggestedVersion?.id
          ? props.adoptionOutcome.kind === 'applied' ? null : 'The Work could not accept this revision. Nothing was changed.'
          : null)}
        undoMessage={visibleUndoMessage}
        onSelectVersion={props.onSelectVersion}
        onSend={focusSend}
        requestedAct={requestedPassageAct}
        onRequestedActTaken={() => setRequestedPassageAct(null)}
        onSaveMember={props.onSaveMember}
        onApply={props.onApply}
        onUndo={props.onUndo}
        onKeep={props.onKeep}
        onDepth={props.onDepth}
      />
  );

  /* Where these words came from, and the way back, wherever the conversation about them is open. */
  const focusOrigin = props.carriedInsight ? (
        <section className="p4r1-focus-origin" data-focus-origin>
          <div>
            <span className="p4r1-eyebrow">
              {props.attentionReturnItemId
                ? 'From Attention Map'
                : props.carriedInsightReturnMode === 'review'
                  ? 'From Review'
                  : 'From MAIA’s reading'}
            </span>
            <b>{props.carriedInsight.observation.phenomenonLabel}</b>
            <small>{props.carriedInsight.observation.stateLabel}</small>
          </div>
          <p>{props.carriedInsight.observation.observation}</p>
          <footer>
            <span>{props.carriedInsight.coverage}</span>
            {props.carriedInsightReturnMode ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => navigateMode(props.carriedInsightReturnMode!)}
              >
                {props.attentionReturnItemId
                  ? 'Return to Attention Map'
                  : `Return to ${props.carriedInsightReturnMode === 'review' ? 'Review' : 'Develop'}`}
              </button>
            ) : null}
          </footer>
        </section>
      ) : null;
  const isolatedRoom = props.workspaceOpen && isolatedEditorial && !craftVisible && !craftScopeChanged ? (
    <IsolatedEditorialRoom
      appearance={props.appearance}
      title={passagePlaceLabel(
        props.context.sections.find((s) => s.draftSectionId === props.focusId),
        currentBody,
        props.held?.draftSectionId === props.focusId ? props.held : null,
      )}
      currentText={passageShown}
      sectionBody={currentBody}
      busy={busy}
      editingLatitude={props.editLatitude}
      onEditingLatitude={props.onLatitude}
      mayRemoveParagraphs={props.mayRemoveParagraphs}
      onMayRemoveParagraphs={props.onMayRemoveParagraphs}
      mayProposeImmediately={props.mayProposeImmediately}
      onMayProposeImmediately={props.onMayProposeImmediately}
      stage
      onClose={props.onCloseWorkspace}
      onStartFresh={props.editorialThread ? props.onStartFreshConversation : undefined}
      earlierConversations={props.earlierConversations ?? []}
      onReopenEarlier={props.onReopenEarlierConversation}
      onNextPassage={focusNextPassage}
      nextPassageLabel={nextCraft?.label ?? null}
      onAskWhereNext={focusAskWhereNext}
      revisionsPaused={passageRevisionsPaused}
      onPauseRevisions={heldKey && !workRevisionsPaused ? (paused) => setPausedPassageKey(paused ? heldKey : null) : undefined}
      workRevisionsPaused={workRevisionsPaused}
      onPauseWorkRevisions={props.work?.id ? (paused) => { void saveWorkRevisionsPaused(paused); } : undefined}
      workPauseSaving={workPauseSaving}
      workPauseError={workPauseError}
    >
      {focusOrigin}

      <P4R1FocusMaterials
        work={props.work}
        onUseWithMaia={(context) => props.onSendEditorial(context)}
      />

      {passagePanel}
    </IsolatedEditorialRoom>
  ) : null;

  /* Craftsman's Table is its own room and keeps the full frame. */
  const notebookOn = !craftVisible && !craftScopeChanged;
  const closeCompanion = () => {
    if (companionShown === 'passage') { props.onCloseWorkspace(); markWords(null); }
    if (companionShown !== 'guide') { setWorkConversationOpen(false); setWorkConversationStarter(''); }
    setCompanion(null);
  };
  const setPassageAside = () => {
    props.onCloseWorkspace();
    markWords(null);
    setCompanion(workConversationOpen ? 'work' : null);
  };
  const notebookMaia = (
    <div className="nb-companion" data-companion={companionShown ?? 'none'}>
      <header className="nb-companion-head">
        <h2>MAIA</h2>
        <button type="button" className="nb-close" aria-label="Close and return to the page" onClick={closeCompanion}>
          <span aria-hidden="true">×</span>
        </button>
      </header>
      <div className="nb-companion-body">
        {/* One conversation to the writer: what was said about the Work stays above, and the passage joins it below. */}
        {companionShown === 'passage' || companionShown === 'work' ? workConversation : null}
        {companionShown === 'passage' && !isolatedEditorial ? (
          <>
            <figure className="nb-selected" data-selected-passage>
              <figcaption>Selected passage
                <button type="button" aria-label="Set this passage aside" onClick={setPassageAside}>×</button>
              </figcaption>
              <blockquote>{passageShown}</blockquote>
            </figure>
            {focusOrigin}
            {!props.editorialThread?.turns.length && !props.pendingEditorialText && !requestedPassageAct && !props.editorialBusy
              ? <p className="nb-invite" data-passage-invite>What would you like to explore?</p> : null}
            {passagePanel}
          </>
        ) : null}
        {companionShown === 'guide' ? guideMaia : null}
      </div>
    </div>
  );
  const privateNow = props.sessionPosture.resolved && props.sessionPosture.sanctuary;
  const notebookMore = (
    <>
      {props.work ? (
        <>
          <button type="button" className="nb-item" data-menu-closes data-notebook-guide onClick={() => setCompanion('guide')}>MAIA’s letter and guidance</button>
          {props.held ? (
            <button type="button" className="nb-item" data-menu-closes data-notebook-editing-room onClick={() => {
              if (!requestConversationDeparture()) return;
              props.onOpenWorkspace();
              setIsolatedEditorial(true);
            }}>Work closely on these words</button>
          ) : null}
        </>
      ) : null}
      <div className="nb-group" role="group" aria-label="Tell us">
        {betaDoors.journey ? <button type="button" className="nb-item" data-menu-closes onClick={() => document.querySelector<HTMLButtonElement>('[data-p4r1-beta-journey] .p4r1-beta-trigger')?.click()}>Beta journey</button> : null}
        {betaDoors.feedback ? <button type="button" className="nb-item" data-menu-closes onClick={() => document.querySelector<HTMLButtonElement>('[data-p4r1-beta-feedback] .p4r1-beta-trigger')?.click()}>Share feedback</button> : null}
        <button type="button" className="nb-item" data-menu-closes onClick={() => window.dispatchEvent(new Event('soullab:open-bug-report'))}>Report a bug</button>
      </div>
    </>
  );
  const notebookMenu = (
    <>
      {proseAvailable ? (
        <button type="button" className="nb-item" data-menu-closes onClick={() => {
          if (!proseView) wholeEditRef.current?.captureMountedBeforeLeave();
          setProseView(!proseView);
        }}>{proseView ? 'Back to writing' : 'Read it through'}</button>
      ) : null}
      {props.work ? (
        <>
          <button type="button" className="nb-item" data-menu-closes onClick={() => openWorkConversation('')}>Our conversation about this Work</button>
          <button type="button" className="nb-item" role="switch" aria-checked={privateNow} data-notebook-private
            onClick={() => props.onChooseSessionPosture(!privateNow)}>
            Keep this session private <span aria-hidden="true">{privateNow ? 'On' : 'Off'}</span>
          </button>
        </>
      ) : null}
    </>
  );

  return (
    <>
      {/* Craft stays inside Write and its existing author-owned panel layout. */}
      <Shell
          mode="write"
          appearance={props.appearance}
          geometry={craftVisible || railSelectionId || workConversationOpen || props.work ? WRITE_RELATIONAL_GEOMETRY : WRITE_GEOMETRY}
          workTitle={props.work?.title ?? undefined}
          memberInitial=""
          onSelectMode={mode => { requestCraftDeparture('Switch Studio room', () => props.onMode(mode)); }}
          canvas={craftVisible || craftScopeChanged ? false : canvas}
          manuscript={<WriteManuscriptRail fixture={projection.data} onOpenChapter={(id) => { if (notebookOn) setOutlineOpen(false); go(id); }} />}
          work={craftScopeChanged ? (
            <div role="alert" data-craft-scope-refusal className="p4r1-craft-notice">
              The Work changed. The previous Craft session is closed; unsent wording was not restored.
              Select a passage in your current authorized Work to begin again.
            </div>
          ) : craftVisible ? craftWork : workSurface}
          maia={craftScopeChanged ? undefined : craftVisible ? craftMaia : notebookMaia}
          notebook={notebookOn ? {
            outlineOpen,
            onOutline: setOutlineOpen,
            companionOpen: companionShown !== null && !isolatedEditorial,
            menu: notebookMenu,
            more: notebookMore,
            workNameOnPage: projection.data.title === props.work?.title,
          } : undefined}
        />

      {mounted && notebookOn && !isolatedEditorial && picked && askAt ? (
        <button type="button" className="nb-ask" data-ask-maia style={{ ...appearanceVars(props.appearance), ...askAt } as CSSProperties}
          onPointerDown={(event) => event.preventDefault()} onMouseDown={(event) => event.preventDefault()} onClick={askMaiaAboutPicked}>
          Ask MAIA
        </button>
      ) : null}
      {mounted && notebookOn && !isolatedEditorial && !blankArrivalVisible ? (
        <NotebookTalkLine
          about={picked ? 'selected' : companionShown === 'passage' ? 'passage' : 'page'}
          docked={companionShown === 'passage' || companionShown === 'work' ? 'side' : 'page'}
          busy={Boolean(talkQueue) || (companionShown === 'work' && !picked ? workTalkBusy : props.editorialBusy)}
          status={talkStatus}
          returned={talkReturned}
          onSend={speakToMaia}
          focusRequest={lineFocus}
          quiet={props.sessionPosture.resolved && props.sessionPosture.sanctuary}
          style={appearanceVars(props.appearance) as CSSProperties}
        />
      ) : null}

      {isolatedRoom}

      {mounted && !canvas && !isolatedEditorial ? (
        /* These layers render outside the Shell, which is where the theme
           variables live. Carry them here, as the selection affordance does,
           or the popovers resolve var(--fr-panel) to transparent. */
        <div
          style={{ display: 'contents', ...appearanceVars(props.appearance) } as CSSProperties}
          data-p4r1-manuscript-overlays
        >
          {props.carriedInsight && !props.workspaceOpen ? (
            <ObservationManuscriptLayer
              insight={props.carriedInsight}
              activeSectionId={props.focusId}
              onRevise={(passage) => props.onReviseInsight(passage)}
              onClose={props.onDismissCarriedInsight}
            />
          ) : null}

          {!notebookOn && proposalMarkable && props.held && props.suggestedVersion ? (
            <RevisionManuscriptLayer
              sectionId={props.held.draftSectionId}
              passageStart={props.held.start}
              original={props.held.text}
              proposed={props.suggestedVersion.wording}
              rationale={props.suggestedVersion.rationale}
              selected={selectedRevisionEdits}
              busy={busy}
              onToggle={toggleRevisionEdit}
              onWhy={whyRevisionEdit}
              onTeach={teachRevisionEdit}
              onChange={changeRevisionEdit}
              onSaveSelected={() => void saveSelectedRevision()}
            />
          ) : null}

          {editorial}
        </div>
      ) : null}
    </>
  );
}
