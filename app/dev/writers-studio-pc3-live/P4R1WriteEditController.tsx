'use client';

import type { ExampleOriginRef } from '@/lib/writersStudio/exampleOrigin';
import { FREE_WORK_LIMIT_CODE, FREE_WORK_LIMIT_MESSAGE } from '@/lib/writersStudio/workLimitShared';
import { revealHeldPassage } from '@/lib/writersStudio/revealHeldPassage';
import type { TeachingAnchor } from '@/lib/writersStudio/teachingTurn';
import type { TurnShape } from '@/lib/writersStudio/conversationTurn';
import type { PassageAct } from '@/lib/writersStudio/passageActs';
import type { ArrivalOriginRef } from '@/lib/writersStudio/arrivalOrigin';
import { reholdClearsConversation } from '@/lib/writersStudio/heldPassageContinuity';
import { studioPlaceHref, type StudioPlace } from '@/lib/writersStudio/studioActions';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useAtmosphere } from '@/app/writers-studio/atmosphere/StudioAtmosphere';
import { apiFetch } from '@/lib/http/apiBase';
import ContinuousDraftWayIn, { writeForwardFor } from '@/app/writers-studio/ContinuousDraftWayIn';
import { readCurrentSanctuaryPosture, type CurrentPostureRead } from '@/lib/sanctuary/currentClientPosture';
import { useLivingWorks } from '@/app/writers-studio/useLivingWorks';
import { placeWordsOnSection, type KeepWordsResult } from '@/lib/writersStudio/keepWords';
import { currentWork } from '@/app/writers-studio/workContext';
import { resolveSituatedWorkContext, studioHomeReturnSearch } from '@/app/writers-studio/situatedWork';
import { useHouseStudioH1WorkClaim } from '@/app/writers-studio/useHouseStudioH1WorkClaim';
import { h1AdmissionNeeded, resolveH1Arrival } from '@/app/writers-studio/h1Arrival';
import {
  canvasWithEditorialThread,
  canvasWithoutEditorialThread,
  canvasWithRelationship,
  canvasWithoutRelationship,
  CANVAS_EDITORIAL_THREAD_PARAM,
  editorialThreadIdFrom,
  relationshipIdFrom,
} from '@/app/writers-studio/canvasIdentity';
import RebuildWritingBoundary from '@/app/writers-studio/rebuild/RebuildWritingBoundary';
import KeepNotePrompt from './KeepNotePrompt';
import { QUOTE_NOT_IN_TEXT_DETAIL, QUOTE_HELD_FOR_QUESTIONS_ONLY_DETAIL } from '@/lib/manuscript/editorialRuntime/editorialQuoteGate';
import type { SectionWriting } from '@/lib/writersStudio/useSectionWriting';
import { chapterSpanFor, type RebuildSection } from '@/lib/writersStudio/rebuild/model';
import { locationForSection, replacePlaceAddress, resolveInitialSection, SECTION_PARAM } from '@/lib/writersStudio/placeInWork';
import { passagePlaceAfterUndo } from '@/lib/writersStudio/passageAfterUndo';
import { conversationIsAbout, standingAppliedWording, placeUnconfirmedBinding } from '@/lib/writersStudio/conversationPassage';
import { EARLIER_CONVERSATION_NOTE, earlierConversationsOffPage, reopenedEarlierAllows, returnOfferFor, stillOffPage, writerMayOpen, type EarlierConversation, type ReturnOffer } from '@/lib/writersStudio/earlierConversations';
import { nextHeldApplication } from '@/lib/writersStudio/heldApplication';
import {
  adoptBoundEditorialVersion,
  discoverEditorialRelationships,
  exactVersion,
  openBoundEditorialPassage,
  openEditorialConversation,
  openBoundEditorialThread,
  readBoundEditorialThread,
  sendBoundEditorialTurn,
  TRANSPORT_DROPPED,
  type AdoptionWireOutcome,
  type RebuildEditorialRelationship,
  type RebuildEditorialThread,
} from '@/lib/writersStudio/rebuild/editorialCollaboration';
import { deliveryAfterDrop } from '@/lib/writersStudio/deliveryAfterDrop';
import { useEditingLatitude } from '@/app/writers-studio/insight/EditingLatitude';
import { DEFAULT_EDITORIAL_DEPTH, type EditorialDepth } from '@/lib/writersStudio/editorialDepth';
import type { ProposalPolicy } from '@/lib/manuscript/editorialScope/sequence';
import {
  isEditorialLatitude, type EditorialLatitude,
} from '@/lib/manuscript/editorialScope/contract';
import { appendEditorialNote } from '@/lib/writersStudio/editorialApproaches';
import {
  INSIGHT_OBSERVATION,
  INSIGHT_READING,
  loadCanvasInsight,
  type CanvasInsight,
  type InsightPassage,
} from '@/lib/writersStudio/insightCanvas';
import type { MemberRevisionDraft } from '@/app/writers-studio/insight/RevisionDesk';
import type { CraftWorkingSaveDraft } from '@/lib/writersStudio/craftSaveContractR1';
import { confirmsExactMemberSaveReadback } from '@/lib/writersStudio/rebuild/memberSaveReadbackR1';
import { mayPublishEditorialResponse } from '@/lib/writersStudio/rebuild/editorialResponseScopeR1';
import {
  createA2Relationship,
  listA2Relationships,
  readA2Relationship,
  readEligibleCarrySources,
  resolveEditorialReturnBinding,
  type A2RelationshipSummary,
  type EligibleCarrySource,
} from '@/lib/writersStudio/rebuild/relationshipOrchestration';
import {
  clearRelationshipReturnClient,
  persistPlaceReturnOrdered,
  readPlaceReturnClient,
  readRelationshipReturnClient,
  writeRelationshipReturnClient,
} from '@/lib/writersStudio/rebuild/returnStateClient';
import { editPlanClient, fetchPlan, linkStepClient } from '@/lib/writersStudio/planClient';

/** SHA-256 hex in the browser, matching the server's digest of the same projected text. */
async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}
import { decideHandoff, HANDOFF_REFUSAL_COPY, PLAN_HANDOFF_KEY, PLAN_HANDOFF_EVENT } from '@/lib/writersStudio/developmentPlan';
import { revealPassageText } from './ParagraphHold';
import { locateAnchor } from '@/lib/writersStudio/developmentPlan';
import type { EditorialAct } from '@/lib/writersStudio/editorialActs';
import { decidePassageHandoff, decodePassageHandoff, PASSAGE_HANDOFF_EVENT, PASSAGE_HANDOFF_KEY, PASSAGE_HANDOFF_REFUSAL_COPY } from '@/lib/writersStudio/passageHandoff';
import { asksToStepBack, decodeStepBackReturn, discoveryDraft, encodeStepBack, splitUseThenMoveOn, STEP_BACK_KEY, STEP_BACK_RETURN_KEY } from '@/lib/writersStudio/stepBack';
import { asksToUseExample } from '@/lib/writersStudio/exampleOrigin';
import { latestOwnOfferedWording } from '@/lib/writersStudio/ownOfferedWording';
import { P4R1Pc3WriteEditView, UNDO_RESTORED_MESSAGES, type Pc3HeldPassage } from './P4R1Pc3WriteEditView';
import StudioSignedOut from './StudioSignedOut';
import { acceptsGoFurther, asksToGoBack, editFurtherOffer, editTooStrongNoFitMessage, GO_BACK_ELSEWHERE, invitesWording, isPlainSpokenRequest, ordinaryTalkOptions } from '@/lib/writersStudio/editStrength';
import { wordsHeldInThread } from '@/lib/writersStudio/wordsHeldInThread';
/** The declared posture a gesture sends: the switch as set, or "no setting on this device" for the server to resolve. */
const postureForRequest = (p: CurrentPostureRead): { sanctuary?: boolean | 'no_live_settings' } =>
  p.resolved ? { sanctuary: p.sanctuary } : p.reason === 'no_live_settings' ? { sanctuary: 'no_live_settings' } : {};

interface ContextReady {
  state: 'section_aware';
  manuscriptId: string;
  title: string | null;
  version: number;
  draftRevision?: number | null;
  updatedAt: string;
  sections: RebuildSection[];
}
type ContextPayload = ContextReady | { state: 'no_draft' | 'continuous'; manuscriptId: string; title: string | null };
type Phase = 'loading' | 'ready' | 'unauthorized' | 'error';

type CarryChooserState =
  | { readonly kind: 'closed' }
  | { readonly kind: 'loading'; readonly relationshipId: string; readonly receiverThreadId: string; readonly generation: number }
  | { readonly kind: 'ready'; readonly relationshipId: string; readonly receiverThreadId: string; readonly generation: number; readonly sources: readonly EligibleCarrySource[] }
  | { readonly kind: 'unavailable'; readonly relationshipId: string; readonly receiverThreadId: string; readonly generation: number };

type SelectedCarrySource = EligibleCarrySource & {
  readonly relationshipId: string;
  readonly receiverThreadId: string;
};

type EditorialReturnCandidate = {
  readonly scope: string;
  readonly relationshipId: string;
  readonly threadId: string;
  readonly sectionId: string;
};

/* Founder 2026-12-17: kept visible, in plain words. */
const UNVERIFIED_URL_THREAD = 'We couldn’t reopen the earlier MAIA conversation for this work. You can start a new one here.';
/* P0-A (#1800), after WS-F1: a dropped connection is not evidence either way. The thread is
   re-read before the writer is told anything, and neither message invites an immediate resend:
   the first request may still be running, and a second press could start a second MAIA call. */
const PASSAGE_HELD_AFTER_DROP = 'Your words are saved in this conversation, but MAIA’s reply isn’t available yet. Give her a moment, then reopen the passage before sending again.';
const PASSAGE_UNCONFIRMED_AFTER_DROP = 'The connection dropped before her reply came back, so it isn’t known whether your request reached her. Reopen the passage to check before you send it again.';

/** A manuscript that is not the signed-in writer's, or no longer exists. Never says which. */
export const NOT_YOURS_OR_GONE = 'This manuscript isn’t one of yours, or it no longer exists. Each Work belongs to the writer who made it. Nothing has changed.';

/** Search params can lag the Studio's own address rewrites; read the live one. */
function addressStillNames(threadId: string): boolean {
  if (typeof window === 'undefined') return true;
  return new URLSearchParams(window.location.search).get(CANVAS_EDITORIAL_THREAD_PARAM) === threadId;
}

/* Said when a send reaches the controller while it is busy (MAIA replying, or conversations still resolving), so the request
   is never dropped in silence. Neutral about WHY it is busy, and withdrawn when the in-flight request lands. */
const BUSY_REFUSAL = 'I’m in the middle of something, so I haven’t sent this. Ask me again in a moment.';

/** True only for the first Studio arrival of a document the browser loaded by reload (Navigation Timing). The navigation
    entry keeps saying "reload" for every in-app navigation after it, so it is answered once per document: a later link
    inside the app is never mistaken for a reload; and only a reload of the Studio's own address counts. */
let reloadAnswered = false;
function pageWasReloaded(): boolean {
  if (reloadAnswered) return false;
  reloadAnswered = true;
  try {
    const nav = typeof performance !== 'undefined' ? performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined : undefined;
    if (nav?.type !== 'reload') return false;
    /* the Studio's code may first load after an in-app link from a page that was itself reloaded: the entry then names that
       other page, so only a reload of this very address counts (review 2026-12-06) */
    const strip = (u: string) => u.split('#')[0];
    return strip(nav.name) === strip(window.location.href);
  } catch {
    return false;
  }
}

export default function FlagshipWriteEditController() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname() ?? '/dev/writers-studio-p4r1';
  const requested = params?.get('m') ?? null;
  const requestedSection = params?.get(SECTION_PARAM) ?? null;
  const incomingReading = params?.get(INSIGHT_READING) ?? null;
  const incomingObservation = params?.get(INSIGHT_OBSERVATION) ?? null;
  const requestedEditorialThread = params ? editorialThreadIdFrom(params) : null;
  const requestedRelationship = params ? relationshipIdFrom(params) : null;
  const incomingAction = params?.get('insightAction') ?? null;
  const attentionReturnItemId = params?.get('attentionItem') ?? null;
  const lineageReturnChapterId = params?.get('lineageChapter') ?? null;
  const lineageReturnCandidateId = params?.get('lineageCandidate') ?? null;
  const reviewReturnRun = params?.get('reviewRun') ?? null;
  const reviewReturnFinding = params?.get('reviewFinding') ?? null;
  const hasDevelopReturn = Boolean(
    params?.get('r') || params?.get('developField') || params?.get('developIntent')
  );
  const carriedInsightReturnMode: 'develop' | 'review' | null =
    reviewReturnRun && reviewReturnFinding ? 'review'
      : incomingReading && hasDevelopReturn ? 'develop'
        : null;
  const { id: appearance } = useAtmosphere();
  const initialSearch = params && params.toString() ? `?${params.toString()}` : '';

  const [phase, setPhase] = useState<Phase>('loading');
  const [message, setMessage] = useState<string | null>(null);
  /* The manuscript the section-aware room refused for want of sections: the member is shown a way in, never a wall. */
  const [wayInId, setWayInId] = useState<string | null>(null);
  const [context, setContext] = useState<ContextReady | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  /* WS-DECISION-CONTINUITY: after "Keep mine", offer (never assume) to note the decision. */
  const [keepNoteFor, setKeepNoteFor] = useState<{ sectionId: string; label: string | null } | null>(null);
  const [selectedPassage, setSelectedPassage] = useState<Pc3HeldPassage | null>(null);
  const selectedPassageRef = useRef<Pc3HeldPassage | null>(null);
  selectedPassageRef.current = selectedPassage;
  const writingRef = useRef<SectionWriting | null>(null);
  const { phase: worksPhase, works, reload: reloadWorks } = useLivingWorks();
  // H1 · R2: the seam produces the arrival; the hook only supplies the admission fact.
  const h1 = useHouseStudioH1WorkClaim(h1AdmissionNeeded(params));
  const { workId: carriedWorkId } = resolveH1Arrival(params, h1);

  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  /* A plan hand-off that has chosen the chapter to show. Restoring the writer's last place must not override it. */
  const planHandoffPlace = useRef<string | null>(null);
  const [workspaceInsight, setWorkspaceInsight] = useState<{ readingId: string; key: string } | null>(null);
  const [arrivalInsight, setArrivalInsight] = useState<CanvasInsight | null>(null);
  const [editorialThread, setEditorialThread] = useState<RebuildEditorialThread | null>(null);
  /* Conversation Stage: after Use this the passage's words are new, so the next
     question opens a new conversation (the server reasons on a frozen locus).
     The conversation that holds the still-undoable edit is kept here, so the
     new one can be shown without losing Undo, and is never pulled back over it. */
  const [heldApplicationThread, setHeldApplicationThread] = useState<RebuildEditorialThread | null>(null);
  const editorialThreadRef = useRef<RebuildEditorialThread | null>(null);
  editorialThreadRef.current = editorialThread;
  // A manuscript may be used by multiple Living Works. A manuscript-owned
  // server thread alone does not authorize reusing Work A's relational dialog
  // in Work B. This is a provisional fail-closed presentation/gesture fence,
  // not a product decision that all manuscript history is Work-local.
  const [editorialLivingWorkId, setEditorialLivingWorkId] = useState<string | null>(null);
  const [relationshipChoices, setRelationshipChoices] = useState<readonly RebuildEditorialRelationship[]>([]);
  /** Several of this Work's conversations on the passage: the writer chooses (2026-11-05). */
  const [conversationChoices, setConversationChoices] = useState<readonly RebuildEditorialThread[]>([]);
  /** While the writer is asked which conversation, the request that asked waits here for
   *  their answer, in flight, with every check from its original gesture intact. */
  type ConversationAnswer = { kind: 'thread'; thread: RebuildEditorialThread } | { kind: 'new' } | { kind: 'cancel' };
  const choiceResolverRef = useRef<((answer: ConversationAnswer) => void) | null>(null);
  const cancelConversationChoice = () => { choiceResolverRef.current?.({ kind: 'cancel' }); choiceResolverRef.current = null; };
  // Leaving Write (another room, or unmount) cancels a waiting question; nothing is sent.
  useEffect(() => () => { choiceResolverRef.current?.({ kind: 'cancel' }); choiceResolverRef.current = null; }, []);
  useEffect(() => { if (!workspaceOpen) cancelConversationChoice(); }, [workspaceOpen]);
  const [a2Relationship, setA2Relationship] = useState<A2RelationshipSummary | null>(null);
  const [a2RelationshipChoices, setA2RelationshipChoices] = useState<readonly A2RelationshipSummary[]>([]);
  const [a2RelationshipPhase, setA2RelationshipPhase] = useState<'idle' | 'loading' | 'ready' | 'unavailable'>('idle');
  const [a2RelationshipBusy, setA2RelationshipBusy] = useState(false);
  const [a2RelationshipMessage, setA2RelationshipMessage] = useState<string | null>(null);
  const [editorialReturnCandidate, setEditorialReturnCandidate] = useState<EditorialReturnCandidate | null>(null);
  const editorialReturnPreparationRef = useRef<string | null>(null);
  // One-shot [sectionId, passage] for which the writer asked to start fresh.
  const freshConversationRef = useRef<string | null>(null);
  /* Earlier conversations of the chapter whose words are no longer on the page (`earlierConversations.ts`), as the
     last lookup found them; and the one the writer reopened from that list, if any. */
  const [earlierConversations, setEarlierConversations] = useState<{ sectionId: string; items: readonly EarlierConversation[] } | null>(null);
  const [reopenedEarlierId, setReopenedEarlierId] = useState<string | null>(null);
  /* Unit 2: MAIA's last conversation in a returned chapter, offered and never opened by the Studio (`earlierConversations.ts`). */
  const [returnOffer, setReturnOffer] = useState<ReturnOffer | null>(null);
  const reopenedEarlierRef = useRef<string | null>(null);
  // A refusal notice is only safe to show under its originating Work scope,
  // even when no active A2 relationship remains in presentation state.
  const a2MessageScopeRef = useRef<string | null>(null);
  const carryChooserGen = useRef(0);
  const [carryChooser, setCarryChooser] = useState<CarryChooserState>({ kind: 'closed' });
  const [selectedCarrySource, setSelectedCarrySource] = useState<SelectedCarrySource | null>(null);
  const [carryPostureAvailable, setCarryPostureAvailable] = useState(false);
  const a2RelationshipIdRef = useRef<string | null>(null);
  // If a previously current A2 relationship cannot be reconfirmed, retain
  // its history but suspend current-use authority for this exact Living Work.
  // A client flag never proves revocation or grants server permission.
  const a2SuspendedScopeRef = useRef<string | null>(null);
  const editorialThreadIdRef = useRef<string | null>(null);
  a2RelationshipIdRef.current = a2Relationship?.id ?? null;
  editorialThreadIdRef.current = editorialThread?.threadId ?? null;
  const [editorialDraft, setEditorialDraft] = useState('');
  const [editorialDepth, setEditorialDepth] = useState<EditorialDepth>(DEFAULT_EDITORIAL_DEPTH);
  const [suggestedVersionId, setSuggestedVersionId] = useState<string | null>(null);
  // Step 3: the writer's just-sent words, shown at once while MAIA answers.
  const [pendingEditorialText, setPendingEditorialText] = useState<string | null>(null);
  const [appliedVersionId, setAppliedVersionId] = useState<string | null>(null);
  const [editorialBusy, setEditorialBusy] = useState(false);
  const [adoptionBusy, setAdoptionBusy] = useState(false);
  const [memberVersionBusy, setMemberVersionBusy] = useState(false);
  const [editorialFailure, setEditorialFailure] = useState<string | null>(null);
  const [editorialNotice, setEditorialNotice] = useState<string | null>(null);
  const [adoptionOutcome, setAdoptionOutcome] = useState<AdoptionWireOutcome | null>(null);
  const [undoMessage, setUndoMessage] = useState<string | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [sessionPosture, setSessionPosture] = useState<CurrentPostureRead>({
    resolved: false,
    reason: 'no_live_settings',
  });

  useEffect(() => {
    const sync = () => setSessionPosture(readCurrentSanctuaryPosture());
    sync();
    window.addEventListener('maia-settings-changed', sync as EventListener);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('maia-settings-changed', sync as EventListener);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const chooseSessionPosture = useCallback((sanctuary: boolean) => {
    if (typeof window === 'undefined') return;
    let current: Record<string, unknown> = {};
    const raw = window.localStorage.getItem('maia_settings');
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          setEditorialFailure('Your live privacy settings could not be read safely. Open Quick Settings before continuing.');
          return;
        }
        current = parsed as Record<string, unknown>;
      } catch {
        setEditorialFailure('Your live privacy settings could not be read safely. Open Quick Settings before continuing.');
        return;
      }
    }
    const next = { ...current, sanctuary };
    window.localStorage.setItem('maia_settings', JSON.stringify(next));
    window.dispatchEvent(new CustomEvent('maia-settings-changed', { detail: next }));
    setSessionPosture({ resolved: true, sanctuary });
    setEditorialFailure(sanctuary
      ? 'Sanctuary is on. Persistent editorial collaboration stays unavailable until you explicitly switch this session to Ordinary.'
      : null);
  }, []);

  const {
    latitude: editLatitude, setLatitude: setEditLatitude,
    mayRemoveParagraphs, setMayRemoveParagraphs,
    mayProposeImmediately, setMayProposeImmediately,
  } = useEditingLatitude(context?.manuscriptId ?? '');

  /** MAIA's standing offer to go further than the writer's Edit strength, for the passage it was made on. */
  const goFurtherOfferRef = useRef<{ text: string; options: { proposalPolicy?: ProposalPolicy; proposalRequested?: boolean; displayText?: string; teachingAnchor?: TeachingAnchor; turnShape?: TurnShape; passageAct?: PassageAct; origin?: ArrivalOriginRef; exampleOrigin?: ExampleOriginRef } | undefined; needed: EditorialLatitude; focusId: string; threadId: string | null } | null>(null);
  /** Typed "go back" (founder 2026-12-15): set after undoSuggested is defined, read by every send box. */
  const goBackByWordsRef = useRef<((typed: string) => boolean) | null>(null);
  /** Walk A 2026-12-17: "Use that" places the writer's own offered wording when MAIA has offered none since. */
  const useOwnWordingRef = useRef<((typed: string) => boolean) | null>(null);
  /* Founder 2026-12-15: typed "use that" in a passage conversation; the passage panel registers who answers it. */
  const useByWordsRef = useRef<((typed: string) => boolean) | null>(null);
  /* Founder 2026-12-15: step back from the passage to the whole Work (lib/writersStudio/stepBack.ts). Set after onMode exists. */
  const stepBackRef = useRef<((question: string) => boolean) | null>(null);
  const registerUseByWords = useCallback((handler: ((typed: string) => boolean) | null) => { useByWordsRef.current = handler; }, []);
  const focusInsightConsumed = useRef<string | null>(null);
  const autoProposalKey = useRef<string | null>(null);
  const workspaceReturn = useRef<{
    focusId: string | null;
    selectedPassage: Pc3HeldPassage | null;
    thread: RebuildEditorialThread | null;
    versionId: string | null;
    livingWorkScope: string | null;
    /** The thread above was a reopened earlier conversation: it returns as one, never as an ordinary conversation. */
    reopenedEarlierId: string | null;
  } | null>(null);
  const load = useCallback(async () => {
    setPhase('loading');
    setMessage(null);
    setWayInId(null);
    try {
      let manuscriptId = requested;
      if (!manuscriptId) {
        const list = await apiFetch('/api/sovereign/manuscripts', { method: 'GET' });
        if (list.status === 401) { setPhase('unauthorized'); return; }
        if (!list.ok) throw new Error('manuscript list');
        const body = await list.json();
        const manuscripts = Array.isArray(body?.manuscripts) ? body.manuscripts : [];
        if (manuscripts.length !== 1) {
          setPhase('error');
          setMessage('Open the Studio with a specific manuscript.');
          return;
        }
        manuscriptId = manuscripts[0].id;
      }
      if (!manuscriptId) throw new Error('manuscript identity');
      let response = await apiFetch(
        '/api/writers-studio/rebuild/context?manuscriptId=' + encodeURIComponent(manuscriptId),
      );
      if (response.status === 401) { setPhase('unauthorized'); return; }
      /* Storyteller-elder walk 2026-11-23: a helper opening a Work that is not theirs saw "could not read this manuscript just
         now", which reads as a passing fault. The server answers not_found for both "not yours" and "gone" (it never says which),
         so the page says both, honestly, and invites no retry. */
      if (response.status === 404) {
        setPhase('error');
        setMessage(NOT_YOURS_OR_GONE);
        return;
      }
      if (!response.ok) throw new Error('context');
      let body = await response.json() as ContextPayload;

      /* Imported manuscripts arrive as immutable Source first. The unified
         Write room requires a section-addressable Working Draft, so opening an
         imported manuscript is the explicit member act that initializes the
         canonical verbatim draft from the already-confirmed Source sections.
         The draft route owns composition and section identity; this controller
         never guesses structure. */
      if (body.state === 'no_draft') {
        const seed = await apiFetch(
          '/api/sovereign/manuscripts/' + encodeURIComponent(manuscriptId) + '/draft',
          { method: 'POST' },
        );
        if (seed.status === 401) { setPhase('unauthorized'); return; }
        if (!seed.ok && seed.status !== 409) throw new Error('draft seed');

        response = await apiFetch(
          '/api/writers-studio/rebuild/context?manuscriptId=' + encodeURIComponent(manuscriptId),
        );
        if (response.status === 401) { setPhase('unauthorized'); return; }
        if (!response.ok) throw new Error('context after draft seed');
        body = await response.json() as ContextPayload;
      }

      if (body.state !== 'section_aware') {
        setPhase('error');
        setMessage('This manuscript is not section-addressable yet. The Studio will not guess at its structure.');
        setWayInId(manuscriptId);
        /* A continuous draft goes straight to the Canvas, which opens it whole.
           replace(), so Back does not return to this refusal and bounce again.
           The way-in above stays rendered in case navigation does not happen. */
        const forward = writeForwardFor(body.state, manuscriptId);
        if (forward && typeof window !== 'undefined') window.location.replace(forward);
        return;
      }
      setContext(body);
      const place = resolveInitialSection(requestedSection, body.sections.map((s) => s.draftSectionId));
      setFocusId(place.sectionId);
      if (place.rewriteLocation && typeof window !== 'undefined') {
        replacePlaceAddress(locationForSection(window.location.pathname, window.location.search, place.sectionId));
      }
      setPhase('ready');
    } catch {
      setPhase('error');
      setMessage('The Writer’s Studio could not read this manuscript just now. Nothing has changed.');
    }
  }, [requested, requestedSection]);

  useEffect(() => { void load(); }, [load]);

  const focusSection = context?.sections.find((s) => s.draftSectionId === focusId) ?? null;
  const chapter = context && focusId ? chapterSpanFor(context.sections, focusId) : null;
  const visibleSections = chapter?.sections ?? (focusSection ? [focusSection] : []);
  // HOUSE-STUDIO-CIRCULATION-01R1: a carried Work is honoured only while it validates.
  const workContext = resolveSituatedWorkContext(
    worksPhase, works, context?.manuscriptId ?? null, carriedWorkId,
  );
  const work = currentWork(workContext);
  // A manuscript may be used in multiple Living Works. Its editorial chain
  // carries a manuscript ID, NOT the current LivingWork ID. No automatic
  // cross-Work relational continuity is authorized by matching Source text.
  const currentLivingWorkScope = workContext.kind === 'work' && work && context
    ? JSON.stringify([work.id, context.manuscriptId]) : null;
  const seenLivingWorkScope = useRef<string | null>(null);
  const workScopeEverEstablished = useRef(false);
  const workReentryRequired = useRef(false);
  // Client-only freshness and same-render duplicate guard for A2 metadata.
  // No Work/member authorization is inferred from these local tickets.
  const a2AsyncGenerationRef = useRef(0);
  const a2PendingGestureRef = useRef<{ scope: string; generation: number } | null>(null);
  const activeA2ScopeRef = useRef(currentLivingWorkScope);
  activeA2ScopeRef.current = currentLivingWorkScope;
  const a2StillCurrent = (scope: string | null, generation: number) => Boolean(
    scope && activeA2ScopeRef.current === scope
    && a2AsyncGenerationRef.current === generation,
  );
  if (currentLivingWorkScope && !workScopeEverEstablished.current) {
    // Initial asynchronous Work discovery is not a switch between Works.
    workScopeEverEstablished.current = true;
    seenLivingWorkScope.current = currentLivingWorkScope;
  } else if (workScopeEverEstablished.current
    && seenLivingWorkScope.current !== currentLivingWorkScope) {
    seenLivingWorkScope.current = currentLivingWorkScope;
    workReentryRequired.current = true;
    // Invalidate any former Work's pending relationship read/create before
    // its callback can alter the new Work's visible state or address.
    a2AsyncGenerationRef.current += 1;
    a2PendingGestureRef.current = null;
  }
  // The epoch is captured by each rendered author gesture. Even if a writer
  // later returns A→B→A, an old A callback is not granted new authority.
  const workGestureEpoch = a2AsyncGenerationRef.current;
  const currentContextGesture = () => activeA2ScopeRef.current === currentLivingWorkScope
    && a2AsyncGenerationRef.current === workGestureEpoch;
  const currentWorkGesture = () => Boolean(currentLivingWorkScope && currentContextGesture());
  const threadInCurrentLivingWork = Boolean(
    !workReentryRequired.current
    && currentLivingWorkScope && work && context && editorialThread
    && editorialLivingWorkId === work.id
    && editorialThread.workId === context.manuscriptId,
  );
  const scopedEditorialThread = threadInCurrentLivingWork ? editorialThread : null;
  const scopedA2Relationship = a2Relationship && work && context
    && a2Relationship.livingWorkId === work.id
    && a2Relationship.manuscriptId === context.manuscriptId
    && (!currentLivingWorkScope || a2SuspendedScopeRef.current !== currentLivingWorkScope)
    && !workReentryRequired.current ? a2Relationship : null;
  // A same-component Work switch invalidates the old conversation only in
  // presentation state. The legitimate old Work's saved history is preserved.
  useEffect(() => {
    if (!workReentryRequired.current) return;
    reopenedEarlierRef.current = null;
    setReopenedEarlierId(null);
    setReturnOffer(null);
    setEditorialThread(null);
    setHeldApplicationThread(null);
    setEditorialLivingWorkId(null);
    setEditorialDraft('');
    setSelectedPassage(null);
    setWorkspaceOpen(false);
    setWorkspaceInsight(null);
    workspaceReturn.current = null;
    setSuggestedVersionId(null);
    setAppliedVersionId(null);
    setRelationshipChoices([]);
    setConversationChoices([]);
    cancelConversationChoice();
    setA2Relationship(null);
    setA2RelationshipChoices([]);
    setA2RelationshipPhase('idle');
    setA2RelationshipMessage(null);
    setEditorialReturnCandidate(null);
    setCarryPostureAvailable(false);
    setSelectedCarrySource(null);
    setCarryChooser({ kind: 'closed' });
    setAdoptionOutcome(null);
    setUndoMessage(null);
    setVoiceNotice(null);
    setEditorialBusy(false);
    setMemberVersionBusy(false);
    setAdoptionBusy(false);
  }, [currentLivingWorkScope]);
  // Presentation-side operation identity, never a server authorization claim.
  // Recheck after awaited network acts before publishing any Save receipt.
  const memberSaveScopeRef = useRef('');
  const workingSaveAttemptRef = useRef<{ scope: string; fingerprint: string; key: string } | null>(null);
  memberSaveScopeRef.current = JSON.stringify([
    context?.manuscriptId ?? null, work?.id ?? null, focusId,
    scopedEditorialThread?.threadId ?? null, scopedEditorialThread?.locusText ?? null,
  ]);
  // A late provider reply is a presentation candidate, not authority to
  // populate whatever Work is now visible. Selection changes and an explicit
  // new gesture invalidate outstanding editorial presentation receipts.
  const editorialActScope = JSON.stringify([
    context?.manuscriptId ?? null, work?.id ?? null, focusId,
    selectedPassage?.draftSectionId ?? null, selectedPassage?.start ?? null,
    selectedPassage?.end ?? null, selectedPassage?.revisionNumber ?? null,
    selectedPassage?.text ?? null,
  ]);
  const editorialActScopeRef = useRef(editorialActScope);
  editorialActScopeRef.current = editorialActScope;
  const editorialActGenerationRef = useRef(0);
  useEffect(() => {
    editorialActGenerationRef.current += 1;
    // A previous Work's in-flight request may no longer hold this Work busy.
    setEditorialBusy(false);
  }, [editorialActScope]);

  const workContextSentence = workContext.kind === 'work'
    ? (work?.purpose ?? 'A Work you declared.')
    : workContext.kind === 'none'
      ? 'This manuscript is not yet declared as a Work.'
      : workContext.kind === 'ambiguous'
        ? `This manuscript belongs to ${workContext.works.length} Works. The Studio will not choose one for you.`
        : 'The Studio has not established this manuscript’s Work context yet.';

  const replaceA2RelationshipAddress = useCallback((relationshipId: string | null) => {
    if (typeof window === 'undefined') return;
    const next = relationshipId
      ? canvasWithRelationship(window.location.pathname, window.location.search, relationshipId)
      : canvasWithoutRelationship(window.location.pathname, window.location.search);
    replacePlaceAddress(next);
  }, []);

  const placeReturnHydrated = useRef<string | null>(null);
  /* asked once, when the Studio first mounts in this document, so a later in-app link can never inherit the reload */
  const reloadedAtArrival = useRef<boolean | null>(null);
  if (reloadedAtArrival.current === null && typeof window !== 'undefined') reloadedAtArrival.current = pageWasReloaded();
  /* Unit 3: set only when the saved place chose the chapter and nothing else named where the writer should be */
  const [livingBookmarkReturn, setLivingBookmarkReturn] = useState<{ sectionId: string; nonce: number } | null>(null);

  useEffect(() => {
    if (!context || workContext.kind !== 'work' || !work) return;
    const key = `${work.id}:${context.manuscriptId}`;
    if (placeReturnHydrated.current === key) return;

    /* An explicit address is the member's current instruction. Durable return
       fills only an absent place; it never overrides a place the member named. */
    if (requestedSection) {
      if (!focusId || !context.sections.some((section) => section.draftSectionId === focusId)) return;
      placeReturnHydrated.current = key;
      /* Unit 3: a browser reload of the page the writer was already on is not a new instruction about where to be. The
         chapter in the link is the one the Studio itself wrote there, so the writer's place in it comes back. Any hand-off
         still wins, and a link followed from elsewhere (not a reload) restores nothing (founder 2026-12-06, "Reload"). */
      if (reloadedAtArrival.current && !planHandoffPlace.current && !(incomingReading || incomingObservation || incomingAction
        || hasDevelopReturn || reviewReturnRun || attentionReturnItemId || lineageReturnChapterId || requestedEditorialThread)) {
        setLivingBookmarkReturn({ sectionId: focusId, nonce: Date.now() });
      }
      reloadedAtArrival.current = false;   // answers this arrival only: a later work or chapter link in this mount is not a reload
      void persistPlaceReturnOrdered(
        { livingWorkId: work.id, manuscriptId: context.manuscriptId },
        focusId,
      );
      return;
    }

    placeReturnHydrated.current = key;
    reloadedAtArrival.current = false;
    let cancelled = false;
    void readPlaceReturnClient({
      livingWorkId: work.id,
      manuscriptId: context.manuscriptId,
    }).then((saved) => {
      if (cancelled || !saved.ok) return;
      if (planHandoffPlace.current) return;   // a plan hand-off already chose where the writer is
      /* Unit 3: nothing named where the writer should be, so the Living Bookmark may put them back where they were in the
         chapter this return lands on: the saved place's chapter, or (no place saved yet) the chapter the Studio opened on. */
      const handedOff = Boolean(incomingReading || incomingObservation || incomingAction || hasDevelopReturn
        || reviewReturnRun || attentionReturnItemId || lineageReturnChapterId || requestedEditorialThread);
      if (!saved.sectionId) {
        if (!handedOff && focusId) setLivingBookmarkReturn({ sectionId: focusId, nonce: Date.now() });
        return;
      }
      if (!context.sections.some((section) => section.draftSectionId === saved.sectionId)) return;
      if (!handedOff) setLivingBookmarkReturn({ sectionId: saved.sectionId, nonce: Date.now() });
      setFocusId(saved.sectionId);
      writingRef.current?.goToSection(saved.sectionId);
      if (typeof window !== 'undefined') {
        replacePlaceAddress(
          locationForSection(window.location.pathname, window.location.search, saved.sectionId),
        );
      }
    });

    return () => { cancelled = true; };
  }, [context, focusId, requestedSection, work, workContext.kind]);

  useEffect(() => {
    if (!context) return;
    if (workContext.kind === 'unknown') {
      setA2RelationshipPhase('loading');
      return;
    }
    if (workContext.kind !== 'work' || !work) {
      setA2Relationship(null);
      setA2RelationshipChoices([]);
      setA2RelationshipPhase('ready');
      setA2RelationshipMessage(null);
      if (requestedRelationship) replaceA2RelationshipAddress(null);
      return;
    }

    let cancelled = false;
    const scope = { livingWorkId: work.id, manuscriptId: context.manuscriptId };
    const scopeAtRead = currentLivingWorkScope;
    const generationAtRead = a2AsyncGenerationRef.current;
    const fresh = () => !cancelled && a2StillCurrent(scopeAtRead, generationAtRead);
    if (scopeAtRead && a2SuspendedScopeRef.current === scopeAtRead) {
      // A later background list/read is not a fresh author decision and must
      // not resurrect a previously unconfirmed relationship under this Work.
      // A deliberate new creation/selection with fresh verification may
      // supersede the suspension; retained custody history is untouched.
      setA2Relationship(null);
      a2RelationshipIdRef.current = null;
      setA2RelationshipChoices([]);
      setA2RelationshipPhase('ready');
      a2MessageScopeRef.current = scopeAtRead;
      setA2RelationshipMessage('The earlier MAIA relationship is not available for current use. Begin a new relationship or explicitly check an authorized one.');
      return;
    }
    setA2RelationshipPhase('loading');
    setA2RelationshipMessage(null);

    void (async () => {
      const listed = await listA2Relationships(work.id, context.manuscriptId);
      if (!fresh()) return;
      if (!listed.ok) {
        // A failed fresh eligibility read cannot leave an old A2 current.
        a2SuspendedScopeRef.current = scopeAtRead;
        a2RelationshipIdRef.current = null;
        setA2Relationship(null);
        setA2RelationshipChoices([]);
        setA2RelationshipPhase('unavailable');
        a2MessageScopeRef.current = scopeAtRead;
        setA2RelationshipMessage('Your MAIA relationships could not be read just now. Current relationship use is unconfirmed; earlier history was not deleted.');
        return;
      }
      setA2RelationshipChoices(listed.relationships);

      let targetId = requestedRelationship;
      if (!targetId) {
        const saved = await readRelationshipReturnClient(scope);
        if (!fresh()) return;
        targetId = saved.ok ? saved.relationshipId : null;
      }

      if (!targetId) {
        setA2Relationship(null);
        setA2RelationshipPhase('ready');
        // "Nothing begun yet" is a settled answer for THIS Work, not an absent
        // one. Without this the view receives 'idle', never offers Begin with
        // MAIA, and Suggest an edit refuses with no way forward.
        a2MessageScopeRef.current = scopeAtRead;
        return;
      }

      const addressed = await readA2Relationship(targetId);
      if (!fresh()) return;
      if (
        !addressed.ok
        || addressed.relationship.id !== targetId
        || addressed.relationship.livingWorkId !== work.id
        || addressed.relationship.manuscriptId !== context.manuscriptId
      ) {
        // Neither manuscript similarity nor the current Work can authorize
        // a substituted or no-longer-confirmed relationship on auto-return.
        a2SuspendedScopeRef.current = scopeAtRead;
        a2RelationshipIdRef.current = null;
        setA2Relationship(null);
        // The specific saved return was refused. Leave fresh author-driven
        // Begin available without activating this unverified old relationship.
        setA2RelationshipPhase('ready');
        a2MessageScopeRef.current = scopeAtRead;
        setA2RelationshipMessage('That MAIA relationship is not available for this Work. Earlier history was not deleted. You may begin a new relationship.');
        if (requestedRelationship) replaceA2RelationshipAddress(null);
        else void clearRelationshipReturnClient(scope);
        return;
      }

      a2SuspendedScopeRef.current = null;
      a2RelationshipIdRef.current = addressed.relationship.id;
      setA2Relationship(addressed.relationship);
      setA2RelationshipPhase('ready');
      if (!requestedRelationship) replaceA2RelationshipAddress(addressed.relationship.id);
      void writeRelationshipReturnClient(scope, addressed.relationship.id);
    })();

    return () => { cancelled = true; };
  }, [
    context,
    requestedRelationship,
    replaceA2RelationshipAddress,
    work,
    workContext.kind,
  ]);

  useEffect(() => {
    const threadId = a2Relationship?.latestEditorialThreadId;
    if (!threadId || !context || !work || workContext.kind !== 'work'
      || !currentLivingWorkScope || workReentryRequired.current) return;

    const relationshipId = a2Relationship.id;
    const preparationKey = JSON.stringify([currentLivingWorkScope, relationshipId, threadId]);
    if (editorialReturnPreparationRef.current === preparationKey) return;

    const scopeAtRead = currentLivingWorkScope;
    const generationAtRead = a2AsyncGenerationRef.current;
    let cancelled = false;
    const stillCurrent = () => !cancelled
      && activeA2ScopeRef.current === scopeAtRead
      && a2AsyncGenerationRef.current === generationAtRead
      && a2RelationshipIdRef.current === relationshipId
      && !workReentryRequired.current;

    void (async () => {
      let sectionId = requestedSection && context.sections.some(
        (section) => section.draftSectionId === requestedSection,
      ) ? requestedSection : focusId;

      // Durable place is part of the return proof. A URL-named section remains
      // the writer's explicit instruction; otherwise the server-owned place wins.
      if (!requestedSection) {
        const saved = await readPlaceReturnClient({
          livingWorkId: work.id,
          manuscriptId: context.manuscriptId,
        });
        if (!stillCurrent()) return;
        if (saved.ok && saved.sectionId && context.sections.some(
          (section) => section.draftSectionId === saved.sectionId,
        )) {
          sectionId = saved.sectionId;
        }
      }

      if (!stillCurrent() || !sectionId || !context.sections.some(
        (section) => section.draftSectionId === sectionId,
      )) return;

      if (sectionId !== focusId) {
        setFocusId(sectionId);
        writingRef.current?.goToSection(sectionId);
        if (typeof window !== 'undefined') {
          replacePlaceAddress(
            locationForSection(window.location.pathname, window.location.search, sectionId),
          );
        }
      }
      editorialReturnPreparationRef.current = preparationKey;
      setEditorialReturnCandidate({
        scope: scopeAtRead,
        relationshipId,
        threadId,
        sectionId,
      });
    })();

    return () => { cancelled = true; };
  }, [
    a2Relationship?.id,
    a2Relationship?.latestEditorialThreadId,
    context,
    currentLivingWorkScope,
    focusId,
    requestedSection,
    work,
    workContext.kind,
  ]);

  // A fresh, server-returned A2 relationship is metadata for THIS Work only.
  // It does not import any manuscript-global editorial thread or MAIA turn.
  const admitFreshA2Relationship = (relationship: A2RelationshipSummary) => {
    if (workReentryRequired.current) {
      // Clear all former Work context before lifting the presentation fence.
      reopenedEarlierRef.current = null;
      setReopenedEarlierId(null);
      setReturnOffer(null);
      setEditorialThread(null);
      setHeldApplicationThread(null);
      setEditorialLivingWorkId(null);
      setEditorialDraft('');
      setSelectedPassage(null);
      setWorkspaceOpen(false);
      setWorkspaceInsight(null);
      workspaceReturn.current = null;
      setSuggestedVersionId(null);
      setAppliedVersionId(null);
      setRelationshipChoices([]);
    setConversationChoices([]);
      setCarryPostureAvailable(false);
      setSelectedCarrySource(null);
      carryChooserGen.current += 1;
      setCarryChooser({ kind: 'closed' });
      setAdoptionOutcome(null);
      setUndoMessage(null);
      setVoiceNotice(null);
      setEditorialFailure(null);
      setEditorialNotice(null);
      setEditorialBusy(false);
      setMemberVersionBusy(false);
      setAdoptionBusy(false);
      workReentryRequired.current = false;
    }
    // Only a fresh Work+manuscript-matched protected response can restore
    // local selection; active revocation still belongs to the server.
    a2SuspendedScopeRef.current = null;
    a2RelationshipIdRef.current = relationship.id;
    setA2Relationship(relationship);
    setA2RelationshipChoices((choices) =>
      choices.some((item) => item.id === relationship.id) ? choices : [...choices, relationship]);
    setA2RelationshipPhase('ready');
    setA2RelationshipMessage(null);
  };

  const beginA2Relationship = useCallback(async () => {
    if (!context || !work || workContext.kind !== 'work' || !currentLivingWorkScope
      || !currentWorkGesture() || a2RelationshipBusy
      || a2PendingGestureRef.current?.scope === currentLivingWorkScope) return;
    const scopeAtGesture = currentLivingWorkScope;
    const generation = ++a2AsyncGenerationRef.current;
    a2PendingGestureRef.current = { scope: scopeAtGesture, generation };
    const current = () => a2StillCurrent(scopeAtGesture, generation)
      && a2PendingGestureRef.current?.generation === generation;
    setA2RelationshipBusy(true);
    setA2RelationshipMessage(null);
    try {
      const out = await createA2Relationship(work.id, context.manuscriptId);
      if (!current()) return;
      if (!out.ok || out.relationship.livingWorkId !== work.id
        || out.relationship.manuscriptId !== context.manuscriptId) {
        a2MessageScopeRef.current = scopeAtGesture;
        setA2RelationshipMessage('The Studio could not verify a new MAIA relationship for this Work. Nothing was opened.');
        return;
      }
      // A deliberate current-Work gesture plus matching protected response
      // may admit A2 metadata, never the prior Work's manuscript dialogue.
      admitFreshA2Relationship(out.relationship);
      replaceA2RelationshipAddress(out.relationship.id);
      void writeRelationshipReturnClient(
        { livingWorkId: work.id, manuscriptId: context.manuscriptId },
        out.relationship.id,
      );
    } catch {
      if (current()) {
        a2MessageScopeRef.current = scopeAtGesture;
        setA2RelationshipMessage('The MAIA relationship could not be confirmed. Nothing was opened.');
      }
    } finally {
      if (current()) {
        a2PendingGestureRef.current = null;
        setA2RelationshipBusy(false);
      }
    }
  }, [a2RelationshipBusy, context, currentLivingWorkScope, replaceA2RelationshipAddress,
    work, workContext.kind, workGestureEpoch]);

  const chooseA2Relationship = useCallback(async (relationshipId: string) => {
    if (!context || !work || workContext.kind !== 'work' || !currentLivingWorkScope
      || !currentWorkGesture() || !relationshipId || a2RelationshipBusy
      || a2PendingGestureRef.current?.scope === currentLivingWorkScope) return;
    const scopeAtGesture = currentLivingWorkScope;
    const generation = ++a2AsyncGenerationRef.current;
    a2PendingGestureRef.current = { scope: scopeAtGesture, generation };
    const current = () => a2StillCurrent(scopeAtGesture, generation)
      && a2PendingGestureRef.current?.generation === generation;
    const recheckingCurrent = a2RelationshipIdRef.current === relationshipId;
    // The existing pending-gesture ticket blocks Send/carry during this
    // fresh check. Preserve the last confirmed B on a misbound *candidate*
    // reply, but retire B if its own requested ID becomes unavailable.
    setA2RelationshipBusy(true);
    setA2RelationshipMessage(null);
    try {
      const out = await readA2Relationship(relationshipId);
      if (!current()) return;
      if (!out.ok || out.relationship.id !== relationshipId
        || out.relationship.livingWorkId !== work.id
        || out.relationship.manuscriptId !== context.manuscriptId) {
        // A failed check of *the active ID* retires its current-use selection.
        // An unrelated/mismatched candidate must never replace a previously
        // verified active B or be silently written as a return target.
        if (recheckingCurrent && a2RelationshipIdRef.current === relationshipId
          && (!out.ok || (out.relationship.id === relationshipId
            && (out.relationship.livingWorkId !== work.id
              || out.relationship.manuscriptId !== context.manuscriptId)))) {
          a2SuspendedScopeRef.current = scopeAtGesture;
          a2RelationshipIdRef.current = null;
          setA2Relationship(null);
          // Keep the verified "Begin new" affordance accessible. A previously
          // retained ID is still not carried into any MAIA request.
          setA2RelationshipPhase('ready');
          setSelectedCarrySource(null);
          carryChooserGen.current += 1;
          setCarryChooser({ kind: 'closed' });
          setCarryPostureAvailable(false);
        }
        a2MessageScopeRef.current = scopeAtGesture;
        setA2RelationshipMessage(!out.ok && out.reason === 'unreadable'
          ? 'That MAIA relationship is not available for use until its status can be confirmed. Earlier history was not deleted.'
          : 'That MAIA relationship is not available for this Work.');
        return;
      }
      admitFreshA2Relationship(out.relationship);
      replaceA2RelationshipAddress(out.relationship.id);
      void writeRelationshipReturnClient(
        { livingWorkId: work.id, manuscriptId: context.manuscriptId },
        out.relationship.id,
      );
    } catch {
      if (current()) {
        if (recheckingCurrent && a2RelationshipIdRef.current === relationshipId) {
          a2SuspendedScopeRef.current = scopeAtGesture;
          a2RelationshipIdRef.current = null;
          setA2Relationship(null);
          setA2RelationshipPhase('ready');
          setSelectedCarrySource(null);
          carryChooserGen.current += 1;
          setCarryChooser({ kind: 'closed' });
          setCarryPostureAvailable(false);
        }
        a2MessageScopeRef.current = scopeAtGesture;
        setA2RelationshipMessage('That MAIA relationship is not available for use until its status can be confirmed. Earlier history was not deleted.');
      }
    } finally {
      if (current()) {
        a2PendingGestureRef.current = null;
        setA2RelationshipBusy(false);
      }
    }
  }, [a2RelationshipBusy, context, currentLivingWorkScope, replaceA2RelationshipAddress,
    work, workContext.kind, workGestureEpoch]);

  const leaveA2Relationship = useCallback(() => {
    if (!currentWorkGesture()) return;
    // A deliberate Leave invalidates outstanding reads and writes of this
    // relationship even if the corresponding network request later succeeds.
    a2AsyncGenerationRef.current += 1;
    a2PendingGestureRef.current = null;
    setA2RelationshipBusy(false);
    if (context && work && workContext.kind === 'work') {
      void clearRelationshipReturnClient({
        livingWorkId: work.id,
        manuscriptId: context.manuscriptId,
      });
    }
    setA2Relationship(null);
    setA2RelationshipMessage(null);
    replaceA2RelationshipAddress(null);
  }, [context, replaceA2RelationshipAddress, work, workContext.kind,
    workGestureEpoch]);

  useEffect(() => {
    carryChooserGen.current += 1;
    setCarryChooser({ kind: 'closed' });
    setSelectedCarrySource(null);
  }, [a2Relationship?.id, editorialThread?.threadId, focusId, context?.manuscriptId, workspaceOpen]);

  useEffect(() => {
    const allowed = Boolean(
      workspaceOpen
      && scopedA2Relationship
      && scopedEditorialThread
      && !workReentryRequired.current
      && sessionPosture.resolved
      && !sessionPosture.sanctuary
    );
    setCarryPostureAvailable(allowed);
    if (!allowed) {
      carryChooserGen.current += 1;
      setCarryChooser({ kind: 'closed' });
    }
  }, [workspaceOpen, scopedA2Relationship, scopedEditorialThread, sessionPosture]);

  const editorialScope = JSON.stringify([
    context?.manuscriptId,
    focusId,
    selectedPassage?.draftSectionId === focusId ? selectedPassage.text : null,
  ]);

  const suggestedVersion = scopedEditorialThread
    ? exactVersion(scopedEditorialThread, suggestedVersionId ?? scopedEditorialThread.headVersionId)
    : null;
  const lastMaiaEditorialTurn = scopedEditorialThread
    ? [...scopedEditorialThread.turns].reverse().find((turn) => turn.speaker === 'maia') ?? null
    : null;


  const settleWriting = useCallback(async (): Promise<boolean> => {
    const writing = writingRef.current;
    if (!writing) return true;

    const blocked = () => writing.sections.some((section) => {
      const status = writing.statusOf(section.id);
      return status === 'conflict' || status === 'error';
    });

    if (blocked()) {
      setEditorialFailure('Your latest writing needs attention before MAIA reads or changes the Work.');
      return false;
    }

    writing.flushPending();
    const deadline = Date.now() + 5000;
    while (writing.hasUnsavedWork()) {
      if (blocked() || Date.now() > deadline) {
        setEditorialFailure('Your latest writing is not safely settled yet. MAIA will wait rather than read an older copy.');
        return false;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return true;
  }, []);

  const clearEditorial = useCallback(() => {
    reopenedEarlierRef.current = null;
    setReopenedEarlierId(null);
    setEditorialThread(null);
    setConversationChoices([]);
    cancelConversationChoice();
    setHeldApplicationThread(null);
    setEditorialLivingWorkId(null);
    if (typeof window !== 'undefined') {
      // A same-address replaceState can trigger App Router reconciliation after
      // the canvas has already moved to a new section. Use the shared no-op-aware
      // place publisher so clearing an editorial thread cannot snap the writer
      // back to a stale section address.
      replacePlaceAddress(canvasWithoutEditorialThread(
        window.location.pathname,
        window.location.search,
      ));
    }
    setRelationshipChoices([]);
    setConversationChoices([]);
    setSuggestedVersionId(null);
    setAppliedVersionId(null);
    setAdoptionOutcome(null);
    setEditorialFailure(null);
    setEditorialNotice(null);
    setUndoMessage(null);
    setVoiceNotice(null);
  }, []);

  const focusWritingSection = useCallback((sectionId: string) => {
    if (!currentContextGesture()) return;
    if (sectionId !== focusId) {
      clearEditorial();
      setSelectedPassage(null);
    }
    setFocusId(sectionId);
    if (context && work && workContext.kind === 'work') {
      void persistPlaceReturnOrdered(
        { livingWorkId: work.id, manuscriptId: context.manuscriptId },
        sectionId,
      );
    }
    if (typeof window !== 'undefined') {
      replacePlaceAddress(locationForSection(window.location.pathname, window.location.search, sectionId));
    }
  }, [focusId, clearEditorial, context, work, workContext.kind, workGestureEpoch]);

  const holdPassage = useCallback((section: RebuildSection, start: number, end: number, text: string) => {
    if (!currentContextGesture()) return;
    const revisionNumber = writingRef.current?.currentRevisionId() ?? context?.version ?? 0;
    // A conversation belongs to its own passage, not to the whole section: a
    // different passage here must not show that conversation's replies.
    const binding = editorialThread && section.draftSectionId === focusId
      ? resolveEditorialReturnBinding(editorialThread, writingRef.current?.bodyOf(section.draftSectionId) ?? section.body)
      : null;
    // A re-hold of the same passage rewritten by the writer's own apply keeps the
    // conversation and its Undo; a different passage still clears it.
    const appliedWording = editorialThread && appliedVersionId
      ? exactVersion(editorialThread, appliedVersionId)?.wording ?? null
      : null;
    if (reholdClearsConversation({
      sameSection: section.draftSectionId === focusId,
      hasThread: Boolean(editorialThread),
      binding,
      start,
      end,
      actInFlight: adoptionBusy || memberVersionBusy,
      appliedWording,
      heldText: text,
    })) clearEditorial();
    setFocusId(section.draftSectionId);
    setSelectedPassage({
      draftSectionId: section.draftSectionId,
      start,
      end,
      text,
      revisionNumber,
    });
    if (context && work && workContext.kind === 'work') {
      void persistPlaceReturnOrdered(
        { livingWorkId: work.id, manuscriptId: context.manuscriptId },
        section.draftSectionId,
      );
    }
    if (typeof window !== 'undefined') {
      replacePlaceAddress(locationForSection(window.location.pathname, window.location.search, section.draftSectionId));
    }
  }, [context, focusId, clearEditorial, editorialThread, appliedVersionId, adoptionBusy, memberVersionBusy, work, workContext.kind, workGestureEpoch]);

  /* A plan step opened from Develop. Develop leaves only a step id; the words come from the writer's saved plan and are located in the text AS IT IS NOW.
     Exactly one match is held (the desk then does the rest: propose, Use it, Undo). Anything else opens the chapter and says so. Nothing is written here. */
  /* The plan step that brought the writer to this passage. Only a pointer: when the desk records an apply on this section,
     its authorization is offered to the plan, and the SERVER decides whether it belongs to the step. Never marks a step resolved. */
  const [planStepHere, setPlanStepHere] = useState<{ planId: string; stepId: string; sectionId: string; start: number; end: number; preexisting: string | null } | null>(null);
  const offeredLinks = useRef(new Set<string>());
  const [openDeskForHeld, setOpenDeskForHeld] = useState(false);
  useEffect(() => {
    if (!openDeskForHeld || !planStepHere) return;
    if (selectedPassage?.draftSectionId !== planStepHere.sectionId || selectedPassage.start !== planStepHere.start) return;
    setOpenDeskForHeld(false);
    openWorkspaceRef.current?.();
  }, [openDeskForHeld, planStepHere, selectedPassage]);
  /* Design 1B amendment 2 · open-desk: the passage handed over from the Develop conversation opens the desk once it is actually held. */
  const [deskForPassage, setDeskForPassage] = useState<{ sectionId: string; start: number } | null>(null);
  useEffect(() => {
    if (!deskForPassage) return;
    if (selectedPassage?.draftSectionId !== deskForPassage.sectionId || selectedPassage.start !== deskForPassage.start) return;
    setDeskForPassage(null);
    openWorkspaceRef.current?.();
  }, [deskForPassage, selectedPassage]);
  const handoffSeq = useRef(0);
  useEffect(() => { if (planStepHere && focusId && focusId !== planStepHere.sectionId) setPlanStepHere(null); }, [focusId, planStepHere]);
  useEffect(() => {
    const app = editorialThread?.application;
    if (!planStepHere || !context || !app || app.undone || focusId !== planStepHere.sectionId) return;
    if (app.authorizationId === planStepHere.preexisting) return;
    const key = `${planStepHere.planId}:${planStepHere.stepId}:${app.authorizationId}`;
    if (offeredLinks.current.has(key)) return;
    offeredLinks.current.add(key);
    void linkStepClient(context.manuscriptId, planStepHere.planId, planStepHere.stepId, app.authorizationId)
      .then((r) => { if (r === 'unreachable') offeredLinks.current.delete(key); });   // retried on the next change; a refusal is final
  }, [editorialThread, planStepHere, context, focusId]);

  // Idempotent by construction: the id is removed as it is read, so a repeated hand-off is a NEW hand-off and a reload is not a second one.
  // The listener is stable for the manuscript; everything that changes between renders is read through refs, so an unrelated
  // re-render can never cancel a pending hand-off. Only the writer's LATEST hand-off may act (decideHandoff: superseded).
  const openWorkspaceRef = useRef<(() => void) | null>(null);
  // The hand-off's own notice. Not the shared editorialFailure, which Work arrival and thread restoration clear.
  const [planHandoffNotice, setPlanHandoffNotice] = useState<string | null>(null);   // assigned where openWorkspace is declared, further down
  const handoffLive = useRef({ context, work, workKind: workContext.kind, holdPassage, focusWritingSection });
  handoffLive.current = { context, work, workKind: workContext.kind, holdPassage, focusWritingSection };
  const handoffManuscriptId = context?.manuscriptId ?? null;
  useEffect(() => {
    if (!handoffManuscriptId) return;
    let mounted = true;
    const consume = () => {
      const L = handoffLive.current;
      if (!L.context || L.context.manuscriptId !== handoffManuscriptId || !L.work || L.workKind !== 'work' || workReentryRequired.current) return;
      let stepId: string | null = null;
      try { stepId = window.sessionStorage.getItem(PLAN_HANDOFF_KEY(handoffManuscriptId)); } catch { /* none */ }
      if (!stepId) return;
      try { window.sessionStorage.removeItem(PLAN_HANDOFF_KEY(handoffManuscriptId)); } catch { /* ignore */ }
      const mine = ++handoffSeq.current;
      const sid = stepId;
      void fetchPlan(handoffManuscriptId).then(async (view) => {
        if (!mounted) return;
        const C = handoffLive.current;
        if (!C.context || C.context.manuscriptId !== handoffManuscriptId) return;
        const ctx = C.context;
        // The text THIS editor holds — never a fallback copy. No editor yet means "not ready", not "clean".
        const bodyHere = (id: string) => writingRef.current?.bodyOf(id);
        const stepChapter = view?.plan?.steps.find((x) => x.id === sid)?.chapterId;
        const localDigests = new Map<string, string>();
        /* The editor already holds each section WITHOUT its stored heading prefix (RebuildSection.body: "exact stored prefix removed"),
           which is exactly the server's projection (splitStoredSection(...).body). Fingerprint it as it is; splitting it again fails. */
        if (stepChapter && bodyHere(stepChapter) !== undefined) localDigests.set(stepChapter, await sha256Hex(bodyHere(stepChapter)!));
        if (!mounted) return;
        const d = decideHandoff({
          seq: mine, latestSeq: handoffSeq.current, view, stepId: sid,
          sectionIds: ctx.sections.map((x) => x.draftSectionId),
          saveStateOf: (id) => writingRef.current?.statusOf(id),
          bodyOf: (id) => bodyHere(id) ?? '',
          localDigestOf: (id) => localDigests.get(id),
        });
        if (d.kind === 'superseded') return;
        if (d.kind === 'refuse') {
          if (d.focusSectionId) {
            // The editor follows its OWN active section: move it too, exactly as a rail click does (focus + goToSection).
            planHandoffPlace.current = d.focusSectionId;
            setLivingBookmarkReturn(null);   // Unit 3: a hand-off that lands late still wins over the Living Bookmark
            C.focusWritingSection(d.focusSectionId);
            if (writingRef.current && writingRef.current.activeId !== d.focusSectionId) writingRef.current.goToSection(d.focusSectionId);
          }
          setPlanHandoffNotice(HANDOFF_REFUSAL_COPY[d.reason]);
          return;
        }
        setPlanHandoffNotice(null);
        const section = ctx.sections.find((x) => x.draftSectionId === d.sectionId)!;
        planHandoffPlace.current = d.sectionId;
        setLivingBookmarkReturn(null);
        if (writingRef.current && writingRef.current.activeId !== d.sectionId) writingRef.current.goToSection(d.sectionId);
        C.holdPassage(section, d.start, d.end, d.text);
        // A change already applied on this thread before the hand-off is not this step's change.
        setPlanStepHere({ planId: view!.plan!.id, stepId: sid, sectionId: d.sectionId, start: d.start, end: d.end,
          preexisting: editorialThreadRef.current?.application?.authorizationId ?? null });
        // The writer asked to WORK ON this passage: the desk opens once the held passage is in state (see the effect below).
        setOpenDeskForHeld(true);
        // Only after the passage is actually held may an open step become 'working'; the server applies it only if still open.
        if (d.markWorking) void editPlanClient(handoffManuscriptId, view!.plan!.id, [{ id: sid, status: 'working', ifStatus: 'open' }]);
      });
    };
    /* Design 1B amendment 2 · `open-desk`: the passage the writer was discussing with MAIA in Develop. Held only if its exact words occur
       once in a saved chapter here; otherwise the chapter opens and says why. Nothing changes until the writer acts at the desk. */
    const consumePassage = () => {
      const L = handoffLive.current;
      if (!L.context || L.context.manuscriptId !== handoffManuscriptId || !L.work || L.workKind !== 'work' || workReentryRequired.current) return;
      let raw: string | null = null;
      try { raw = window.sessionStorage.getItem(PASSAGE_HANDOFF_KEY(handoffManuscriptId)); } catch { /* none */ }
      const handoff = decodePassageHandoff(raw);
      if (!raw) return;
      const ctx = L.context;
      const d = handoff
        ? decidePassageHandoff({ handoff, sectionIds: ctx.sections.map((x) => x.draftSectionId),
            saveStateOf: (id) => writingRef.current?.statusOf(id), bodyOf: (id) => writingRef.current?.bodyOf(id) })
        : { kind: 'refuse' as const, reason: 'missing' as const };
      if (d.kind === 'refuse' && d.reason === 'not_ready') return;          // the editor is still opening: keep the key, try on the next signal
      try { window.sessionStorage.removeItem(PASSAGE_HANDOFF_KEY(handoffManuscriptId)); } catch { /* ignore */ }
      const focus = d.kind === 'hold' ? d.sectionId : d.focusSectionId;
      if (focus) {
        planHandoffPlace.current = focus;
        setLivingBookmarkReturn(null);
        L.focusWritingSection(focus);
        if (writingRef.current && writingRef.current.activeId !== focus) writingRef.current.goToSection(focus);
      }
      if (d.kind === 'refuse') { setPlanHandoffNotice(PASSAGE_HANDOFF_REFUSAL_COPY[d.reason]); return; }
      setPlanHandoffNotice(null);
      const section = ctx.sections.find((x) => x.draftSectionId === d.sectionId)!;
      L.holdPassage(section, d.start, d.end, d.text);
      setDeskForPassage({ sectionId: d.sectionId, start: d.start });
      /* The passage MAIA took the writer to lands fully in view above the panel (founder walk 2026-12-15). */
      window.setTimeout(() => revealPassageText(d.text), 450);
    };
    consume();
    consumePassage();
    window.addEventListener(PLAN_HANDOFF_EVENT, consume);
    window.addEventListener(PASSAGE_HANDOFF_EVENT, consumePassage);
    window.addEventListener(PLAN_HANDOFF_EVENT, consumePassage);
    return () => { mounted = false; window.removeEventListener(PLAN_HANDOFF_EVENT, consume); window.removeEventListener(PASSAGE_HANDOFF_EVENT, consumePassage); window.removeEventListener(PLAN_HANDOFF_EVENT, consumePassage); };
  }, [handoffManuscriptId]);
  // A Work that becomes ready AFTER the id was left (context/work load late) still receives it.
  useEffect(() => { if (context && work && workContext.kind === 'work') { try { window.dispatchEvent(new Event(PLAN_HANDOFF_EVENT)); } catch { /* ignore */ } } }, [context, work, workContext.kind]);

  const bindEditorialThread = useCallback((thread: RebuildEditorialThread, options?: { reopenedEarlier?: boolean }): boolean => {
    // The server-owned thread must belong to the active manuscript as well as
    // its section. Matching paragraph text and a URL thread ID are insufficient.
    if (!context || !focusId || !thread.workId || !work
      || workContext.kind !== 'work' || workReentryRequired.current
      || !currentWorkGesture()
      || thread.workId !== context.manuscriptId
      || thread.targetSectionId !== focusId) {
      setEditorialFailure('That revision conversation could not be verified against the active Work and section. Nothing was changed.');
      return false;
    }

    const live = writingRef.current?.bodyOf(focusId) ?? focusSection?.body ?? '';
    /* ⭐ A conversation whose accepted edit stands on the page is bound to THAT wording (founder 2026-12-03). It is
       asked first: the original's characters usually survive inside the accepted edit, and binding to them would
       hold half of the passage. The return rule below is unchanged for every other case.
       ⛔ Only when the SERVER found that wording in place (`atItsPlace === true`); a legacy edit with no snapshot
       keeps the return rule. ⛔ And only when the writer is holding exactly that wording, or holding nothing in this
       section: a writer who selected OTHER words (the original typed again elsewhere, or part of the passage) keeps
       their own selection and the return rule decides, refusals included (review 2026-12-03). */
    const heldHere = selectedPassageRef.current?.draftSectionId === focusId ? selectedPassageRef.current.text : null;
    const standingNow = thread.application?.atItsPlace === true ? standingAppliedWording(thread) : null;
    const standingWanted = standingNow !== null && (heldHere === null || heldHere === standingNow);
    const standingPlace = !standingWanted || standingNow === null ? null
      : standingNow === live ? { start: 0, end: Array.from(live).length } : passagePlaceAfterUndo(live, standingNow);
    /* ⭐ The server could not confirm the passage's place, but the wording is on the page exactly once (walk
       2026-12-04). The conversation is given back so its history is not lost: `placeUnconfirmedBinding`.
       ⛔ Only when the writer is holding EXACTLY those words. The hold is given current offsets for the words they
       already selected; no other words are chosen for them, and nothing can be applied in this conversation while
       the place is unconfirmed. */
    const unconfirmedPlace = placeUnconfirmedBinding(thread, heldHere, live);
    const returnBinding = standingNow !== null && standingPlace
      ? { source: 'active_application' as const, text: standingNow, start: standingPlace.start, end: standingPlace.end }
      : unconfirmedPlace
        ? { source: 'place_unconfirmed' as const, ...unconfirmedPlace }
        : resolveEditorialReturnBinding(thread, live);
    /* ⭐ The writer reopened this conversation from the chapter's earlier ones, and its words are not on the page:
       it is shown to read and continue, bound to NO passage. Nothing is held for it and nothing can be applied.
       ⛔ Only by that act of the writer. Every other bind without a place is refused, as before. */
    const reopened = options?.reopenedEarlier === true && !returnBinding;
    if (!returnBinding && !reopened) {
      setEditorialFailure('This conversation’s original or actively applied passage is no longer uniquely present here. Nothing was changed.');
      return false;
    }
    reopenedEarlierRef.current = reopened ? thread.threadId : null;
    /* A conversation is open now: the offer has done its work, or the writer chose another. */
    setReturnOffer(null);
    setReopenedEarlierId(reopened ? thread.threadId : null);
    if (reopened) setSelectedPassage(null);
    if (returnBinding && (returnBinding.text !== live || returnBinding.source === 'active_application')) {
      setSelectedPassage({
        draftSectionId: focusId,
        start: returnBinding.start,
        end: returnBinding.end,
        text: returnBinding.text,
        revisionNumber: writingRef.current?.currentRevisionId() ?? context?.version ?? 0,
      });
    }

    // An editor-local tag protects presentation of an explicitly bound thread.
    // It is NOT server proof that this transcript belongs to LivingWork.id.
    setEditorialLivingWorkId(work.id);
    const previous = editorialThreadRef.current;
    /* Which conversation's Undo stays reachable beside this one: `heldApplication.ts` (founder 2026-12-03). */
    /* ⛔ Not beside a reopened earlier conversation (review 2026-12-05): another conversation's turns would be shown
       there as "about the previous wording" with a live Undo, which is untrue of it and can change the page. That
       conversation's Undo is reached from its own passage, as always. */
    if (reopened) setHeldApplicationThread(null);
    else setHeldApplicationThread((held) => nextHeldApplication({ previous, incoming: thread, held }));
    setEditorialThread(thread);
    if (typeof window !== 'undefined') {
      window.history.replaceState(
        null,
        '',
        canvasWithEditorialThread(
          window.location.pathname,
          window.location.search,
          thread.threadId,
        ),
      );
    }
    setSuggestedVersionId(thread.headVersionId);
    setAppliedVersionId(thread.application && !thread.application.undone ? thread.application.versionId : null);
    setRelationshipChoices([]);
    setConversationChoices([]);
    setEditorialFailure(null);
    return true;
  }, [focusId, focusSection, context?.version, context?.manuscriptId, work?.id,
    workContext.kind, workGestureEpoch]);

  useEffect(() => {
    const candidate = editorialReturnCandidate;
    if (!candidate || !focusId || candidate.sectionId !== focusId
      || candidate.scope !== currentLivingWorkScope
      || scopedA2Relationship?.id !== candidate.relationshipId
      || workReentryRequired.current
      || scopedEditorialThread?.threadId === candidate.threadId
      // Already held beside a newer conversation: re-binding it would hide
      // MAIA's latest answer (production walk, 2026-11-05).
      || heldApplicationThread?.threadId === candidate.threadId) return;

    const scopeAtRead = currentLivingWorkScope;
    const generationAtRead = a2AsyncGenerationRef.current;
    let cancelled = false;
    void readBoundEditorialThread(
      candidate.threadId,
      candidate.sectionId,
      candidate.relationshipId,
    ).then((out) => {
      if (cancelled
        || activeA2ScopeRef.current !== scopeAtRead
        || a2AsyncGenerationRef.current !== generationAtRead
        || a2RelationshipIdRef.current !== candidate.relationshipId
        || workReentryRequired.current) return;
      setEditorialReturnCandidate(null);
      if (!out.ok) {
        if (out.reason !== 'locus_mismatch') {
          setEditorialFailure('The Studio found saved revision history for this Work but could not verify it for the returned section. Nothing was opened or changed.');
        }
        return;
      }
      /* The chapter's conversations, read once on return, so the earlier ones are listed under More from the first
         act and not only after a new passage is chosen (walk 2026-12-06: the list was empty after a return).
         Read-only: no MAIA call, nothing opened. */
      const sectionAtRead = candidate.sectionId;
      const listing = discoverEditorialRelationships(sectionAtRead);
      // Return exists to keep an applied edit undoable (f0b2a6001, #2048). With one, it opens as before.
      const app = out.thread.application;
      const undoable = Boolean(app && !app.undone && app.canUndo);
      if (undoable) bindEditorialThread(out.thread);
      /* ⛔ Not tied to this effect's `cancelled`: clearing the candidate above re-runs the effect, and its cleanup
         would drop the answer (walk 2026-12-06: the offer never appeared). The Work, relationship and generation
         checks below are what make an answer stale; a chapter change is caught where the offer is shown. */
      void listing.then((found) => {
        if (!found.ok
          || activeA2ScopeRef.current !== scopeAtRead
          || a2AsyncGenerationRef.current !== generationAtRead
          || a2RelationshipIdRef.current !== candidate.relationshipId
          || workReentryRequired.current) return;
        const bodyNow = writingRef.current?.bodyOf(sectionAtRead);
        if (typeof bodyNow === 'string') {
          setEarlierConversations({ sectionId: sectionAtRead, items: earlierConversationsOffPage(found.relationships, bodyNow) });
        }
        /* ⭐ Unit 2 (founder 2026-12-06): without an undoable edit the conversation is no longer dropped. It is
           OFFERED. ⛔ Never opened here: #2048 stands, and opening is the writer's click. */
        if (!undoable) setReturnOffer(returnOfferFor(found.relationships, out.thread.threadId, sectionAtRead));
      });
    });

    return () => { cancelled = true; };
  }, [
    bindEditorialThread,
    currentLivingWorkScope,
    editorialReturnCandidate,
    focusId,
    scopedA2Relationship?.id,
    scopedEditorialThread?.threadId,
    heldApplicationThread?.threadId,
  ]);

  useEffect(() => {
    if (!requestedEditorialThread || !focusId || !currentLivingWorkScope) return;
    // The legacy editorial thread is bound to a manuscript, not a LivingWork.
    // A URL may name valid history but cannot authorize its relational context
    // in this Work. Hold until the backend can attest that exact relation.
    // Once a verified conversation is bound the URL's thread no longer decides
    // anything: withdraw this notice rather than let it sit over MAIA's reply.
    // (The address can also lag a bind, so a mismatch then is not a refusal.)
    // Nor is a thread the live address has already dropped: leaving one
    // conversation must not flag the next passage as unverified.
    if (scopedEditorialThread || !addressStillNames(requestedEditorialThread)) {
      setEditorialFailure((current) => current === UNVERIFIED_URL_THREAD ? null : current);
      return;
    }
    setEditorialFailure(UNVERIFIED_URL_THREAD);
  }, [requestedEditorialThread, focusId, currentLivingWorkScope, scopedEditorialThread?.threadId]);

  const chooseConversation = useCallback((threadId: string) => {
    const chosen = conversationChoices.find((t) => t.threadId === threadId);
    if (!chosen || !choiceResolverRef.current) return;
    choiceResolverRef.current({ kind: 'thread', thread: chosen });
  }, [conversationChoices]);
  const startNewFromChoice = useCallback(() => {
    choiceResolverRef.current?.({ kind: 'new' });
  }, []);

  const chooseRelationship = useCallback((_threadId: string) => {
    // Even explicit selection of an older manuscript thread is not an
    // independently verified LivingWork-specific grant. Do not interpret a
    // matching paragraph or current A2 relationship as thread ownership.
    setEditorialFailure('This manuscript conversation cannot be resumed here until its Living Work context is independently verified. No saved history was changed.');
  }, []);

  const startNewEditorial = useCallback(async (stillCurrent: () => boolean): Promise<RebuildEditorialThread | null> => {
    if (!focusId || !context || !work || workContext.kind !== 'work'
      || workReentryRequired.current || !currentWorkGesture() || !stillCurrent()) return null;
    if (!scopedA2Relationship) {
      setEditorialFailure('We haven’t started on this Work together yet. Start with me, and I’ll pick this up. I haven’t sent anything.');
      return null;
    }
    if (!(await settleWriting()) || !currentWorkGesture() || !stillCurrent()) return null;
    const posture = readCurrentSanctuaryPosture();
    if (!stillCurrent() || !posture.resolved || posture.sanctuary) return null;
    const passage = selectedPassage?.draftSectionId === focusId ? selectedPassage : null;
    const revision = writingRef.current?.currentRevisionId() ?? context.version;
    const opened = passage
      ? await openBoundEditorialPassage(focusId, { start: passage.start, end: passage.end }, revision, posture, scopedA2Relationship.id)
      : await openBoundEditorialThread(focusId, posture, scopedA2Relationship.id);

    const postureAfterOpen = readCurrentSanctuaryPosture();
    if (!stillCurrent() || !postureAfterOpen.resolved || postureAfterOpen.sanctuary) return null;
    if (!opened.ok) {
      setEditorialFailure(opened.reason === 'sanctuary_unavailable'
        ? 'Editorial revision is unavailable in Sanctuary. Nothing was changed.'
        : opened.reason === 'relationship_required' || opened.reason === 'origin_unavailable'
          ? 'Choose and confirm the current MAIA relationship for this Living Work before opening a revision conversation. Nothing was written.'
        : 'MAIA couldn’t open this conversation just now. Your words are just as you left them. Please ask again.');
      return null;
    }

    return bindEditorialThread(opened.thread) ? opened.thread : null;
  }, [focusId, context, work, workContext.kind, selectedPassage, settleWriting,
    bindEditorialThread, scopedA2Relationship, workGestureEpoch]);

  const resolveEditorialForAct = useCallback(async (stillCurrent: () => boolean): Promise<RebuildEditorialThread | null> => {
    if (!focusId || !focusSection || !work || workContext.kind !== 'work'
      || workReentryRequired.current || !currentWorkGesture() || !stillCurrent()) return null;
    const desired = selectedPassage?.draftSectionId === focusId ? selectedPassage.text : focusSection.body;

    // The writer asked for a new conversation here: do not resume one.
    if (freshConversationRef.current === JSON.stringify([focusId, desired])) {
      freshConversationRef.current = null;
      return startNewEditorial(stillCurrent);
    }

    /* The conversation on the stage is still THE conversation when the wanted text is its original passage or the
       wording its own standing edit put on the page (founder 2026-12-02: a conversation continues across an accepted
       edit). Anything else is a different passage and is resolved below, as before. */
    if (scopedEditorialThread?.targetSectionId === focusId
      && (conversationIsAbout(scopedEditorialThread, desired)
        /* The earlier conversation the writer reopened, while they hold nothing here (`earlierConversations.ts`). */
        || reopenedEarlierAllows(reopenedEarlierRef.current, scopedEditorialThread.threadId,
          selectedPassage?.draftSectionId === focusId))) {
      return scopedEditorialThread;
    }
    if (editorialThread && !scopedEditorialThread) return null;

    const found = await discoverEditorialRelationships(focusId);
    if (!stillCurrent()) return null;
    if (!found.ok) {
      setEditorialFailure('The Studio could not check your existing revision conversations just now.');
      return null;
    }

    /* A conversation is offered back for its original passage, as always, AND for the wording its own standing
       accepted edit put on the page (founder 2026-12-03: "Yes, offer it back"; live walk the same day: after one
       hand-typed word, selecting the accepted words opened a new conversation and MAIA had lost the thread).
       The server read the page for `standingWording`; the same rules as before then apply: one verified
       conversation is continued, several are put to the writer, and "start a new conversation" still starts one. */
    /* What the rule below cannot offer: conversations whose words are no longer on the page. Listed for the writer
       under More; never opened for them (founder 2026-12-05). */
    setEarlierConversations({
      sectionId: focusId,
      items: earlierConversationsOffPage(found.relationships, writingRef.current?.bodyOf(focusId) ?? focusSection.body),
    });
    const matching = found.relationships.filter((relationship) => relationship.locusText === desired
      || (typeof relationship.standingWording === 'string' && relationship.standingWording === desired));
    setRelationshipChoices([]);
    setConversationChoices([]);
    if (matching.length === 0) return startNewEditorial(stillCurrent);

    // Discovery is manuscript-global and carries no Living Work provenance, so
    // a match is never resumed on its own say-so. The server's origin record
    // decides: a thread opened under THIS Work's relationship verifies and is
    // resumed; an older manuscript-global thread does not.
    if (scopedA2Relationship) {
      /* Founder ruling 2026-11-05 (chooser): several conversations on one passage are
         lawful and THE WRITER DECIDES which to continue (relationships.ts: auto-picking
         "most recent" is itself a defect). Verify every one that belongs to this Work;
         one → continue it; several → ask, latest first, nothing chosen for the writer. */
      const verified: RebuildEditorialThread[] = [];
      for (const candidate of matching) {
        const out = await readBoundEditorialThread(candidate.threadId, focusId, scopedA2Relationship.id);
        if (!stillCurrent()) return null;
        if (out.ok) verified.push(out.thread);
      }
      if (verified.length === 1) {
        return bindEditorialThread(verified[0]!) ? verified[0]! : null;
      }
      if (verified.length > 1) {
        const byLatest = (t: RebuildEditorialThread) => t.turns.at(-1)?.at ?? '';
        cancelConversationChoice();
        setConversationChoices([...verified].sort((x, y) => byLatest(y).localeCompare(byLatest(x))));
        const answer = await new Promise<ConversationAnswer>((resolve) => { choiceResolverRef.current = resolve; });
        choiceResolverRef.current = null;
        setConversationChoices([]);
        if (answer.kind === 'cancel' || !stillCurrent()) return null;
        if (answer.kind === 'new') return startNewEditorial(stillCurrent);
        return bindEditorialThread(answer.thread) ? answer.thread : null;
      }
    }

    // Founder ruling 2026-11-01: an unverified older conversation must not
    // block the passage. Open a new conversation in this Living Work beside
    // it; the older one is neither read, reused nor modified.
    const opened = await startNewEditorial(stillCurrent);
    if (opened) {
      setEditorialNotice('An earlier conversation about this passage exists from before this Work had its own MAIA context. It was left untouched; this is a new conversation.');
    }
    return opened;
  }, [focusId, focusSection, selectedPassage, editorialThread, scopedEditorialThread,
    scopedA2Relationship, work?.id, workContext.kind, startNewEditorial, bindEditorialThread,
    workGestureEpoch]);

  const openCarryChooser = useCallback(() => {
    if (!workspaceOpen || !scopedA2Relationship || !scopedEditorialThread
      || editorialBusy || workReentryRequired.current || !currentWorkGesture()) return;
    const posture = readCurrentSanctuaryPosture();
    if (!posture.resolved || posture.sanctuary) {
      setCarryPostureAvailable(false);
      carryChooserGen.current += 1;
      setCarryChooser({ kind: 'closed' });
      return;
    }
    const relationshipId = scopedA2Relationship.id;
    const receiverThreadId = scopedEditorialThread.threadId;
    const scopeAtRequest = editorialActScopeRef.current;
    const generation = ++carryChooserGen.current;
    setCarryChooser({ kind: 'loading', relationshipId, receiverThreadId, generation });
    void readEligibleCarrySources(relationshipId, receiverThreadId).then((out) => {
      if (
        generation !== carryChooserGen.current
        || workReentryRequired.current
        || editorialActScopeRef.current !== scopeAtRequest
        || a2RelationshipIdRef.current !== relationshipId
        || editorialThreadIdRef.current !== receiverThreadId
      ) return;
      if (!out.ok) {
        setCarryChooser({ kind: 'unavailable', relationshipId, receiverThreadId, generation });
        return;
      }
      setCarryChooser({ kind: 'ready', relationshipId, receiverThreadId, generation, sources: out.sources });
    });
  }, [workspaceOpen, scopedA2Relationship, scopedEditorialThread, editorialBusy,
    workGestureEpoch]);

  const closeCarryChooser = useCallback(() => {
    carryChooserGen.current += 1;
    setCarryChooser({ kind: 'closed' });
  }, []);

  const selectCarrySource = useCallback((source: EligibleCarrySource) => {
    if (carryChooser.kind !== 'ready' || workReentryRequired.current
      || !currentWorkGesture()) return;
    const relationshipId = scopedA2Relationship?.id ?? null;
    const receiverThreadId = scopedEditorialThread?.threadId ?? null;
    if (
      !relationshipId
      || !receiverThreadId
      || carryChooser.relationshipId !== relationshipId
      || carryChooser.receiverThreadId !== receiverThreadId
      || !carryChooser.sources.some((candidate) => candidate.sourceEpisodeSequence === source.sourceEpisodeSequence)
    ) return;
    setSelectedCarrySource({ ...source, relationshipId, receiverThreadId });
    carryChooserGen.current += 1;
    setCarryChooser({ kind: 'closed' });
  }, [carryChooser, scopedA2Relationship?.id, scopedEditorialThread?.threadId,
    workGestureEpoch]);

  const removeCarrySource = useCallback(() => setSelectedCarrySource(null), []);

  /**
   * KEEP MY WORDS (founder standard 2026-11-23). The writer's own message goes onto the
   * page they are on, exactly as written, after a blank line — through the same writing
   * queue as typing, so it is saved, versioned and undoable like any keystroke of theirs.
   * ⛔ Refused (nothing changed) while that section has unsaved typing in flight: the
   * editor would otherwise hold its own text over the appended words.
   */
  const keepWordsOnPage = useCallback((text: string): KeepWordsResult => (
    placeWordsOnSection(writingRef.current, focusId, text)
  ), [focusId]);

  const sendEditorial = useCallback(async (
    requestText?: string,
    requestOptions?: { proposalPolicy?: ProposalPolicy; proposalRequested?: boolean; displayText?: string; teachingAnchor?: TeachingAnchor; turnShape?: TurnShape; passageAct?: PassageAct; origin?: ArrivalOriginRef; exampleOrigin?: ExampleOriginRef },
  ): Promise<boolean> => {
    // displayText belongs to the local author-facing Craft presentation only.
    // It is neither a persistable author-turn field nor server authority.
    const typed = (requestText ?? editorialDraft).trim();
    if (!typed) return false;
    /* ⛔ "Plain" is `isPlainSpokenRequest`, not `!requestOptions`: every send from the quiet Talk line carries options
       (at least `proposalPolicy: 'allow'`), so the by-words routes below were unreachable there (founder walk 2026-12-17). */
    const plainSpoken = isPlainSpokenRequest(requestOptions);
    /* Step back ("Develop") stays on the legacy editorial-box route: it writes the passage and question to sessionStorage, and
       the Sanctuary posture of a quiet-Talk send has not been proven for that. Use that / Go back below are safe for a spoken send:
       "Use that" refuses Sanctuary itself, and Go back needs a change made in this conversation, which Sanctuary cannot hold. */
    if (!requestOptions) {
      const stepping = asksToStepBack(typed);
      if (stepping && stepBackRef.current?.(stepping.question)) { goFurtherOfferRef.current = null; setEditorialDraft(''); return true; }
    }
    /* The writer's own quoted wording first, when it is newer than any version MAIA offered (else it returns false). */
    if (plainSpoken && useOwnWordingRef.current?.(typed)) { goFurtherOfferRef.current = null; setEditorialDraft(''); return true; }
    if (plainSpoken && useByWordsRef.current?.(typed)) { goFurtherOfferRef.current = null; setEditorialDraft(''); return true; }
    /* "Use that. Let's move on." The example goes to the page for the writer to accept there; "Let's move on" waits in the box. */
    const both = plainSpoken ? splitUseThenMoveOn(typed) : null;
    if (both && useByWordsRef.current?.(both.use)) { goFurtherOfferRef.current = null; setEditorialDraft('Let’s move on'); return true; }
    if (plainSpoken && goBackByWordsRef.current?.(typed)) {
      goFurtherOfferRef.current = null;
      if (requestText === undefined) setEditorialDraft('');
      return true;
    }
    /* Founder 2026-12-15: MAIA's "Shall we explore a more substantial rewrite?" is answered by the writer's own short "yes",
       typed in this box OR said in the quiet Talk line. It asks again with the SAME words and options, at the strength that would
       fit, for this one request. Any other message clears the offer. The saved Edit strength is not changed.
       ⛔ "Plain" is `isPlainSpokenRequest`, not `!requestOptions`: every send from the conversation panel carries options
       (at least `proposalPolicy: 'allow'`), so the old test made the yes unreachable there (founder walk 2026-12-17). */
    const offer = goFurtherOfferRef.current;
    goFurtherOfferRef.current = null;
    const goingFurther = offer !== null && offer.focusId === focusId && offer.threadId === (scopedEditorialThread?.threadId ?? null)
      && plainSpoken && acceptsGoFurther(typed);
    const text = goingFurther ? offer!.text : typed;
    /* Founder 2026-12-18: ordinary conversation is discussion only; an explicit request or the plain "yes" keeps proposals on. */
    const lastMaiaWords = scopedEditorialThread ? ([...scopedEditorialThread.turns].reverse().find((turn) => turn.speaker === 'maia')?.body ?? null) : null;
    const options = goingFurther ? offer!.options : ordinaryTalkOptions(requestOptions, typed, invitesWording(lastMaiaWords));
    const latitudeForTurn: EditorialLatitude = goingFurther ? offer!.needed : editLatitude;
    if (goingFurther && requestText === undefined) setEditorialDraft('');
    if (editorialBusy) {
      // A refusal the writer cannot see reads as a dead button, and this one was silent: a request that
      // reached here while MAIA was replying simply vanished (re-walk 2026-12-01). The Write view now
      // holds such requests instead of sending them; this line is for any path that still arrives.
      setEditorialFailure(BUSY_REFUSAL);
      return false;
    }
    if (!focusId || !context || !work || !currentWorkGesture()) {
      // A refusal the writer cannot see reads as a dead button.
      setEditorialFailure('I can’t see this passage just now. Select it again, or reopen the Work, and ask me again. I haven’t sent anything, and your writing is untouched.');
      return false;
    }
    // A current or formerly current A2 that failed a fresh check is not an
    // invitation to silently fall through to manuscript-global legacy send.
    if (currentLivingWorkScope && (
      a2SuspendedScopeRef.current === currentLivingWorkScope
      || a2PendingGestureRef.current?.scope === currentLivingWorkScope
    )) {
      setEditorialFailure('The MAIA relationship is not available for current use or is being checked. Confirm a relationship for this Work before sending; your writing remains here.');
      return false;
    }
    // A manuscript may remain the same while the Living Work changes. Never
    // launch a new request with an earlier Work's MAIA thread or context.
    if (workReentryRequired.current || (editorialThread && !scopedEditorialThread)) {
      setEditorialFailure('This is a different Living Work. The earlier MAIA conversation is not shared automatically. Reenter through an authorized Work relationship.');
      return false;
    }

    // The writing queue is fresher than the parent context during a pending
    // save. A context-only scope can wrongly treat an older MAIA response as
    // current after the writer changes the Source without a context reload.
    const writingAtGesture = writingRef.current;
    const bodyAtGesture = writingAtGesture?.bodyOf(focusId);
    const revisionAtGesture = writingAtGesture?.currentRevisionId();
    const unsettled = (writing: SectionWriting) => writing.hasUnsavedWork()
      || ['dirty', 'saving', 'conflict', 'error'].includes(writing.statusOf(focusId));
    if (!writingAtGesture || typeof bodyAtGesture !== 'string'
      || !Number.isSafeInteger(revisionAtGesture) || Number(revisionAtGesture) < 0
      || unsettled(writingAtGesture)) {
      setEditorialFailure('Finish or reconcile your current manuscript writing before MAIA reads this passage. No editorial request was sent.');
      return false;
    }
    const heldAtGesture = selectedPassage?.draftSectionId === focusId ? selectedPassage : null;
    if (heldAtGesture
      && (heldAtGesture.revisionNumber !== revisionAtGesture
        || Array.from(bodyAtGesture).slice(heldAtGesture.start, heldAtGesture.end).join('') !== heldAtGesture.text)) {
      /* The hold's place or revision is out of date (the writer typed elsewhere, or an autosave moved the revision).
         If the held words are the bound conversation's own passage and still stand on the page exactly once, the
         conversation is still about exactly those words, so the message goes. This matters since Undo began holding
         the passage for the writer: they selected nothing and cannot be told to "select the current passage".
         ⛔ Any other stale hold is refused as before: changed words, a passage that is gone or occurs twice, or a hold
         that is not this conversation's. The hold is NOT rewritten here; changing it mid-send would restart this act. */
      const stillTheConversationsPassage = scopedEditorialThread?.targetSectionId === focusId
        && conversationIsAbout(scopedEditorialThread, heldAtGesture.text)
        && passagePlaceAfterUndo(bodyAtGesture, heldAtGesture.text) !== null;
      if (!stillTheConversationsPassage) {
        /* The hold WAS this conversation's passage and the page no longer reads it (the writer changed those words by
           hand). They may have selected nothing, so they are told what happened, not that "the selection changed". */
        setEditorialFailure(scopedEditorialThread?.targetSectionId === focusId
          && conversationIsAbout(scopedEditorialThread, heldAtGesture.text)
          && !bodyAtGesture.includes(heldAtGesture.text)
          ? 'The words this conversation is about have changed on your page. Select the passage as it reads now to go on with MAIA.'
          : 'The selected manuscript words or revision changed. Select the current passage before requesting MAIA.');
        return false;
      }
    }
    const scopeAtGesture = editorialActScopeRef.current;
    const generation = ++editorialActGenerationRef.current;
    // The manuscript may move inside the write queue without a React context
    // rerender. That invalidates this reply, but the SAME author request must
    // still retire its own busy indicator. A different Work/new request must not.
    const sameVisibleRequest = () => editorialActScopeRef.current === scopeAtGesture
      && editorialActGenerationRef.current === generation;
    const stillCurrent = () => sameVisibleRequest()
      && currentWorkGesture()
      && !(currentLivingWorkScope && (
        a2SuspendedScopeRef.current === currentLivingWorkScope
        || a2PendingGestureRef.current?.scope === currentLivingWorkScope
      ))
      && writingRef.current !== null
      && writingRef.current.bodyOf(focusId) === bodyAtGesture
      && writingRef.current.currentRevisionId() === revisionAtGesture
      && !unsettled(writingRef.current);

    setEditorialBusy(true);
    setPendingEditorialText(text);
    setEditorialFailure(null);
    setAdoptionOutcome(null);
    // An Undo note is news only until the writer speaks again.
    setUndoMessage(null);
    setVoiceNotice(null);

    try {
      const thread = await resolveEditorialForAct(stillCurrent);
      if (!thread || !stillCurrent()) return false;
      const desired = selectedPassage?.draftSectionId === focusId
        ? selectedPassage.text : focusSection?.body ?? '';
      const reopenedEarlier = reopenedEarlierAllows(reopenedEarlierRef.current, thread.threadId,
        selectedPassage?.draftSectionId === focusId);
      if (thread.workId !== context.manuscriptId
        || thread.targetSectionId !== focusId || !(conversationIsAbout(thread, desired) || reopenedEarlier)) {
        setEditorialFailure('I couldn’t match our conversation to this exact Work and passage, so I haven’t sent anything. Select the passage again and I’ll pick it up.');
        return false;
      }
      const posture = readCurrentSanctuaryPosture();
      if (!stillCurrent() || !posture.resolved || posture.sanctuary) {
        if (stillCurrent()) setEditorialFailure('Sanctuary is on, or you haven’t chosen how I should hold this yet, so I haven’t sent anything. Your passage is unchanged.');
        return false;
      }
      // The current writer act MUST contain ONLY the authored text. Any
      // register, pedagogy or model policy is server-owned and never stored as
      // another sentence apparently spoken by the author in ask_turns.
      const exactWords = text;
      // An explicit "suggest an edit" gesture travels as structured proposal
      // scope (mayProposeImmediately below), never as appended author wording.
      const proposalRequested = options?.proposalRequested === true;
      const carry = selectedCarrySource
        && a2Relationship
        && selectedCarrySource.relationshipId === a2Relationship.id
        && selectedCarrySource.receiverThreadId === thread.threadId
        ? {
            kind: 'prior_maia_editorial_turn' as const,
            sourceEpisodeSequence: selectedCarrySource.sourceEpisodeSequence,
          }
        : undefined;
      if (selectedCarrySource && !carry) setSelectedCarrySource(null);
      if (carry) setSelectedCarrySource(null);

      const outcome = await sendBoundEditorialTurn(
        thread.threadId,
        focusId,
        exactWords,
        posture,
        {
          latitude: latitudeForTurn,
          mayRemoveParagraphs,
          mayProposeImmediately: mayProposeImmediately || proposalRequested,
        },
        {
          // Keep display-safe writer wording out of the orchestration/API
          // options. The client has no durable display-text custody contract.
          /* ⛔ A reopened earlier conversation has no passage on the page: MAIA is asked to reply only, so no card is
             made for wording that could go nowhere. */
          ...(reopenedEarlier ? { proposalPolicy: 'reply_only' as const }
            : options?.proposalPolicy ? { proposalPolicy: options.proposalPolicy } : {}),
          responseDepth: editorialDepth,
          ...(options?.teachingAnchor ? { teachingAnchor: options.teachingAnchor } : {}),
          ...(options?.turnShape ? { turnShape: options.turnShape } : {}),
          ...(options?.passageAct ? { passageAct: options.passageAct } : {}),
          ...(options?.origin ? { origin: options.origin } : {}),
          ...(options?.exampleOrigin ? { exampleOrigin: options.exampleOrigin } : {}),
          ...(a2Relationship ? { relationshipId: a2Relationship.id } : {}),
          ...(carry ? { carry } : {}),
        },
      );

      // A slow provider may complete after sign-out, focus change, Work switch,
      // privacy withdrawal, or a live writing-queue edit without context reload.
      // Never publish an obsolete reply as guidance on the current Source.
      if (!stillCurrent()) {
        if (sameVisibleRequest()) setEditorialFailure('MAIA’s earlier reply was withheld because the current Work, relationship, passage or writing could not be reconfirmed. No change was applied.');
        return false;
      }
      const currentPosture = readCurrentSanctuaryPosture();
      if (!currentPosture.resolved || currentPosture.sanctuary) {
        setEditorialFailure('The session privacy posture changed during MAIA’s response. The old response was not shown.');
        return false;
      }
      if (!outcome.ok && outcome.reason === 'unavailable' && outcome.detail === TRANSPORT_DROPPED) {
        // Ask the server before telling the writer anything (WS-F1, applied to the passage path).
        const reread = await readBoundEditorialThread(thread.threadId, focusId, a2Relationship?.id ?? null)
          .catch(() => null);
        if (!stillCurrent()) return false;
        const after = reread?.ok && reread.thread.threadId === thread.threadId ? reread.thread : null;
        const delivery = deliveryAfterDrop(thread.turns.length, after, exactWords);
        const publishable = after !== null && mayPublishEditorialResponse({
          scope: scopeAtGesture, generation, threadId: thread.threadId,
          workId: context.manuscriptId, sectionId: focusId,
        }, {
          scope: editorialActScopeRef.current,
          generation: editorialActGenerationRef.current,
          posture: readCurrentSanctuaryPosture(),
        }, after);
        if ((delivery === 'answered' || delivery === 'held') && publishable) setEditorialThread(after);
        if (delivery === 'answered' && publishable) {
          if (!requestText) setEditorialDraft('');
          return true;
        }
        setEditorialFailure(delivery === 'held' ? PASSAGE_HELD_AFTER_DROP : PASSAGE_UNCONFIRMED_AFTER_DROP);
        return false;
      }
      /* Walk 2026-12-03 (item 2): when the server kept the writer's turn and the screen now shows it in the conversation,
         the same words must not also stay in the box they were typed in (it read as unsent, and invited sending twice).
         True only when the adopted thread itself holds that turn as the writer's. */
      let wordsShownInConversation = false;
      if (!outcome.ok && typeof outcome.memberTurnIndex === 'number') {
        /* P0-A (#1800, E0 walk 2026-11-23): the server KEPT the writer's turn and refused only
           MAIA's reply. The screen must show what the server holds. Left stale, the thread
           looked empty: the writer's question vanished from view, and the panel's "MAIA opens"
           step fired on a thread that was not new, so its "couldn't start" note replaced the
           real reason. Only the exact thread named in this request is adopted. */
        const reread = await readBoundEditorialThread(thread.threadId, focusId, a2Relationship?.id ?? null)
          .catch(() => null);
        if (!stillCurrent()) return false;
        if (reread?.ok && reread.thread.threadId === thread.threadId && mayPublishEditorialResponse({
          scope: scopeAtGesture, generation, threadId: thread.threadId,
          workId: context.manuscriptId, sectionId: focusId,
        }, {
          scope: editorialActScopeRef.current,
          generation: editorialActGenerationRef.current,
          posture: readCurrentSanctuaryPosture(),
        }, reread.thread)) {
          setEditorialThread(reread.thread);
          /* ⛔ Only for an edit that was too big (review 2026-12-03): sending the same words again gets the same
             answer. After a passing failure ("please try again") the words stay in the box to send again. */
          wordsShownInConversation = outcome.reason === 'scope_refused' && wordsHeldInThread(reread.thread, outcome.memberTurnIndex);
        }
      }
      if (!outcome.ok) {
        if (outcome.reason === 'scope_refused') {
          if (outcome.scope?.wholeParagraphsRemoved) {
            setEditorialFailure(
              `This revision would remove ${outcome.scope.wholeParagraphsRemoved} whole paragraph${outcome.scope.wholeParagraphsRemoved === 1 ? '' : 's'}. Paragraph-removal proposals are a separate permission in Preferences. Nothing was changed.`,
            );
          } else if (isEditorialLatitude(outcome.scope?.wouldPassAtLatitude)) {
            /* Founder 2026-12-15: an offer to go further, answered in conversation, not a detour to Preferences. */
            goFurtherOfferRef.current = { text, options, needed: outcome.scope.wouldPassAtLatitude, focusId, threadId: thread.threadId };
            setEditorialFailure(editFurtherOffer(latitudeForTurn, outcome.scope.wouldPassAtLatitude));
          } else {
            setEditorialFailure(outcome.voice?.note
              ?? outcome.detail
              ?? editTooStrongNoFitMessage(latitudeForTurn));
          }
        } else if (outcome.reason === 'sanctuary_unavailable') {
          setEditorialFailure('Editorial revision is unavailable in Sanctuary. Nothing was changed.');
        } else if (outcome.reason === 'accountability_unresolved') {
          setEditorialFailure('MAIA may have received the passage, but Soullab could not confirm the disclosure record. The response was withheld. Nothing was applied, and this request will not be retried automatically.');
        } else if (outcome.detail === 'quote_not_in_text') {
          // A CODE from the server, never prose: the copy below is this client's own.
          // On a questions-only Work the stopped quote is wording MAIA should not have offered: say why, kindly.
          setEditorialFailure(work?.maiaRevisionsPaused === true ? QUOTE_HELD_FOR_QUESTIONS_ONLY_DETAIL : QUOTE_NOT_IN_TEXT_DETAIL);
        } else {
          // Server detail is for developers, never the writer (design pass 2026-11-05: a raw
          // "unknown field(s) … carry no standing here" reached the screen).
          if (outcome.detail) console.warn('[editorial/turn] refused:', outcome.detail);
          setEditorialFailure('MAIA couldn’t answer that just now. Nothing was changed. Please try again.');
        }
        /* The return value tells the composer whether the writer's words landed (`clearWhenSent`), not whether MAIA
           answered: the refusal is said by the message set above. */
        return wordsShownInConversation;
      }

      if (!mayPublishEditorialResponse({
        scope: scopeAtGesture, generation, threadId: thread.threadId,
        workId: context.manuscriptId, sectionId: focusId,
      }, {
        scope: editorialActScopeRef.current,
        generation: editorialActGenerationRef.current,
        posture: currentPosture,
      }, outcome.thread)) {
        setEditorialFailure('An earlier MAIA response no longer belongs to the active Work and passage. It was not shown.');
        return false;
      }
      setEditorialThread(outcome.thread);
      setVoiceNotice(outcome.voice?.note ?? null);
      // A "still busy" refusal raised while this request was in flight has nothing left to say once it lands.
      setEditorialFailure((current) => (current === BUSY_REFUSAL ? null : current));
      if (outcome.producedVersionId) setSuggestedVersionId(outcome.producedVersionId);
      if (!requestText) setEditorialDraft('');
      return true;
    } catch (error) {
      // A thrown send must not vanish silently: say so, and keep the writer's words.
      console.warn('[editorial/turn] send failed:', error);
      if (sameVisibleRequest()) setEditorialFailure('MAIA couldn’t answer that just now. Nothing was changed. Your words are still here.');
      return false;
    } finally {
      if (sameVisibleRequest()) setEditorialBusy(false);
    }
  }, [
    focusId,
    context,
    work,
    focusSection,
    selectedPassage,
    editorialDraft,
    editorialBusy,
    scopedEditorialThread,
    editorialThread,
    resolveEditorialForAct,
    editorialDepth,
    editLatitude,
    mayRemoveParagraphs,
    mayProposeImmediately,
    a2Relationship,
    selectedCarrySource,
    workGestureEpoch,
  ]);


  /**
   * R2 "MAIA opens" (O1(a)). Fired ONLY by the writer's deliberate gesture (entering the
   * conversation room on a passage), never by selection or mount. Resolves the thread the
   * way `sendEditorial` does, and asks MAIA to speak first ONLY when the thread has no
   * turns. One opening per thread: a ref remembers every thread already opened here.
   */
  const openedThreadsRef = useRef<Set<string>>(new Set());
  const openingInFlightRef = useRef(false);
  const [openingFailure, setOpeningFailure] = useState<string | null>(null);
  /** Resolves true once a request was sent (its outcome is then on screen), false when the
   *  opening was not attempted, so the conversation never claims MAIA is reading when nothing
   *  was sent. */
  const openWithMaia = useCallback(async (): Promise<boolean> => {
    const notOpened = (why: string) => {
      if (process.env.NODE_ENV !== 'production') console.info('[ws-opening] not opened:', why);
      return false;
    };
    if (openingInFlightRef.current || editorialBusy) return notOpened('busy');
    if (!focusId || !context || !work || !currentWorkGesture() || !scopedA2Relationship) return notOpened('no work or relationship');
    if (workReentryRequired.current || (editorialThread && !scopedEditorialThread)) return notOpened('thread out of scope');
    const writing = writingRef.current;
    const body = writing?.bodyOf(focusId);
    const revision = writing?.currentRevisionId();
    if (!writing || typeof body !== 'string' || !Number.isSafeInteger(revision)
      || writing.hasUnsavedWork()
      || ['dirty', 'saving', 'conflict', 'error'].includes(writing.statusOf(focusId))) return notOpened('writing not saved');
    const posture0 = readCurrentSanctuaryPosture();
    if (!posture0.resolved || posture0.sanctuary) return notOpened('posture');

    const scopeAtGesture = editorialActScopeRef.current;
    const generation = ++editorialActGenerationRef.current;
    const sameVisibleRequest = () => editorialActScopeRef.current === scopeAtGesture
      && editorialActGenerationRef.current === generation;
    const stillCurrent = () => sameVisibleRequest()
      && currentWorkGesture()
      && writingRef.current !== null
      && writingRef.current.bodyOf(focusId) === body
      && writingRef.current.currentRevisionId() === revision
      && !writingRef.current.hasUnsavedWork();

    openingInFlightRef.current = true;
    setEditorialBusy(true);
    setOpeningFailure(null);
    setEditorialFailure(null);
    try {
      const thread = await resolveEditorialForAct(stillCurrent);
      if (!thread || !stillCurrent()) return notOpened('no thread');
      const desired = selectedPassage?.draftSectionId === focusId
        ? selectedPassage.text : focusSection?.body ?? '';
      if (thread.workId !== context.manuscriptId
        || thread.targetSectionId !== focusId || thread.locusText !== desired) return notOpened('thread is for another passage');
      // A conversation that already has turns is resumed, never opened a second time.
      if (thread.turns.length !== 0 || openedThreadsRef.current.has(thread.threadId)) return notOpened('thread already has turns');
      const posture = readCurrentSanctuaryPosture();
      if (!stillCurrent() || !posture.resolved || posture.sanctuary) return notOpened('changed before sending');
      openedThreadsRef.current.add(thread.threadId);
      const outcome = await openEditorialConversation(
        thread.threadId, focusId, posture, scopedA2Relationship.id,
        { scope: { latitude: editLatitude, mayRemoveParagraphs }, responseDepth: editorialDepth },
      );
      if (!stillCurrent()) return true;
      const after = readCurrentSanctuaryPosture();
      if (!after.resolved || after.sanctuary) return true;
      if (!outcome.ok) {
        setOpeningFailure(outcome.reason === 'sanctuary_unavailable'
          ? 'Sanctuary is on, so I didn’t start this conversation. I haven’t sent anything.'
          : outcome.reason === 'accountability_unresolved'
            ? 'MAIA may have received the passage, but Soullab could not confirm the record, so her words were withheld.'
            : 'MAIA couldn’t start this conversation just now. Nothing was changed.');
        // Allow an explicit Try again for a failure that wrote nothing.
        if (outcome.reason !== 'accountability_unresolved') openedThreadsRef.current.delete(thread.threadId);
        return true;
      }
      if (!mayPublishEditorialResponse({
        scope: scopeAtGesture, generation, threadId: thread.threadId,
        workId: context.manuscriptId, sectionId: focusId,
      }, {
        scope: editorialActScopeRef.current,
        generation: editorialActGenerationRef.current,
        posture: after,
      }, outcome.thread)) return true;
      setEditorialThread(outcome.thread);
      return true;
    } finally {
      openingInFlightRef.current = false;
      if (sameVisibleRequest()) setEditorialBusy(false);
    }
  }, [focusId, context, work, focusSection, selectedPassage, editorialBusy, editorialThread,
    scopedEditorialThread, scopedA2Relationship, resolveEditorialForAct, editLatitude,
    mayRemoveParagraphs, editorialDepth, workGestureEpoch]);

  // An explicit author STOP immediately retires this browser's current
  // editorial response generation. Existing HTTP work may already have
  // reached the server, but may not be presented against the current Work
  // after the stop. It never grants a new thread or changes writing.
  const stopEditorialForAuthor = useCallback(() => {
    editorialActGenerationRef.current += 1;
    setEditorialBusy(false);
    setSuggestedVersionId(null);
    // This is a member-chosen boundary, not an editorial service failure.
    // The companion shows the precise no-remote-cancellation limitation.
    setEditorialFailure(null);
  }, []);

  const refreshContext = useCallback(async (publish = true): Promise<ContextReady | null> => {
    if (!context) return null;
    const manuscriptAtRequest = context.manuscriptId;
    const scopeAtRequest = editorialActScopeRef.current;
    const response = await apiFetch(
      '/api/writers-studio/rebuild/context?manuscriptId=' + encodeURIComponent(manuscriptAtRequest),
    );
    if (!response.ok) return null;
    const body = await response.json() as ContextPayload;
    if (body.state !== 'section_aware' || body.manuscriptId !== manuscriptAtRequest
      || editorialActScopeRef.current !== scopeAtRequest) return null;
    // A delayed old manuscript response never replaces the current Work.
    // Undo first reconciles its exact clean session before publishing this read.
    if (publish) setContext(body);
    return body;
  }, [context]);

  /* The outcome kind of the latest Apply, so a caller never reports a placement that did not happen (proof run 2026-12-15). */
  const lastAdoptionKindRef = useRef<string | null>(null);
  const applyVersionById = useCallback(async (versionId: string, quotationChangeConfirmed = false) => {
    lastAdoptionKindRef.current = null;
    if (!focusId || !scopedEditorialThread || !scopedA2Relationship || !versionId || adoptionBusy
      || workReentryRequired.current || !currentWorkGesture()) return;
    /* ⛔ The controller's own refusal, whatever surface asked (review 2026-12-05): a reopened earlier conversation has
       no passage on the page, so nothing of it is applied. The buttons being off is not the guard; this is. */
    if (reopenedEarlierRef.current !== null && reopenedEarlierRef.current === scopedEditorialThread.threadId) {
      setEditorialFailure(EARLIER_CONVERSATION_NOTE);
      return;
    }
    // Client defense in depth ONLY. The adoption endpoint still needs a
    // separately authorized server-side current-posture/consent enforcement.
    const gesturePosture = readCurrentSanctuaryPosture();
    if (!gesturePosture.resolved || gesturePosture.sanctuary) {
      setEditorialFailure('Persistent editorial Apply is unavailable in Sanctuary or before Ordinary is chosen. Nothing was submitted for Apply.');
      return;
    }
    const scopeAtGesture = memberSaveScopeRef.current;
    const selectedAtApply = selectedPassage;
    setAdoptionBusy(true);
    setEditorialFailure(null);
    setUndoMessage(null);

    try {
      if (!(await settleWriting())) return;
      // Writing settlement awaits I/O. Never carry an old Ordinary/Work
      // snapshot across that await into an adoption request.
      const settledPosture = readCurrentSanctuaryPosture();
      if (!settledPosture.resolved || settledPosture.sanctuary) {
        setEditorialFailure('Persistent editorial Apply is unavailable in Sanctuary or before Ordinary is chosen. Nothing was submitted for Apply.');
        return;
      }
      if (memberSaveScopeRef.current !== scopeAtGesture || !currentWorkGesture()) {
        if (!currentWorkGesture()) return;
        setEditorialFailure('The active Work or revision changed before Apply. Nothing was submitted for Apply.');
        return;
      }
      // Apply changes the Work underneath the mounted Write session. Observe its
      // clean section now so the session can adopt the applied revision afterwards,
      // exactly as Undo does. Without this the session keeps the pre-Apply base,
      // its next save is refused as stale, and the section latches "Needs
      // attention" with the pre-Apply text shown as the writer's own (#1800,
      // production re-walk 2026-12-01).
      const writingAtGesture = writingRef.current;
      const observation = writingAtGesture?.observeCleanSection?.(focusId) ?? null;
      if (writingAtGesture && (!observation
        || typeof writingAtGesture.reconcileCleanSection !== 'function')) {
        setEditorialFailure('Finish or reconcile your current writing before Apply. Nothing was submitted for Apply.');
        return;
      }
      const revisionReader = writingAtGesture?.currentRevisionId;
      const result = await adoptBoundEditorialVersion(
        scopedEditorialThread.threadId,
        focusId,
        versionId,
        scopedA2Relationship.id,
        readCurrentSanctuaryPosture(),
        quotationChangeConfirmed,
      );
      if (memberSaveScopeRef.current !== scopeAtGesture
        || workReentryRequired.current || !currentWorkGesture()) {
        // A completed service act does not confer permission to present an old
        // Work's receipt in a newly selected Living Work.
        return;
      }
      if (!result.ok) {
        setEditorialFailure('The Studio could not confirm that revision. Nothing was changed.');
        return;
      }

      let holdApplied: ((versions: readonly { readonly id: string; readonly wording: string }[]) => void) | null = null;
      setAdoptionOutcome(result.outcome);
      lastAdoptionKindRef.current = (result.outcome as { reason?: unknown }).reason === 'sanctuary_unavailable'
        ? 'sanctuary' : result.outcome.kind;
      if (result.outcome.kind === 'applied') {
        setAppliedVersionId(versionId);
        const fresh = await refreshContext(false).catch(() => null);
        // Same mounted queue (or still none): a session that appeared or was
        // replaced during the awaits must not receive an unreconciled publish.
        const sameRequest = writingRef.current?.currentRevisionId === revisionReader
          && memberSaveScopeRef.current === scopeAtGesture
          && !workReentryRequired.current && currentWorkGesture();
        if (!fresh && sameRequest) {
          setEditorialFailure('Your revision was applied, but the current text could not be read just now. Your local writing has been preserved; review it before continuing.');
        } else if (fresh && sameRequest) {
          const reconciled = !writingAtGesture || !observation
            || writingRef.current?.reconcileCleanSection?.({
              observation,
              authoritativeRevision: fresh.version,
              authoritativeSections: fresh.sections.map((section) => ({
                id: section.draftSectionId, body: section.body, editable: section.editable,
              })),
            });
          if (reconciled) {
            setContext(fresh);
            const section = fresh.sections.find((candidate) => candidate.draftSectionId === focusId);
            if (section) {
              /* "Use it" put this conversation's wording on the page. Hold THAT wording, at its place in the refreshed
                 text, so the conversation on the stage stays the conversation: the next message is about what the page
                 now reads, in the same thread (founder 2026-12-02). Letting go of the passage here (#2519) sent the next
                 message to a conversation about the whole section.
                 · The applied version's own saved wording, exact and unique in the section, or nothing is held.
                 · Only while the stage is open and no message is in flight, and never over a selection the writer made
                   while Apply was running (the same limits as after Undo).
                 · A whole-section conversation needs no hold: the section is already what an unheld message is about. */
              /* ⭐ The wording is read from the conversation AS RE-READ AFTER Apply, below (live walk 2026-12-02): "Use it"
                 can apply a version saved by this very act, which the conversation read before Apply does not contain.
                 Looking it up there found nothing, held nothing, and the next message left the conversation. */
              holdApplied = (versions) => {
                /* Run after one more network read: the same mounted session only, and the body and revision as they
                   are THEN, not as captured before it. */
                if (writingRef.current?.currentRevisionId !== revisionReader) return;
                const bodyNow = writingRef.current?.bodyOf(focusId) ?? section.body;
                const revisionNumber = writingRef.current?.currentRevisionId() ?? fresh.version;
                const appliedWording = versions.find((candidate) => candidate.id === versionId)?.wording ?? null;
                const place = workspaceOpen && !editorialBusy && appliedWording
                  ? passagePlaceAfterUndo(bodyNow, appliedWording) : null;
                const held: Pc3HeldPassage | null = place && appliedWording ? {
                  draftSectionId: focusId,
                  start: place.start,
                  end: place.end,
                  text: appliedWording,
                  revisionNumber,
                } : null;
                setSelectedPassage((current) => (current === selectedAtApply ? held : current));
              };
            }
          } else {
            setEditorialFailure('Your revision was applied, but the current writing could not be safely refreshed. Your local writing has been preserved; review it before continuing.');
          }
        }
      }

      const reread = await readBoundEditorialThread(scopedEditorialThread.threadId, focusId, scopedA2Relationship.id);
      if (memberSaveScopeRef.current === scopeAtGesture && !workReentryRequired.current && currentWorkGesture()) {
        if (reread.ok) setEditorialThread(reread.thread);
        /* Held in the same update as the re-read conversation, so the stage never shows one without the other. If the
           re-read failed, the conversation as it was is the only source left. */
        holdApplied?.(reread.ok ? reread.thread.versions : scopedEditorialThread.versions);
      }
    } finally {
      setAdoptionBusy(false);
    }
  }, [
    focusId,
    editorialThread,
    adoptionBusy,
    scopedEditorialThread,
    scopedA2Relationship,
    settleWriting,
    refreshContext,
    workGestureEpoch,
    workspaceOpen,
    editorialBusy,
    selectedPassage,
  ]);
  const applySuggested = useCallback(async () => {
    if (suggestedVersion) await applyVersionById(suggestedVersion.id);
  }, [suggestedVersion, applyVersionById]);

  const undoSuggested = useCallback(async () => {
    const ownApp = scopedEditorialThread?.application;
    // The edit may live in the conversation held aside after Use this.
    const undoThread = ownApp && !ownApp.undone && ownApp.canUndo
      ? scopedEditorialThread
      : heldApplicationThread ?? scopedEditorialThread;
    const application = undoThread?.application;
    if (!focusId || !application?.canUndo || !scopedA2Relationship || adoptionBusy || workReentryRequired.current
      || !currentWorkGesture()) return;
    const scopeAtGesture = memberSaveScopeRef.current;
    const writingAtGesture = writingRef.current;
    const observation = writingAtGesture?.observeCleanSection?.(focusId);
    if (!writingAtGesture || !observation
      || typeof writingAtGesture.reconcileCleanSection !== 'function') {
      setUndoMessage('Finish or reconcile your current writing before Undo. Nothing was submitted for Undo.');
      return;
    }
    // This stable callback identifies the mounted queue, including A→B→A
    // remounts that could otherwise happen to have matching body and revision.
    const revisionReader = writingAtGesture.currentRevisionId;
    const sameRequest = () => currentWorkGesture()
      && memberSaveScopeRef.current === scopeAtGesture
      && !workReentryRequired.current
      && writingRef.current?.currentRevisionId === revisionReader;
    let serverUndone = false;
    let visibleRestored = false;
    const selectedAtGesture = selectedPassage;
    /* What this Undo itself held after restoring the page (possibly nothing). A later step of the same Undo may replace
       exactly that, and never a selection the writer made meanwhile. */
    let undoHeld: Pc3HeldPassage | null = null;

    setAdoptionBusy(true);
    setUndoMessage(null);
    setEditorialFailure(null);
    try {
      const response = await apiFetch('/api/writers-studio/editorial/undo', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ authorizationId: application.authorizationId, ...postureForRequest(readCurrentSanctuaryPosture()) }),
      });
      const body = await response.json().catch(() => null);
      if (!sameRequest()) return;
      if (response.ok && body?.kind === 'undone') {
        serverUndone = true;
        const fresh = await refreshContext(false);
        if (!sameRequest()) return;
        const reconciled = fresh && writingRef.current?.reconcileCleanSection?.({
          observation,
          authoritativeRevision: fresh.version,
          authoritativeSections: fresh.sections.map((section) => ({
            id: section.draftSectionId, body: section.body, editable: section.editable,
          })),
        });
        if (reconciled && fresh) {
          visibleRestored = true;
          setContext(fresh);
          /* If the conversation ON THE STAGE is about a passage that the restored page reads again, hold that passage at
             its place in the refreshed text. Letting go of it here (as this did since 2026-10-28) left the stage open with
             nothing held: the next message was then taken to be about the whole section and went to a different
             conversation, silently (production walk 2026-12-02).
             · Exact and unique or nothing (passagePlaceAfterUndo); a whole-section conversation needs no hold.
             · It is the stage's conversation (`scopedEditorialThread`), which is not always the one whose edit was undone
               (`undoThread` may be a conversation held aside). When the stage's passage is not on the restored page,
               nothing is held, exactly as before.
             · Only while the stage is open and no message is in flight: with the desk closed there is no conversation to
               keep, and a new hold restarts the editorial act, which must not cut off a reply on its way.
             · Never over a selection the writer made while Undo was running. */
          const conversation = workspaceOpen && !editorialBusy && scopedEditorialThread?.targetSectionId === focusId
            ? scopedEditorialThread : null;
          const restoredSection = fresh.sections.find((section) => section.draftSectionId === focusId);
          const place = conversation && restoredSection
            ? passagePlaceAfterUndo(restoredSection.body, conversation.locusText) : null;
          const held: Pc3HeldPassage | null = place && conversation ? {
            draftSectionId: focusId,
            start: place.start,
            end: place.end,
            text: conversation.locusText,
            revisionNumber: writingRef.current?.currentRevisionId() ?? fresh.version,
          } : null;
          undoHeld = held;
          setSelectedPassage((current) => (current === selectedAtGesture ? held : current));
          setUndoMessage(UNDO_RESTORED_MESSAGES.complete);
        } else {
          setUndoMessage('Undo was saved on the server, but the current writing could not be safely refreshed. Your local writing has been preserved; review it before continuing.');
        }
        setAppliedVersionId(null);
      } else {
        setUndoMessage('That application could not be undone just now. Nothing else was changed.');
        /* The conversation held aside is a copy from when it was left; it is never re-read. If the server refuses its
           Undo, offering the same control again would only fail again (review 2026-12-03). It is let go, and said. */
        if (undoThread && undoThread === heldApplicationThread && response.ok && body?.kind === 'refused') {
          setHeldApplicationThread(null);
          setUndoMessage('That earlier edit can no longer be undone: the page has changed since. Nothing was changed.');
        }
      }

      if (undoThread && undoThread === heldApplicationThread) {
        // The held conversation's edit is undone; nothing is left to hold.
        if (serverUndone && sameRequest()) {
          setHeldApplicationThread(null);
          /* That conversation is not re-read here, so whether one of its earlier accepted edits is what came back is
             not known: only what Undo guarantees is said. */
          if (visibleRestored) setUndoMessage(UNDO_RESTORED_MESSAGES.steppedBack);
        }
      } else if (scopedEditorialThread) {
        const reread = await readBoundEditorialThread(scopedEditorialThread.threadId, focusId, scopedA2Relationship.id);
        if (!reread.ok && sameRequest() && visibleRestored) setUndoMessage(UNDO_RESTORED_MESSAGES.historyPending);
        if (reread.ok && sameRequest()) {
          setEditorialThread(reread.thread);
          /* ⭐ Undo steps back ONE accepted edit (founder ruling 2026-12-02; live walk the same day). If an earlier
             accepted edit of this conversation is what came back, THAT wording is the passage now: it is held in place
             of the original (whose characters usually survive inside it), and the writer is told an edit is back, not
             that their own wording is. Same limits as the hold above: exact and unique on the restored page, stage
             open, no message in flight. It replaces only what this Undo itself held or the hold at the gesture.
             ⛔ "The edit is back" is said only when the page READS that edit; "Undo again" only when the server offers
             Undo for it. Otherwise only what Undo guarantees is said (review 2026-12-02). */
          const earlier = visibleRestored ? standingAppliedWording(reread.thread) : null;
          const restoredBody = earlier ? writingRef.current?.bodyOf(focusId) ?? null : null;
          const place = earlier && restoredBody !== null && workspaceOpen && !editorialBusy
            && reread.thread.targetSectionId === focusId ? passagePlaceAfterUndo(restoredBody, earlier) : null;
          const earlierOnPage = Boolean(earlier && restoredBody !== null && passagePlaceAfterUndo(restoredBody, earlier));
          if (earlier) setUndoMessage(earlierOnPage && reread.thread.application?.canUndo === true
            ? UNDO_RESTORED_MESSAGES.earlierEdit : UNDO_RESTORED_MESSAGES.steppedBack);
          if (earlier && place) {
            const held: Pc3HeldPassage = {
              draftSectionId: focusId, start: place.start, end: place.end, text: earlier,
              revisionNumber: writingRef.current?.currentRevisionId() ?? 0,
            };
            setSelectedPassage((current) => (
              current === selectedAtGesture || current === undoHeld ? held : current));
          }
        }
      }
    } catch {
      if (sameRequest()) setUndoMessage(visibleRestored
        ? UNDO_RESTORED_MESSAGES.historyPending
        : serverUndone
          ? 'Undo was saved on the server, but its current text could not be read. Your local writing has been preserved.'
          : 'The Studio could not confirm Undo just now. Your current writing has been preserved.');
    } finally {
      // A same-Work navigation may invalidate publication while this operation
      // still owns its busy state. The existing Work epoch fences newer Works.
      if (currentWorkGesture()) setAdoptionBusy(false);
    }
  }, [editorialThread, scopedEditorialThread, heldApplicationThread, scopedA2Relationship, adoptionBusy, refreshContext, focusId,
    workGestureEpoch, workspaceOpen, editorialBusy, selectedPassage]);

  /* Founder 2026-12-15 (ruling: "Complete conversational Undo using the existing safeguards"): the writer's own "go back",
     typed, runs undoSuggested exactly as the button does, and only for the change made in THIS conversation. A change held
     aside from an earlier conversation is not reached by words: MAIA says so, and the page's Undo still reaches it. */
  goBackByWordsRef.current = (typed: string): boolean => {
    if (!asksToGoBack(typed)) return false;
    const own = scopedEditorialThread?.application;
    if (own && !own.undone && own.canUndo) { void undoSuggested(); return true; }
    const held = heldApplicationThread?.application;
    if (held && !held.undone && held.canUndo) { setEditorialFailure(GO_BACK_ELSEWHERE); return true; }
    /* Review 2026-12-15: with nothing to undo, "I prefer mine" is feedback for MAIA, so it goes to her as written. */
    return false;
  };

  const saveWorkingRevision = useCallback(async (draft: CraftWorkingSaveDraft): Promise<boolean> => {
    if (memberVersionBusy || !focusId || !context || !work || workContext.kind !== 'work'
        || !scopedA2Relationship || workReentryRequired.current || !currentWorkGesture()) return false;
    if (draft.held.draftSectionId !== focusId) return false;
    const posture = readCurrentSanctuaryPosture();
    if (!posture.resolved || posture.sanctuary) {
      setEditorialFailure(posture.resolved
        ? 'Save is unavailable while Sanctuary is on. Nothing was written.'
        : 'The current privacy posture could not be confirmed. Nothing was written.');
      return false;
    }
    const scopeAtGesture = memberSaveScopeRef.current;
    const relationshipId = scopedA2Relationship.id;
    const fingerprint = JSON.stringify([
      scopeAtGesture, relationshipId, draft.held.draftSectionId,
      draft.held.start, draft.held.end, draft.held.revisionNumber,
      draft.threadId, draft.supersedes, draft.text, draft.kept ?? [],
    ]);
    let attempt = workingSaveAttemptRef.current;
    if (!attempt || attempt.scope !== scopeAtGesture || attempt.fingerprint !== fingerprint) {
      attempt = { scope: scopeAtGesture, fingerprint, key: globalThis.crypto.randomUUID() };
      workingSaveAttemptRef.current = attempt;
    }
    setMemberVersionBusy(true); setEditorialFailure(null);
    try {
      const res = await apiFetch('/api/writers-studio/editorial/save-working', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          idempotencyKey: attempt.key,
          relationshipId,
          sectionId: draft.held.draftSectionId,
          range: { start: draft.held.start, end: draft.held.end },
          revisionNumber: draft.held.revisionNumber,
          threadId: draft.threadId,
          supersedes: draft.supersedes,
          replacementText: draft.text,
          sanctuary: posture.sanctuary,
          kept: draft.kept ?? [],
        }),
      });
      const body = await res.json().catch(() => null);
      if (memberSaveScopeRef.current !== scopeAtGesture || !currentWorkGesture()
          || scopedA2Relationship.id !== relationshipId) return false;
      if (!res.ok) {
        const reason = typeof body?.error === 'string' ? body.error : 'save_refused';
        setEditorialFailure(reason === 'settled_choices_not_persisted'
          ? 'Save cannot yet preserve settled Craft choices separately. Your working text remains here and was not falsely marked saved.'
          : reason === 'origin_unavailable' || reason === 'relationship_required'
            ? 'The current Living Work relationship could not be reconfirmed. Nothing was saved.'
            : 'The working version could not be committed just now. Your text remains here.');
        return false;
      }
      if (typeof body?.threadId !== 'string' || typeof body?.versionId !== 'string'
          || body?.sectionId !== focusId || body?.supersedes !== draft.supersedes) return false;
      const readback = await readBoundEditorialThread(body.threadId, focusId, relationshipId);
      if (!readback.ok || memberSaveScopeRef.current !== scopeAtGesture
          || !currentWorkGesture() || scopedA2Relationship.id !== relationshipId) return false;
      const exact = confirmsExactMemberSaveReadback(readback.thread, {
        threadId: body.threadId,
        workId: context.manuscriptId,
        sectionId: focusId,
        locusText: draft.held.text,
        versionId: body.versionId,
        supersedes: draft.supersedes,
        text: draft.text,
      });
      if (!exact) {
        setEditorialFailure('The server did not read back the exact working version, so Save was not confirmed. Your text remains here.');
        return false;
      }
      setEditorialThread(readback.thread);
      setEditorialLivingWorkId(work.id);
      setSuggestedVersionId(body.versionId);
      setEditorialDraft(draft.text);
      setAdoptionOutcome(null);
      setUndoMessage(null);
      return true;
    } catch {
      if (memberSaveScopeRef.current === scopeAtGesture && currentWorkGesture()) {
        setEditorialFailure('Save could not be confirmed. Your working text remains here; retry will reuse the same save receipt.');
      }
      return false;
    } finally {
      if (memberSaveScopeRef.current === scopeAtGesture) setMemberVersionBusy(false);
    }
  }, [memberVersionBusy, focusId, context, work, workContext.kind, scopedA2Relationship,
    workGestureEpoch]);

  // Returns the verified new version id, or null. `saveMemberRevision` is the
  // boolean form the panels already use; "Use this" needs the id to apply it.
  const saveMemberRevisionForId = useCallback(async (draft: MemberRevisionDraft): Promise<string | null> => {
    if (memberVersionBusy || !scopedEditorialThread || !scopedA2Relationship || !focusId || !context || !work
      || workReentryRequired.current || !currentWorkGesture()) return null;
    /* ⛔ No new version is saved into a reopened earlier conversation: it could be applied nowhere (review 2026-12-05). */
    if (reopenedEarlierRef.current !== null && reopenedEarlierRef.current === scopedEditorialThread.threadId) {
      setEditorialFailure(EARLIER_CONVERSATION_NOTE);
      return null;
    }
    if (draft.threadId !== scopedEditorialThread.threadId || draft.sectionId !== focusId
      || scopedEditorialThread.workId !== context.manuscriptId) {
      setEditorialFailure('The current Work or revision conversation could not be verified. Your words remain here; nothing was applied.');
      return null;
    }
    // This client-side posture check prevents accidental gestures, but does
    // NOT repair the older version endpoint's missing server-side posture gate.
    // Independent Class A review and server enforcement are still required.
    const atGesture = readCurrentSanctuaryPosture();
    if (!atGesture.resolved || atGesture.sanctuary) {
      setEditorialFailure('Persistent editorial Save is unavailable in Sanctuary or before you choose Ordinary. Nothing was saved or applied.');
      return null;
    }
    const scopeAtGesture = memberSaveScopeRef.current;
    const locusAtGesture = scopedEditorialThread.locusText;

    setMemberVersionBusy(true);
    setEditorialFailure(null);
    setAdoptionOutcome(null);
    try {
      const response = await apiFetch('/api/writers-studio/editorial/version', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          threadId: draft.threadId,
          relationshipId: scopedA2Relationship.id,
          sanctuary: atGesture.sanctuary,
          supersedes: draft.supersedes,
          replacementText: draft.text,
          ...(draft.purpose ? { purpose: draft.purpose } : {}),
        }),
      });
      const body = await response.json().catch(() => null);
      if (!currentWorkGesture() || workReentryRequired.current) return null;
      if (!response.ok) {
        setEditorialFailure(response.status === 409
          ? 'This conversation gained another version. Your wording is retained here; nothing was applied.'
          : 'Your revision could not be confirmed. Your wording is still held here; nothing was applied.');
        return null;
      }
      // A successful POST acknowledgment is not the readback of the author's
      // exact version. Never assume a missing or mismatched receipt succeeded.
      if (typeof body?.versionId !== 'string' || body.supersedes !== draft.supersedes) {
        setEditorialFailure('The Save acknowledgment could not be verified. Your wording remains here; nothing was applied.');
        return null;
      }
      const reread = await readBoundEditorialThread(draft.threadId, draft.sectionId, scopedA2Relationship.id);
      if (!reread.ok) {
        setEditorialFailure('The saved version could not be read back. Your wording remains here; nothing was applied.');
        return null;
      }
      const exact = confirmsExactMemberSaveReadback(reread.thread, {
        threadId: draft.threadId,
        workId: context.manuscriptId,
        sectionId: draft.sectionId,
        locusText: locusAtGesture,
        versionId: body.versionId,
        supersedes: draft.supersedes,
        text: draft.text,
      });
      const stillOrdinary = readCurrentSanctuaryPosture();
      if (!exact || memberSaveScopeRef.current !== scopeAtGesture
        || !stillOrdinary.resolved || stillOrdinary.sanctuary
        || !currentWorkGesture()) {
        setEditorialFailure('The saved version could not be verified against this Work and session. Your wording remains here; nothing was applied.');
        return null;
      }
      setEditorialThread(reread.thread);
      setSuggestedVersionId(body.versionId);
      return body.versionId as string;
    } catch {
      setEditorialFailure('The save could not be confirmed. Your wording is still held here.');
      return null;
    } finally {
      if (currentWorkGesture()) setMemberVersionBusy(false);
    }
  }, [memberVersionBusy, scopedEditorialThread, scopedA2Relationship, focusId, context, work,
    workGestureEpoch]);
  const saveMemberRevision = useCallback(
    async (draft: MemberRevisionDraft): Promise<boolean> => (await saveMemberRevisionForId(draft)) !== null,
    [saveMemberRevisionForId],
  );

  /* Conversation-first Focus step 3 (founder adoption 2026-11-03): "Use this" is one
     act. It saves MAIA's wording as the writer's own version (the version applied is
     always the writer's) and applies that exact version, without waiting for a
     re-render in between. Each half keeps all of its own gates and read-backs. */
  /* ⭐ EDITORIAL INSTRUMENT (founder "build it", 2026-12-15). ONE place where MAIA's declared act meets the page: the passage she
     names becomes THE held passage (the single focus), shown lit, with the Work conversation staying beside the page. No desk
     opens, nothing is written. Her offered wording waits beside it until the writer says "Use that". */
  type AgreedPhase = 'offered' | 'applying' | 'applied' | 'refused';
  const [maiaAct, setMaiaAct] = useState<{ act: EditorialAct; phase: AgreedPhase; stale?: boolean; note?: string; needsRelationship?: boolean; quotation?: boolean; seq: number } | null>(null);
  const maiaActSeq = useRef(0);
  const followMaiaAct = useCallback((act: EditorialAct): boolean => {
    if (!context || workReentryRequired.current) return false;
    const section = context.sections.find((x) => x.draftSectionId === act.sectionId);
    const body = writingRef.current?.bodyOf(act.sectionId);
    if (!section || body === undefined) return false;
    const found = locateAnchor(body, act.exact);
    if (!found.ok) {
      setMaiaAct({ act, phase: 'refused', seq: ++maiaActSeq.current,
        note: found.reason === 'ambiguous' ? 'Those words appear more than once in the chapter, so the page stays where it is.'
          : 'That passage has changed since MAIA read it, so the page stays where it is.' });
      return false;
    }
    if (focusId !== act.sectionId) focusWritingSection(act.sectionId);
    holdPassage(section, found.start, found.end, found.text);
    setMaiaAct({ act, phase: 'offered', seq: ++maiaActSeq.current });
    window.setTimeout(() => revealPassageText(found.text), 120);
    return true;
  }, [context, focusId, holdPassage]);
  /* "Use that": her exact agreed wording, saved as the writer's version of the held passage and then applied through the one
     exact-placement path (adoption → recovery, exact Undo). ⛔ No model call: nothing is regenerated. */
  const pendingAgreedApply = useRef<string | null>(null);
  const useAgreedWording = useCallback(async (): Promise<boolean> => {
    const current = maiaAct;
    if (!current || current.act.kind !== 'offer' || current.phase === 'applying' || current.phase === 'applied') return false;
    const offer = current.act;
    if (!followMaiaAct(offer)) return false;
    const body = writingRef.current?.bodyOf(offer.sectionId);
    const found = body === undefined ? null : locateAnchor(body, offer.exact);
    if (!found || !found.ok) return false;
    /* Proof run 2026-12-15: a Work with no relationship with MAIA cannot hold her wording as a version. Beginning one stays
       the writer's own separate act ("Begin relationship with MAIA"); "Use that" never begins one for them. */
    if (!scopedA2Relationship) {
      setMaiaAct({ ...current, phase: 'refused', seq: ++maiaActSeq.current, needsRelationship: true,
        note: 'Placing MAIA’s wording needs a relationship with MAIA for this Work. Begin one here, then say “Use that” again. Your text is unchanged.' });
      return false;
    }
    setMaiaAct({ ...current, phase: 'applying', needsRelationship: false, seq: ++maiaActSeq.current });
    const ok = await saveWorkingRevision({
      held: { draftSectionId: offer.sectionId, start: found.start, end: found.end, text: found.text,
        revisionNumber: writingRef.current?.currentRevisionId() ?? context?.version ?? 0 },
      threadId: null, supersedes: null, text: offer.replacement,
    });
    if (!ok) {
      setMaiaAct({ ...current, phase: 'refused', seq: ++maiaActSeq.current, note: 'The wording could not be placed just now. Your text is unchanged.' });
      return false;
    }
    pendingAgreedApply.current = offer.replacement;
    return true;
  }, [maiaAct, followMaiaAct, saveWorkingRevision, context, scopedA2Relationship]);
  useEffect(() => {
    if (!pendingAgreedApply.current || !suggestedVersionId || !scopedEditorialThread) return;
    pendingAgreedApply.current = null;
    agreedVersionRef.current = suggestedVersionId;
    void applyVersionById(suggestedVersionId).then(() => {
      const kind = lastAdoptionKindRef.current;
      setMaiaAct((was) => {
        if (!was || was.act.kind !== 'offer') return was;
        if (kind === 'applied') return { ...was, phase: 'applied', seq: ++maiaActSeq.current };
        return { ...was, phase: 'refused', seq: ++maiaActSeq.current, quotation: kind === 'protected_quotation', note: kind === 'protected_quotation'
          ? 'This changes words set as a quotation. Change the quotation to MAIA’s wording? Your text is unchanged until you say yes.'
          : kind === 'sanctuary'
            ? 'In Sanctuary your words are yours alone. MAIA’s wording can be used when Sanctuary is off.'
            : 'The wording could not be placed just now. Your text is unchanged.' };
      });
    });
  }, [suggestedVersionId, scopedEditorialThread, applyVersionById]);
  /* Founder ruling 2026-12-15 ("Yes, with my yes"): a quotation changes only on the writer's own separate yes, given here. */
  const agreedVersionRef = useRef<string | null>(null);
  const confirmQuotationChange = useCallback(async () => {
    const versionId = agreedVersionRef.current;
    const current = maiaAct;
    if (!versionId || !current || current.act.kind !== 'offer' || current.quotation !== true) return;
    setMaiaAct({ ...current, phase: 'applying', quotation: false, seq: ++maiaActSeq.current });
    await applyVersionById(versionId, true);
    const kind = lastAdoptionKindRef.current;
    setMaiaAct((was) => !was || was.act.kind !== 'offer' ? was : kind === 'applied'
      ? { ...was, phase: 'applied', seq: ++maiaActSeq.current }
      : { ...was, phase: 'refused', seq: ++maiaActSeq.current, note: 'The wording could not be placed just now. Your text is unchanged.' });
  }, [maiaAct, applyVersionById]);
  const agreedApplication = scopedEditorialThread?.application ?? null;
  const undoAgreedWording = useCallback(async () => {
    await undoSuggested();
    setMaiaAct((was) => was ? { ...was, phase: 'offered', seq: ++maiaActSeq.current } : was);
  }, [undoSuggested]);

  const useVersionNow = useCallback(async (draft: MemberRevisionDraft): Promise<boolean> => {
    const savedId = await saveMemberRevisionForId(draft);
    if (!savedId) return false;
    await applyVersionById(savedId);
    return true;
  }, [saveMemberRevisionForId, applyVersionById]);
  /* Walk A 2026-12-17 ("Save automatically"): the writer offered their own sentence in quotes, talked it over, and said
     "Use that"; MAIA had offered no version, so nothing could be placed. Now their quoted wording is saved as their own
     version and applied, the same act as "Use my version", with Undo. ⛔ Only on the writer's own "Use that"; never when
     MAIA has offered a version since (that version is "that"); never outside this conversation's passage. */
  useOwnWordingRef.current = (typed: string): boolean => {
    if (!asksToUseExample(typed) || !scopedEditorialThread || !focusId || memberVersionBusy) return false;
    if (scopedEditorialThread.targetSectionId !== focusId) return false;
    const own = latestOwnOfferedWording(scopedEditorialThread.turns, scopedEditorialThread.locusText);
    if (!own) return false;
    void useVersionNow({
      threadId: scopedEditorialThread.threadId, sectionId: focusId,
      supersedes: scopedEditorialThread.headVersionId ?? null, text: own, purpose: 'Your own wording',
    });
    return true;
  };

  const openWorkspace = useCallback((insight?: { readingId: string; key: string }) => {
    if (!currentWorkGesture() || workReentryRequired.current) return;
    if (!workspaceOpen) {
      workspaceReturn.current = {
        focusId,
        selectedPassage,
        thread: scopedEditorialThread,
        versionId: suggestedVersionId,
        livingWorkScope: currentLivingWorkScope,
        reopenedEarlierId: reopenedEarlierRef.current,
      };
    }
    if (insight) setWorkspaceInsight(insight);
    setWorkspaceOpen(true);
  }, [workspaceOpen, focusId, selectedPassage, scopedEditorialThread, suggestedVersionId,
    currentLivingWorkScope, workGestureEpoch]);

  openWorkspaceRef.current = () => openWorkspace();

  const closeWorkspace = useCallback(() => {
    const awaitingChoice = conversationChoices.length > 1;
    if (!currentWorkGesture() || (editorialBusy && !awaitingChoice) || adoptionBusy || memberVersionBusy) return;
    // Leaving while MAIA asks which conversation cancels that question; nothing is sent.
    if (awaitingChoice) { cancelConversationChoice(); setConversationChoices([]); }
    setWorkspaceOpen(false);
    /* Leaving the room un-names the conversation, or a reload reopens it. */
    if (typeof window !== 'undefined') {
      replacePlaceAddress(canvasWithoutEditorialThread(window.location.pathname, window.location.search));
    }
    // The guard reads the scope: initial Work discovery sets it without moving
    // the epoch, so without this dep the first-render closure refused forever.
  }, [editorialBusy, adoptionBusy, memberVersionBusy, currentLivingWorkScope, workGestureEpoch, conversationChoices.length]);

  const returnToStartingPassage = useCallback(() => {
    if (!currentWorkGesture() || editorialBusy || adoptionBusy || memberVersionBusy) return;
    const previous = workspaceReturn.current;
    if (previous?.livingWorkScope !== currentLivingWorkScope
      || workReentryRequired.current) {
      workspaceReturn.current = null;
      setWorkspaceOpen(false);
    if (typeof window !== 'undefined') {
      replacePlaceAddress(canvasWithoutEditorialThread(window.location.pathname, window.location.search));
    }
      return;
    }
    if (previous) {
      setFocusId(previous.focusId);
      setSelectedPassage(previous.selectedPassage);
      /* ⛔ A reopened earlier conversation comes back AS one (review 2026-12-05): restored as an ordinary
         conversation its "Use it" would be live over a passage that is not on the page. */
      const returnsReopened = previous.thread !== null && previous.reopenedEarlierId === previous.thread.threadId
        ? previous.thread.threadId : null;
      reopenedEarlierRef.current = returnsReopened;
      setReopenedEarlierId(returnsReopened);
      setEditorialThread(previous.thread);
      setSuggestedVersionId(previous.versionId);
      // Only return to a history scoped to the very same Living Work.
      setEditorialLivingWorkId(previous.thread ? work?.id ?? null : null);
      if (previous.focusId && typeof window !== 'undefined') {
        replacePlaceAddress(locationForSection(window.location.pathname, window.location.search, previous.focusId));
      }
    }
    setWorkspaceOpen(false);
  }, [editorialBusy, adoptionBusy, memberVersionBusy, currentLivingWorkScope, work?.id,
    workGestureEpoch]);

  const reviseInsightPassage = useCallback((passage: InsightPassage, authorNotes = '') => {
    if (!currentContextGesture() || !context || editorialBusy || adoptionBusy || memberVersionBusy || !passage.verified) return;
    const section = context.sections.find((candidate) => candidate.draftSectionId === passage.sectionId);
    const live = writingRef.current?.bodyOf(passage.sectionId) ?? section?.body;
    if (!section || !section.editable || live !== passage.body) {
      setEditorialFailure('This passage changed after the comparison opened. Reopen the observation before selecting its evidence.');
      return;
    }

    const range = passage.range ?? { start: 0, end: Array.from(passage.body).length };
    const exact = Array.from(passage.body).slice(range.start, range.end).join('');
    const nextScope = JSON.stringify([context.manuscriptId, passage.sectionId, exact]);

    if (authorNotes.trim()) {
      const combined = appendEditorialNote('', authorNotes);
      if (nextScope === editorialScope) setEditorialDraft(combined);
    }

    holdPassage(section, range.start, range.end, exact);
    setWorkspaceOpen(true);
  }, [
    context,
    editorialBusy,
    adoptionBusy,
    memberVersionBusy,
    holdPassage,
    editorialScope,
    workGestureEpoch,
  ]);

  const chooseOwnPassage = useCallback(() => {
    if (!currentContextGesture()) return;
    setWorkspaceOpen(false);
  }, [currentLivingWorkScope, workGestureEpoch]);

  /* The writer opens one of the chapter's earlier conversations whose words are no longer on the page
     (`earlierConversations.ts`). Their act, by name; the Studio never does this for them.
     If the passage turns out to be on the page after all, the ordinary bind applies and it is an ordinary conversation. */
  const reopenEarlierConversation = useCallback(async (threadId: string) => {
    if (!currentWorkGesture() || !focusId || workReentryRequired.current || !scopedA2Relationship
      || editorialBusy || adoptionBusy || memberVersionBusy
      /* Only a conversation the Studio listed or offered here, opened by the writer's click. */
      || !writerMayOpen(threadId, focusId, earlierConversations, returnOffer)) return;
    const scopeAtRequest = editorialActScopeRef.current;
    const relationshipId = scopedA2Relationship.id;
    const out = await readBoundEditorialThread(threadId, focusId, relationshipId);
    if (editorialActScopeRef.current !== scopeAtRequest || a2RelationshipIdRef.current !== relationshipId
      || workReentryRequired.current || !currentWorkGesture()) return;
    if (!out.ok) {
      setEditorialFailure('That earlier conversation could not be opened here. Nothing was changed.');
      return;
    }
    bindEditorialThread(out.thread, { reopenedEarlier: true });
  }, [focusId, scopedA2Relationship, editorialBusy, adoptionBusy, memberVersionBusy, earlierConversations, returnOffer,
    bindEditorialThread, currentLivingWorkScope, workGestureEpoch]);

  /* The writer sets this passage's conversation aside. It stays saved and
     untouched; the next act here opens a new one instead of resuming it. */
  const startFreshConversation = useCallback(() => {
    if (!currentWorkGesture() || !focusId || !focusSection
      || editorialBusy || adoptionBusy || memberVersionBusy) return;
    const desired = selectedPassage?.draftSectionId === focusId ? selectedPassage.text : focusSection.body;
    freshConversationRef.current = JSON.stringify([focusId, desired]);
    clearEditorial();
  }, [focusId, focusSection, selectedPassage, editorialBusy, adoptionBusy, memberVersionBusy,
    clearEditorial, currentLivingWorkScope, workGestureEpoch]);

  useEffect(() => {
    if (!context?.manuscriptId || !incomingReading || !incomingObservation) {
      setArrivalInsight(null);
      return;
    }

    let cancelled = false;
    void loadCanvasInsight(context.manuscriptId, incomingReading, incomingObservation).then((insight) => {
      if (cancelled) return;
      setArrivalInsight(insight);
      if (insight) {
        setWorkspaceInsight({ readingId: insight.readingId, key: insight.observation.key });
      }
    });
    return () => { cancelled = true; };
  }, [context?.manuscriptId, incomingReading, incomingObservation]);

  useEffect(() => {
    if (!arrivalInsight || !context) return;
    const passage = arrivalInsight.passages.find((candidate) => candidate.sectionId === requestedSection)
      ?? arrivalInsight.passages.find((candidate) => candidate.verified && candidate.editable)
      ?? null;
    if (!passage?.verified || !passage.editable) return;

    /* Orientation may legitimately name a whole section, but automatic editorial
       Focus may not. Only an exact passage range may become the held locus. */
    if ((incomingAction === 'focus' || incomingAction === 'try-revision') && !passage.range) return;

    const section = context.sections.find((candidate) => candidate.draftSectionId === passage.sectionId);
    if (!section) return;
    /* Hold the anchored passage (words the observation quotes, found verbatim, in whole paragraphs), not the reader's raw offsets,
       which drift on long sections (founder walk 2026-11-12: the desk held other words and every edit was refused). */
    const range = passage.holdRange ?? passage.range ?? { start: 0, end: Array.from(passage.body).length };
    const exact = Array.from(passage.body).slice(range.start, range.end).join('');

    /* A Develop → Write focus handoff is one arrival act. Once the carried
       evidence has been re-verified against the current draft, hold the exact
       passage and open Focus in the same turn. Waiting for a later effect to
       observe the held state created a race where the writer arrived in Write
       with valid evidence but no editorial room. */
    if ((incomingAction === 'focus' || incomingAction === 'try-revision') && passage.range) {
      const key = [
        incomingAction,
        arrivalInsight.readingId,
        arrivalInsight.observation.key,
        section.draftSectionId,
        range.start,
        range.end,
      ].join(':');
      if (focusInsightConsumed.current === key) return;
      focusInsightConsumed.current = key;
      holdPassage(section, range.start, range.end, exact);
      openWorkspace({ readingId: arrivalInsight.readingId, key: arrivalInsight.observation.key });
      return;
    }

    /* Holding the passage is also one arrival act. holdPassage sets state and
       records the return place, which gives this effect new dependencies; without
       this guard "Show me in the manuscript" re-held the passage on every render,
       an update loop that also wrote the return place thousands of times. */
    const showKey = [
      'show',
      arrivalInsight.readingId,
      arrivalInsight.observation.key,
      section.draftSectionId,
      range.start,
      range.end,
    ].join(':');
    if (focusInsightConsumed.current === showKey) return;
    focusInsightConsumed.current = showKey;
    holdPassage(section, range.start, range.end, exact);
    /* Bring the held words into view and mark them. Nothing in the text changes; the mark is a CSS highlight. */
    revealHeldPassage(section.draftSectionId, exact);
  }, [arrivalInsight, context, requestedSection, incomingAction, holdPassage, openWorkspace]);

  useEffect(() => {
    if (incomingAction !== 'focus' || !arrivalInsight || !selectedPassage || workspaceOpen) return;
    const passage = arrivalInsight.passages.find((candidate) =>
      candidate.sectionId === selectedPassage.draftSectionId
      && candidate.verified
      && candidate.editable
      && candidate.range,
    );
    if (!passage?.range) return;

    const exact = Array.from(passage.body).slice(passage.range.start, passage.range.end).join('');
    if (exact !== selectedPassage.text) return;

    const key = [
      arrivalInsight.readingId,
      arrivalInsight.observation.key,
      selectedPassage.draftSectionId,
      passage.range.start,
      passage.range.end,
    ].join(':');
    if (focusInsightConsumed.current === key) return;
    focusInsightConsumed.current = key;
    openWorkspace({ readingId: arrivalInsight.readingId, key: arrivalInsight.observation.key });
  }, [
    incomingAction,
    arrivalInsight,
    selectedPassage,
    workspaceOpen,
    openWorkspace,
  ]);

  useEffect(() => {
    if (
      incomingAction !== 'try-revision'
      || !arrivalInsight
      || !workspaceOpen
      || !selectedPassage
      || !focusId
      || editorialBusy
      || suggestedVersionId
    ) return;
    if (
      workspaceInsight?.readingId !== arrivalInsight.readingId
      || workspaceInsight.key !== arrivalInsight.observation.key
      || selectedPassage.draftSectionId !== focusId
    ) return;

    const passage = arrivalInsight.passages.find((candidate) =>
      candidate.sectionId === focusId
      && candidate.verified
      && candidate.editable
      && candidate.range,
    );
    if (!passage?.range) return;
    const exact = Array.from(passage.body).slice(passage.range.start, passage.range.end).join('');
    if (exact !== selectedPassage.text) return;

    const key = [
      arrivalInsight.readingId,
      arrivalInsight.observation.key,
      focusId,
      passage.range.start,
      passage.range.end,
      exact,
    ].join(':');
    if (autoProposalKey.current === key) return;
    autoProposalKey.current = key;

    void sendEditorial([
      'Offer one possible revision of this selected passage in response to the developmental observation.',
      'Preserve my voice, style, subject, imagery, cadence, vocabulary, medicine, and intentional ambiguity.',
      'Use the smallest sufficient intervention. Do not rewrite merely because smoother wording is possible.',
      'Do not assume the noticed pattern is a defect or that revision is improvement.',
      'Consider the strongest case for keeping the original unchanged.',
      'Treat possible reader effects as hypotheses.',
      'Make clear what changed, why, and what may be lost.',
      'Nothing is to be applied automatically.',
    ].join('\n'), { proposalRequested: true });
  }, [
    incomingAction,
    arrivalInsight,
    workspaceOpen,
    workspaceInsight,
    selectedPassage,
    focusId,
    editorialBusy,
    suggestedVersionId,
    sendEditorial,
  ]);



  const makeThisAWork = useCallback(async () => {
    if (!context || workContext.kind !== 'none') return;
    try {
      const create = await apiFetch('/api/sovereign/living-works', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(context.title ? { title: context.title } : {}),
      });
      const created = await create.json().catch(() => null);
      const workId = typeof created?.work?.id === 'string' ? created.work.id : null;
      if (!create.ok || !workId) {
        setEditorialFailure(created?.code === FREE_WORK_LIMIT_CODE ? FREE_WORK_LIMIT_MESSAGE : 'The Work could not be created just now. The manuscript has not changed.');
        return;
      }

      const declare = await apiFetch('/api/sovereign/living-works/' + workId + '/expressions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ expressionType: 'manuscript', expressionId: context.manuscriptId }),
      });
      await reloadWorks();
      if (!declare.ok) {
        setEditorialFailure('The Work was created, but this manuscript was not placed in it. Nothing about the manuscript changed.');
      }
    } catch {
      setEditorialFailure('The Work could not be created just now. The manuscript has not changed.');
    }
  }, [context, workContext.kind, reloadWorks]);
  const onMode = useCallback((mode: 'home' | 'write' | 'develop' | 'review' | 'publish' | 'listen') => {
    if (mode === 'home') {
      const query = studioHomeReturnSearch(params?.toString() ?? '');
      router.push(`${pathname}${query ? `?${query}` : ''}`);
      return;
    }
    /* EA walk 2026-11-11: Write records the writer's place with history.replaceState, which the framework's search-param snapshot
       never sees, so building from `params` dropped `s` and Develop opened on the first section. Read the live address instead. */
    const live = typeof window !== 'undefined' ? window.location.search : (params?.toString() ?? '');
    const next = new URLSearchParams(live);
    next.set('mode', mode);
    /* Write can open a writer's only manuscript without being told which; the next room cannot. Carry the one that is open. */
    if (!next.get('m') && context?.manuscriptId) next.set('m', context.manuscriptId);
    next.delete('insightReading');
    next.delete('insightObservation');
    next.delete('insightAction');
    if (mode !== 'develop') {
      next.delete('developField');
      next.delete('r');
      next.delete('attentionItem');
    }
    if (mode !== 'review') {
      next.delete('reviewRun');
      next.delete('reviewFinding');
    }
    const query = next.toString();
    router.push(`${pathname}${query ? `?${query}` : ''}`);
  }, [params, pathname, router, context?.manuscriptId]);

  /* Founder 2026-12-15 (Write ↔ Develop, crossing 1): carry the held passage, its question and this passage conversation's
     address to Develop. Only with a held passage; nothing is sent or saved by the crossing. */
  stepBackRef.current = (question: string): boolean => {
    const held = selectedPassageRef.current;
    const mid = context?.manuscriptId;
    if (!held || !mid || typeof window === 'undefined') return false;
    const live = new URLSearchParams(window.location.search);
    try {
      window.sessionStorage.setItem(STEP_BACK_KEY(mid), encodeStepBack({
        sectionId: held.draftSectionId, text: held.text, question,
        editorialThread: live.get('editorialThread'), relationship: live.get('relationship'), at: Date.now(),
      }));
    } catch { return false; }
    onMode('develop');
    return true;
  };

  /* Crossing 3: what the writer found in Develop arrives as a draft in the passage conversation, theirs to keep, change or clear. */
  useEffect(() => {
    const mid = context?.manuscriptId;
    if (!mid || typeof window === 'undefined') return;
    let raw: string | null = null;
    try { raw = window.sessionStorage.getItem(STEP_BACK_RETURN_KEY(mid)); window.sessionStorage.removeItem(STEP_BACK_RETURN_KEY(mid)); } catch { /* none */ }
    const back = decodeStepBackReturn(raw);
    if (back) setPendingDiscovery(back.discovery);
  }, [context?.manuscriptId]);
  /* Opening the held passage clears the composer, so the discovery is placed only once the passage is held again. */
  const [pendingDiscovery, setPendingDiscovery] = useState<string | null>(null);
  const [seedTalk, setSeedTalk] = useState<{ n: number; words: string } | null>(null);
  useEffect(() => {
    if (!pendingDiscovery || !selectedPassage) return;
    const timer = window.setTimeout(() => {
      setEditorialDraft((d) => (d.trim() ? d : discoveryDraft(pendingDiscovery)));
      setSeedTalk((p) => ({ n: (p?.n ?? 0) + 1, words: discoveryDraft(pendingDiscovery) }));
      setPendingDiscovery(null);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [pendingDiscovery, selectedPassage]);

  /* Design 1B: MAIA offered a Develop place and the writer clicked it. This only
     navigates: Develop → Overview for the same Work, scrolled to the control.
     Nothing is pressed there. */
  const onStudioPlace = useCallback((place: StudioPlace) => {
    router.push(studioPlaceHref(pathname, typeof window !== 'undefined' ? window.location.search : (params?.toString() ?? ''), place));
  }, [params, pathname, router]);

  /* The writer chose "Show me options" on a place in MAIA's letter. Same room, same arrival act Develop uses: the carried observation
     is re-verified against the current draft, the exact passage is held, and the passage desk opens. Nothing is proposed or changed
     except by the writer's acts there. */
  const onOpenPassIssue = useCallback((target: { sectionId: string; readingId: string; observationKey: string }) => {
    const next = new URLSearchParams(params?.toString() ?? '');
    next.set(SECTION_PARAM, target.sectionId);
    next.set(INSIGHT_READING, target.readingId);
    next.set(INSIGHT_OBSERVATION, target.observationKey);
    next.set('insightAction', 'try-revision');
    const query = next.toString();
    router.push(`${pathname}${query ? `?${query}` : ''}`);
  }, [params, pathname, router]);

  /* "Show me where" on a place in MAIA's letter: the same arrival as Develop's "show in the manuscript", without the desk. The carried
     observation is re-verified against the current draft, its words are held, and they are brought into view and marked. */
  const onShowPassIssue = (target: { sectionId: string; readingId: string; observationKey: string }) => {
    focusInsightConsumed.current = null;
    const next = new URLSearchParams(params?.toString() ?? '');
    next.set(SECTION_PARAM, target.sectionId);
    next.set(INSIGHT_READING, target.readingId);
    next.set(INSIGHT_OBSERVATION, target.observationKey);
    next.delete('insightAction');
    const query = next.toString();
    router.push(`${pathname}${query ? `?${query}` : ''}`);
  };

  /* "Talk about it" on a place in MAIA's letter (founder direction 2026-11-12): the same arrival as Develop's Focus handoff. The carried
     observation is re-verified, its passage is held and the passage desk opens in the centre. Unlike "Show me options", nothing is
     asked of MAIA: she waits for the writer's words. */
  const onTalkPassIssue = (target: { sectionId: string; readingId: string; observationKey: string }) => {
    focusInsightConsumed.current = null;
    const next = new URLSearchParams(params?.toString() ?? '');
    next.set(SECTION_PARAM, target.sectionId);
    next.set(INSIGHT_READING, target.readingId);
    next.set(INSIGHT_OBSERVATION, target.observationKey);
    next.set('insightAction', 'focus');
    const query = next.toString();
    router.push(`${pathname}${query ? `?${query}` : ''}`);
  };

  if (phase === 'unauthorized') return <StudioSignedOut />;
  if (phase !== 'ready' || !context) {
    return (
      <main className="fs-p4-opening">
        {phase === 'loading' ? 'Opening Writer’s Studio…' : null}
        {phase === 'error' && wayInId ? <ContinuousDraftWayIn manuscriptId={wayInId} room="Write" /> : null}
        {phase === 'error' && !wayInId ? (message ?? 'The Studio could not be opened.') : null}
      </main>
    );
  }

  return (
    <>
    {keepNoteFor && work ? (
      <KeepNotePrompt
        workId={work.id}
        sectionId={keepNoteFor.sectionId}
        passageLabel={keepNoteFor.label}
        onDone={() => setKeepNoteFor(null)}
      />
    ) : null}
    <RebuildWritingBoundary
      key={`${context.manuscriptId}:p4r1-pc3`}
      manuscriptId={context.manuscriptId}
      version={context.version}
      sections={context.sections}
      initialSectionId={focusId}
      epoch={0}
    >
      {(writing) => {
        writingRef.current = writing;
        return (
          <P4R1Pc3WriteEditView
            onKeepWords={keepWordsOnPage}
            earlierVersions={{
              settle: settleWriting,
              currentRevision: () => writingRef.current?.currentRevisionId() ?? context.version,
              /* A restore rewrote every section from the chosen version; reopening the Work is the one complete way to show it. */
              onRestored: () => { if (typeof window !== 'undefined') window.location.reload(); },
            }}
            livingWorkId={work?.id ?? null}
            context={context}
            writing={writing}
            work={work}
            appearance={appearance}
            pathname={pathname}
            initialSearch={initialSearch}
            initial={focusId ?? ''}
            focusId={focusId}
            livingBookmarkReturn={livingBookmarkReturn}
            held={selectedPassage}
            onFocusSection={focusWritingSection}
            onHoldPassage={holdPassage}
            maiaAct={maiaAct}
            onMaiaAct={followMaiaAct}
            onUseAgreedWording={useAgreedWording}
            onUndoAgreedWording={undoAgreedWording}
            onConfirmQuotationChange={confirmQuotationChange}
            agreedCanUndo={Boolean(agreedApplication && !agreedApplication.undone && agreedApplication.canUndo)}
            onMode={onMode}
            onStudioPlace={onStudioPlace}
            onOpenPassIssue={onOpenPassIssue}
            onShowPassIssue={onShowPassIssue}
            onTalkPassIssue={onTalkPassIssue}
            workspaceOpen={workspaceOpen && !workReentryRequired.current}
            carriedInsight={workReentryRequired.current ? null : arrivalInsight}
            carriedInsightReturnMode={carriedInsightReturnMode}
            attentionReturnItemId={attentionReturnItemId}
            lineageReturnChapterId={lineageReturnChapterId}
            lineageReturnCandidateId={lineageReturnCandidateId}
            workspaceInsight={workReentryRequired.current ? null : workspaceInsight}
            editorialThread={scopedEditorialThread}
            earlierEditorialThread={heldApplicationThread}
            relationshipChoices={!workReentryRequired.current ? relationshipChoices : []}
            conversationChoices={!workReentryRequired.current ? conversationChoices : []}
            onChooseConversation={chooseConversation}
            onStartNewFromChoice={startNewFromChoice}
            maiaRelationship={scopedA2Relationship}
            maiaRelationshipChoices={scopedA2Relationship ? a2RelationshipChoices : []}
            maiaRelationshipPhase={currentLivingWorkScope
              && (scopedA2Relationship || a2MessageScopeRef.current === currentLivingWorkScope)
              ? a2RelationshipPhase : 'idle'}
            maiaRelationshipBusy={Boolean(currentLivingWorkScope) && a2RelationshipBusy}
            maiaRelationshipMessage={currentLivingWorkScope
              && a2MessageScopeRef.current === currentLivingWorkScope
              ? a2RelationshipMessage : null}
            carrySourceAvailable={carryPostureAvailable
              && Boolean(scopedA2Relationship) && Boolean(scopedEditorialThread)}
            carryChooser={scopedA2Relationship && scopedEditorialThread
              ? carryChooser.kind === 'ready'
                ? { kind: 'ready', sources: carryChooser.sources }
                : { kind: carryChooser.kind }
              : { kind: 'closed' }}
            selectedCarrySource={scopedA2Relationship && scopedEditorialThread ? selectedCarrySource : null}
            suggestedVersion={suggestedVersion}
            appliedVersionId={scopedEditorialThread?.application
              && !scopedEditorialThread.application.undone
              ? scopedEditorialThread.application.versionId
              : scopedEditorialThread ? appliedVersionId : null}
            editorialDraft={workReentryRequired.current ? '' : editorialDraft}
            editorialDepth={editorialDepth}
            editLatitude={editLatitude}
            mayRemoveParagraphs={mayRemoveParagraphs}
            mayProposeImmediately={mayProposeImmediately}
            voiceNotice={scopedEditorialThread ? voiceNotice : null}
            sessionPosture={sessionPosture}
            onChooseSessionPosture={chooseSessionPosture}
            editorialBusy={editorialBusy && !workReentryRequired.current}
            adoptionBusy={adoptionBusy && !workReentryRequired.current}
            memberVersionBusy={memberVersionBusy && !workReentryRequired.current}
            planHandoffNotice={planHandoffNotice}
            onDismissPlanHandoffNotice={() => setPlanHandoffNotice(null)}
            editorialFailure={workReentryRequired.current
              ? 'This Living Work has its own MAIA context. Earlier manuscript conversations are not shared automatically.'
              : editorialFailure}
            editorialNotice={scopedEditorialThread ? editorialNotice : null}
            adoptionOutcome={scopedEditorialThread ? adoptionOutcome : null}
            undoMessage={scopedEditorialThread ? undoMessage : null}
            lastMaiaEditorialTurn={lastMaiaEditorialTurn}
            pendingEditorialText={editorialBusy ? pendingEditorialText : null}
            onOpenWorkspace={openWorkspace}
            onDismissCarriedInsight={() => {
              if (!currentContextGesture()) return;
              setArrivalInsight(null);
              setWorkspaceInsight(null);
            }}
            onCloseWorkspace={closeWorkspace}
            onReturnToStartingPassage={returnToStartingPassage}
            canReturnToStartingPassage={Boolean(
              !workReentryRequired.current
              && workspaceReturn.current?.livingWorkScope === currentLivingWorkScope
              && workspaceReturn.current?.focusId
              && workspaceReturn.current.focusId !== focusId
            )}
            onDepth={(value) => { if (currentContextGesture()) setEditorialDepth(value); }}
            onInstruction={(text) => { if (currentContextGesture()) setEditorialDraft(text); }}
            onSendEditorial={(text, options) => sendEditorial(text, options)}
            onStopEditorial={stopEditorialForAuthor}
            onOpenWithMaia={openWithMaia}
            openingFailure={openingFailure}
            onSelectVersion={(id) => {
              if (!scopedEditorialThread || workReentryRequired.current
                || !currentWorkGesture()) return;
              setSuggestedVersionId(id);
              setAdoptionOutcome(null);
              setEditorialFailure(null);
            }}
            onApply={() => void applySuggested()}
            // A no-op guarded callback remains callable for an old mounted
            // control, but the UI only displays Undo with a current scoped
            // application. It must never use a stale Work A authorization.
            onUndo={() => void undoSuggested()}
            onGoBackWords={(typed) => goBackByWordsRef.current?.(typed) ?? false}
            onMaiaReplyWithoutOffer={() => setMaiaAct((was) => was && was.act.kind === 'offer' && was.phase === 'offered' && !was.stale
              ? { ...was, stale: true, seq: ++maiaActSeq.current } : was)}
            registerUseByWords={registerUseByWords}
            onStepBack={() => stepBackRef.current?.('') ?? false}
            seedTalk={seedTalk}
            onSaveMember={saveMemberRevision}
            onUseVersion={useVersionNow}
            onSaveWorking={saveWorkingRevision}
            onKeep={() => {
              if (!scopedEditorialThread || workReentryRequired.current
                || !currentWorkGesture()) return;
              setSuggestedVersionId(null);
              setAdoptionOutcome(null);
              setEditorialFailure('Current wording retained. Your saved alternatives remain in the version list.');
              if (focusId) setKeepNoteFor({ sectionId: focusId, label: focusSection?.heading ?? null });
            }}
            onLatitude={setEditLatitude}
            onMayRemoveParagraphs={setMayRemoveParagraphs}
            onMayProposeImmediately={setMayProposeImmediately}
            onReviseInsight={reviseInsightPassage}
            onChoosePassage={chooseOwnPassage}
            onStartFreshConversation={startFreshConversation}
            earlierConversations={earlierConversations?.sectionId === focusId
              ? stillOffPage(earlierConversations.items, writingRef.current?.bodyOf(focusId) ?? focusSection?.body ?? '')
                .filter((c) => c.threadId !== scopedEditorialThread?.threadId) : []}
            returnOffer={returnOffer?.sectionId === focusId && !scopedEditorialThread ? returnOffer : null}
            onReopenEarlierConversation={reopenEarlierConversation}
            reopenedEarlier={reopenedEarlierId !== null && reopenedEarlierId === scopedEditorialThread?.threadId}
            onChooseRelationship={(threadId) => void chooseRelationship(threadId)}
            onBeginMaiaRelationship={() => void beginA2Relationship()}
            onChooseMaiaRelationship={(relationshipId) => void chooseA2Relationship(relationshipId)}
            onLeaveMaiaRelationship={leaveA2Relationship}
            onOpenCarryChooser={openCarryChooser}
            onCloseCarryChooser={closeCarryChooser}
            onSelectCarrySource={selectCarrySource}
            onRemoveCarrySource={removeCarrySource}
          />
        );
      }}
    </RebuildWritingBoundary>
    </>
  );
}
