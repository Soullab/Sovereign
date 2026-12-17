'use client';

import type { ExampleOriginRef } from '@/lib/writersStudio/exampleOrigin';
import { MaiaRelationshipPromise } from './MaiaQuestionsOnlyCopy';
import { apiFetch, getValidMemberId } from '@/lib/http/apiBase';
import { resolveSessionSanctuaryForMember } from '@/lib/settings/sessionSanctuaryInit';
import { relationshipGateCopy } from '@/lib/writersStudio/relationshipGateCopy';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { asksToUseExample, WHICH_WORDING_NOTICE } from '@/lib/writersStudio/exampleOrigin';
import { chooseReplyLength } from '@/lib/writersStudio/replyLengthPreference';
import { parseAnswerChoices } from '@/lib/writersStudio/answerChoices';
import {
  EDITORIAL_APPROACHES,
  approachNote,
  alternativeLabel,
  passageContext,
} from '@/lib/writersStudio/editorialApproaches';
import type {
  RebuildEditorialThread,
  RebuildEditorialVersion,
} from '@/lib/writersStudio/rebuild/editorialCollaboration';
import type { MemberRevisionDraft } from '@/app/writers-studio/insight/RevisionDesk';
import type { EditorialDepth } from '@/lib/writersStudio/editorialDepth';
import type { CurrentPostureRead } from '@/lib/sanctuary/currentClientPosture';
import { EDITORIAL_PACKET_LABELS } from '@/lib/writersStudio/editorialIntelligence';
import { teachingQuestion, type TeachingAnchor } from '@/lib/writersStudio/teachingTurn';
import type { TurnShape } from '@/lib/writersStudio/conversationTurn';
import { passageActQuestion, type PassageAct as PassageActId } from '@/lib/writersStudio/passageActs';
import type { ArrivalOriginRef } from '@/lib/writersStudio/arrivalOrigin';
import { parseStudioActions, type StudioActionId } from '@/lib/writersStudio/studioActions';
import FocusConversation from './FocusConversation';
import { CORRECTION_OFFER_ACCEPT, CORRECTION_OFFER_COPY, CORRECTION_OFFER_DECLINE, correctionOfferFor } from '@/lib/writersStudio/correctionOffer';
import { createWriterCorrection } from '@/lib/writersStudio/writerCorrectionsClient';
import P4R1VoiceCapture from './P4R1VoiceCapture';
import { cardBaseFor, PLACE_UNCONFIRMED_NOTE } from '@/lib/writersStudio/conversationPassage';
import { TURN_SHOWN_IN_FULL_LIMIT } from '@/lib/writersStudio/wordsHeldInThread';
import { EARLIER_CONVERSATION_NOTE, EARLIER_CONVERSATION_PASSAGE_LABEL } from '@/lib/writersStudio/earlierConversations';

/** A passage act the writer chose: plain data, so a held act runs with the
 *  panel's current props rather than those from before the gates were met. */
export interface PassageAct {
  label: string;
  prompt: string;
  depth?: EditorialDepth;
  options?: { proposalPolicy?: 'allow' | 'reply_only'; proposalRequested?: boolean; teachingAnchor?: TeachingAnchor; passageAct?: PassageActId; turnShape?: TurnShape; exampleOrigin?: ExampleOriginRef };
}

export interface EditorialDancePanelProps {
  manuscriptTitle: string;
  showOriginal?: boolean;
  /** Where the writer arrived from (F1): identities only. The server loads the
   *  observation from the member's own saved reading and frames it for MAIA. */
  origin?: ArrivalOriginRef | null;
  currentText: string;
  sectionBody: string;
  thread: RebuildEditorialThread | null;
  version: RebuildEditorialVersion | null;
  lastMaiaTurn: RebuildEditorialThread['turns'][number] | null;
  appliedVersionId: string | null;
  busy: boolean;
  message: string | null;
  /** Informational, never a failure: e.g. an older conversation was left untouched. */
  notice?: string | null;
  /** When present, passage work needs a MAIA relationship for this Work; the
   * writer begins or continues one here. Absent means no such gate applies. */
  maiaRelationship?: {
    active: boolean;
    busy: boolean;
    choices: readonly { id: string; createdAt: string }[];
    message: string | null;
    onBegin: () => void;
    onChoose: (relationshipId: string) => void;
  } | null;
  undoMessage: string | null;
  sessionPosture: CurrentPostureRead;
  onChooseSessionPosture: (sanctuary: boolean) => void;

  onSelectVersion: (id: string) => void;
  /** Design 1B: the writer clicked a control MAIA offered. Navigation only. */
  onStudioAction?: (id: StudioActionId) => void;
  /**
   * Resolves `true` only once MAIA's reply is shown. A composer keeps the writer's
   * words until then, so a refusal or a failed send never costs them their message.
   * A host that returns nothing keeps the older clear-on-send behaviour.
   */
  onSend: (text?: string, options?: { proposalPolicy?: 'allow' | 'reply_only'; proposalRequested?: boolean; teachingAnchor?: TeachingAnchor; turnShape?: TurnShape; passageAct?: PassageActId; origin?: ArrivalOriginRef; exampleOrigin?: ExampleOriginRef }) => void | Promise<boolean>;
  onSaveMember: (draft: MemberRevisionDraft) => Promise<boolean>;
  onApply: () => void;
  /** Founder 2026-12-15: the writer's own typed "use that" in this passage conversation. The panel answers whether it
   *  acted (placed the latest version, or asked which one); the controller then sends nothing to MAIA. */
  registerUseByWords?: (handler: ((typed: string) => boolean) | null) => void;
  /** Founder 2026-12-15: "See it in the whole" — the same crossing as typing "let's step back". */
  onStepBack?: () => boolean;
  onUndo?: () => void;
  /**
   * The Living Work this passage belongs to. Present → the passage room may offer to keep a
   * plain disagreement as a correction, through the SAME route and wording as the Work
   * conversation (#2358), so it carries into both conversations. Absent → no offer.
   */
  livingWorkId?: string | null;
  onKeep: () => void;
  /** Conversation-first step 3: save MAIA's option as the writer's version and apply it, in one act. */
  onUseVersion?: (draft: MemberRevisionDraft) => Promise<boolean>;
  /** Conversation-first step 3: the writer's just-sent words while MAIA answers. */
  pendingQuestion?: string | null;
  /** Conversation-first step 5: the change-by-change mode (Craftsman's Table, compact), opened by Adjust. */
  deeper?: ReactNode;
  /** Step 5b: the writer paused MAIA's revisions for this passage (she keeps talking). */
  revisionsPaused?: boolean;
  /** The Work's Studio program line for "not yet" (e.g. "I haven’t read your essay with you yet."). */
  notYetCopy?: string;
  onDepth: (depth: EditorialDepth) => void;
  /** An act the writer asked for from outside the panel (the Write menu's
   *  "Teach me about this"). It goes through the same gates as a card. */
  requestedAct?: (PassageAct & { key: number }) | null;
  onRequestedActTaken?: () => void;
  /** Conversation Stage (founder R1, 2026-11-04): one wide conversation, the
   *  passage pinned above, options as turns. Replaces the Focus layout. */
  stage?: boolean;
  /** R2 "MAIA opens": set ONLY where the conversation was entered by the writer's deliberate
   *  gesture (the passage room). Never set from selection or a side panel. */
  autoOpenWithMaia?: boolean;
  /** Ask MAIA to speak first. The controller owns every law; this only asks. */
  onOpenWithMaia?: () => void | Promise<boolean>;
  /** Founder ruling 2026-11-05: several of this Work's conversations on the passage, latest
   *  first. The writer chooses which to continue (or starts a new one); nothing is chosen
   *  for them, and anything they already asked is held until they do. */
  conversationChoices?: readonly RebuildEditorialThread[];
  /** The writer reopened this conversation although its words are no longer on the page: read and talk only. */
  reopenedEarlier?: boolean;
  onChooseConversation?: (threadId: string) => void;
  onStartNewConversation?: () => void;
  /** Plain, writer-facing text when the opening failed (nothing was sent or recorded). */
  openingFailure?: string | null;
  /** The conversation that still holds an undoable edit after Use this. */
  earlierThread?: RebuildEditorialThread | null;
  /** Back to the page, the passage in place. */
  onBackToPage?: () => void;
}

function latestMaiaVersions(thread: RebuildEditorialThread | null): RebuildEditorialVersion[] {
  return distinctMaiaVersions(thread);
}

function distinctMaiaVersions(thread: RebuildEditorialThread | null): RebuildEditorialVersion[] {
  if (!thread) return [];
  const seenPurpose = new Set<string>();
  const seenWording = new Set<string>();
  const out: RebuildEditorialVersion[] = [];

  for (const candidate of thread.versions.filter((version) => version.author === 'maia').slice().reverse()) {
    const purpose = purposeOf(candidate, thread.versions.findIndex((version) => version.id === candidate.id))
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    const wording = candidate.wording.toLowerCase().replace(/\s+/g, ' ').trim();
    if ((purpose && seenPurpose.has(purpose)) || seenWording.has(wording)) continue;
    if (purpose) seenPurpose.add(purpose);
    seenWording.add(wording);
    out.push(candidate);
  }

  return out.reverse();
}

const PAUSED_NOTE = 'You paused MAIA’s revisions for this passage. She keeps talking; resume in Preferences for new wording.';

/**
 * Clear a composer only after the send is shown to have landed, and only if the writer
 * has not typed more since. A host that returns nothing (older callers, tests) clears
 * at once, as before. A failed send leaves the writer's words in the box. So does a refused one, except an edit
 * refused as too big whose words the conversation shows in full (the host then reports them as landed).
 */
function clearWhenSent(
  sent: void | Promise<boolean>,
  submitted: string,
  setText: (update: (current: string) => string) => void,
): void {
  const clearIfUnchanged = () => setText((current) => (current.trim() === submitted ? '' : current));
  if (!sent || typeof (sent as Promise<boolean>).then !== 'function') {
    clearIfUnchanged();
    return;
  }
  (sent as Promise<boolean>).then((ok) => { if (ok) clearIfUnchanged(); }, () => { /* keep the words */ });
}

/** Step 3: about a sentence of the surrounding text on each side of the option. */
function aroundBefore(text: string): string {
  return (text.length > 140 ? '…' : '') + text.slice(-140);
}
function aroundAfter(text: string): string {
  return text.slice(0, 140) + (text.length > 140 ? '…' : '');
}

function purposeOf(version: RebuildEditorialVersion, index: number): string {
  return alternativeLabel(version, index).replace(/ · v\d+$/, '');
}

/** Her two packet parts, spoken: "I notice …" then "I'd try …". The labels are gone on the
 *  stage, so the clauses must carry the voice themselves, never stand as fragments. */
function spokenEdit(friction: string | null, tryNext: string | null): string {
  const lead = (lead: string, text: string | null) => {
    if (!text) return null;
    const t = text.trim();
    if (/^(I|I’|I'|My|We)\b/.test(t)) return t;
    return lead + ' ' + t.charAt(0).toLowerCase() + t.slice(1);
  };
  return [lead('I notice', friction), lead('I’d try', tryNext)].filter(Boolean).join('\n\n');
}

function changeCount(parts: ReadonlyArray<{ kind: string }>): string {
  let n = 0; let inChange = false;
  for (const p of parts) {
    const changed = p.kind !== 'same';
    if (changed && !inChange) n += 1;
    inChange = changed;
  }
  return n === 0 ? 'No change' : n === 1 ? 'One change' : n + ' changes';
}

function firstUsefulSentence(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  const match = trimmed.match(/^([\s\S]{1,240}?[.!?])(?:\s|$)/);
  return (match?.[1] ?? trimmed.slice(0, 240)).trim();
}

type DiffPart = { kind: 'same' | 'remove' | 'add'; text: string };

function coalesceDiff(parts: DiffPart[]): DiffPart[] {
  const out: DiffPart[] = [];
  for (const part of parts) {
    if (!part.text) continue;
    const last = out[out.length - 1];
    if (last?.kind === part.kind) last.text += part.text;
    else out.push({ ...part });
  }
  return out;
}

function wordDiff(original: string, edited: string): DiffPart[] {
  if (original === edited) return [{ kind: 'same', text: original }];
  const a = original.split(/(\s+)/).filter(Boolean);
  const b = edited.split(/(\s+)/).filter(Boolean);
  if (a.length * b.length > 160000) {
    return [
      { kind: 'remove', text: original },
      { kind: 'add', text: edited },
    ];
  }
  const dp = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      dp[i]![j] = a[i] === b[j]
        ? dp[i + 1]![j + 1]! + 1
        : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }
  const parts: DiffPart[] = [];
  let i = 0; let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { parts.push({ kind: 'same', text: a[i]! }); i += 1; j += 1; }
    else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) { parts.push({ kind: 'remove', text: a[i]! }); i += 1; }
    else { parts.push({ kind: 'add', text: b[j]! }); j += 1; }
  }
  while (i < a.length) { parts.push({ kind: 'remove', text: a[i++]! }); }
  while (j < b.length) { parts.push({ kind: 'add', text: b[j++]! }); }
  return coalesceDiff(parts);
}

type EditorialSummary = {
  preserve: string | null;
  friction: string | null;
  tryNext: string | null;
  changed: string | null;
  why: string | null;
  readerEffect: string | null;
  protected: string | null;
};

function editorialSummary(text: string): EditorialSummary {
  const lines = text.split(/\n+/).map((line) => line.trim()).filter(Boolean);
  const pick = (pattern: RegExp) => {
    const hit = lines.find((line) => pattern.test(line));
    return hit ? hit.replace(pattern, '').trim() || null : null;
  };
  const compact = text.replace(/\s+/g, ' ').trim();
  const extract = (label: RegExp): string | null => {
    const labels = '(?:What changed|Why|Reader effect(?: \\(hypothesis only\\))?|What I protected)';
    const source = label.source.replace(/^\^/, '');
    const match = compact.match(new RegExp(`${source}\\s*([\\s\\S]*?)(?=\\s+${labels}\\s*:|$)`, 'i'));
    return match?.[1]?.trim() || null;
  };
  return {
    preserve: pick(/^(?:[-*]\s*)?(?:\d+[.)]\s*)?What I[’']d preserve:\s*/i),
    friction: pick(/^(?:[-*]\s*)?(?:\d+[.)]\s*)?Friction I notice:\s*/i),
    tryNext: pick(/^(?:[-*]\s*)?(?:\d+[.)]\s*)?What I[’']d try:\s*/i),
    changed: extract(/What changed:\s*/i),
    why: extract(/Why:\s*/i),
    readerEffect: extract(/Reader effect(?: \(hypothesis only\))?:\s*/i),
    protected: extract(/What I protected:\s*/i),
  };
}

function teachPassagePrompt(): string {
  return teachingQuestion('passage');
}

export default function EditorialDancePanel(props: EditorialDancePanelProps) {
  const [workingText, setWorkingText] = useState('');
  const [startPrompt, setStartPrompt] = useState('');
  const [workingFromVersionId, setWorkingFromVersionId] = useState<string | null>(null);
  const [purpose, setPurpose] = useState('');
  const [talk, setTalk] = useState('');
  const [reviewedText, setReviewedText] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [localMessage, setLocalMessage] = useState<string | null>(null);
  const [showContext, setShowContext] = useState(false);
  const [showDepth, setShowDepth] = useState<'none'|'why'|'teach'|'advanced'>('none');
  // Step 3: the option card's "More" fold and its one-press apply.
  const [moreOpen, setMoreOpen] = useState(false);
  const [using, setUsing] = useState(false);
  const [deeperOpen, setDeeperOpen] = useState(false);
  const workingRef = useRef<HTMLTextAreaElement | null>(null);
  const stageComposerRef = useRef<HTMLTextAreaElement | null>(null);
  const stageEndRef = useRef<HTMLDivElement | null>(null);
  const useByWordsRef = useRef<((typed: string) => boolean) | null>(null);
  const registerUseByWords = props.registerUseByWords;
  useEffect(() => {
    if (!registerUseByWords) return;
    registerUseByWords((typed) => useByWordsRef.current?.(typed) ?? false);
    return () => registerUseByWords(null);
  }, [registerUseByWords]);
  const [stageChangeFor, setStageChangeFor] = useState<string | null>(null);
  const [stageWhyFor, setStageWhyFor] = useState<number | null>(null);
  const [stageUsing, setStageUsing] = useState<string | null>(null);
  /* Founder 2026-12-15: "make suggestion box editable … we work it out there and refine it". The writer's own wording
     for one of MAIA's versions, held here until they use it, ask MAIA about it, or go back to hers. */
  const [stageEdit, setStageEdit] = useState<{ id: string; text: string } | null>(null);
  const [usedOwn, setUsedOwn] = useState<Record<string, string>>({});
  useEffect(() => {
    // The newest turn, or MAIA thinking, stays in view at the bottom of the stage.
    if (!props.stage) return;
    const end = stageEndRef.current;
    end?.scrollIntoView?.({ block: 'end' });
    /* Founder 2026-12-17 (real walk): a long reply with its card was scrolled to the end, so her opening sat above the
       panel's top edge. When the newest turn is MAIA's, her reply starts in view; the card follows below it. */
    const latest = props.thread?.turns[props.thread.turns.length - 1];
    if (!end || props.busy || props.pendingQuestion || latest?.speaker !== 'maia') return;
    const replies = end.parentElement?.querySelectorAll<HTMLElement>('li[data-turn-speaker="maia"]:not([data-stage-gate]):not([data-stage-opening])');
    const reply = replies && replies.length ? replies[replies.length - 1] : null;
    let scroller: HTMLElement | null = end.parentElement;
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
    if (!reply || !scroller) return;
    const above = scroller.getBoundingClientRect().top - reply.getBoundingClientRect().top;
    if (above > 0) scroller.scrollTop -= above + 8;
  }, [props.stage, props.thread?.turns.length, props.pendingQuestion, props.busy]);
  const [postureNudge, setPostureNudge] = useState(false);
  const postureRef = useRef<HTMLDivElement | null>(null);
  const [relationshipNudge, setRelationshipNudge] = useState(false);
  /* The act the writer asked for while a gate was still open. It continues by
     itself once the writer has answered both gates, and never before. */
  const [heldAct, setHeldAct] = useState<PassageAct | null>(null);
  /* Correction offer (E0 walk 2026-11-23): a correction given here never reached the Work
     conversation, because nothing here offered to keep it. Answered offers are remembered by
     "thread:turn" so the offer never nags; nothing is kept without the writer's press. */
  const [correctionAnswered, setCorrectionAnswered] = useState<ReadonlySet<string>>(() => new Set());
  const [correctionBusy, setCorrectionBusy] = useState(false);
  const [correctionNote, setCorrectionNote] = useState<{ key: string; text: string } | null>(null);
  /* Review of #2380 (2026-11-23): keeping a correction is a REVIEWED step, as in the Work
     conversation. The writer sees their words in an editable box and presses "Keep correction";
     nothing is kept by the offer itself. */
  const [correctionDraft, setCorrectionDraft] = useState<{ key: string; text: string } | null>(null);
  /* Only the writer's own typed or spoken messages may be offered for keeping. A stored author
     turn can be a composed request that carries draft wording and instructions (sendTalk, the
     edit acts); those must never become a correction. Exact text, this session only: a missed
     offer after a reload is the safe failure. */
  const ownWordsRef = useRef<Set<string>>(new Set());
  const sendOwnWords = (text: string, options: Parameters<typeof props.onSend>[1]) => {
    ownWordsRef.current.add(text.trim());
    return props.onSend(text, options);
  };
  const relationshipRef = useRef<HTMLDivElement | null>(null);
  const relationshipBlocks = Boolean(props.maiaRelationship && !props.maiaRelationship.active);

  const postureOpen = props.sessionPosture.resolved && !props.sessionPosture.sanctuary;
  useEffect(() => {
    if (postureOpen) setPostureNudge(false);
  }, [postureOpen]);
  useEffect(() => {
    if (!relationshipBlocks) setRelationshipNudge(false);
  }, [relationshipBlocks]);

  const versions = props.thread?.versions ?? [];
  const maiaVersions = useMemo(() => latestMaiaVersions(props.thread), [props.thread]);
  const selectedIndex = props.version
    ? versions.findIndex((candidate) => candidate.id === props.version!.id)
    : -1;
  const selectedLabel = props.version
    ? purposeOf(props.version, Math.max(selectedIndex, 0))
    : 'MAIA’s recommendation';

  const context = passageContext(props.sectionBody, props.currentText);
  const recommendation = props.version?.author === 'maia'
    ? props.version
    : [...maiaVersions].reverse()[0] ?? null;
  // Design 1B: markers are never shown as text; at most one becomes a button.
  const reply = props.lastMaiaTurn?.body ? parseStudioActions(props.lastMaiaTurn.body, 'passage-focus') : null;
  const replyAction = reply?.action && props.onStudioAction ? (
    <button type="button" className="p4r1-studio-action" data-studio-action={reply.action.id}
      disabled={props.busy} onClick={() => props.onStudioAction?.(reply.action!.id)}>
      {reply.action.label}
    </button>
  ) : null;
  const summarySource = reply?.text ?? recommendation?.rationale ?? '';
  const conversation = props.thread?.turns ?? [];
  // Step 3: MAIA's latest turn is shown as the option card, not repeated above it.
  const optionApplied = Boolean(props.appliedVersionId && props.onUndo);
  /* ⛔ Undo is shown only when the server offers it for this conversation's edit. This is the NON-stage card, which
     the product does not currently mount; the control the product shows is gated in CraftsmansTableR1.tsx. */
  const optionUndoable = optionApplied && props.thread?.application?.undone === false
    && props.thread.application.canUndo === true;
  /* Step 3: "Use this" is one act. The writer's version is MAIA's wording, saved by
     this press, then applied; the controller keeps every gate and read-back. */
  const useThis = async () => {
    if (!props.onUseVersion || !props.thread?.targetSectionId || !recommendation || using) return;
    setUsing(true);
    setLocalMessage(null);
    try {
      const ok = await props.onUseVersion({
        threadId: props.thread.threadId,
        sectionId: props.thread.targetSectionId,
        // The new version replaces whatever is latest in this conversation; after an
        // Undo that is the writer's earlier save, not MAIA's option (else 409).
        supersedes: props.thread.headVersionId ?? recommendation.id,
        text: recommendation.wording,
        purpose: purposeOf(recommendation, versions.findIndex((v) => v.id === recommendation.id)).slice(0, 80),
      });
      if (!ok) setLocalMessage('That could not be applied just now. Your manuscript is unchanged.');
    } finally {
      setUsing(false);
    }
  };
  // "Adjust" opens the change-by-change mode when Focus has one (step 5);
  // otherwise the writer's own working version, under More.
  const adjustOwn = () => {
    if (props.deeper) { setDeeperOpen((open) => !open); return; }
    setMoreOpen(true);
    setTimeout(() => workingRef.current?.focus(), 0);
  };
  // Only the turn that produced the option is folded into the card. A reply-only
  // turn after it (Discuss, Teach) stays in the conversation, or it would vanish.
  const lastTurn = conversation[conversation.length - 1];
  const lastTurnIsReplyOnly = lastTurn?.speaker === 'maia' && lastTurn.adjunct === null;
  const conversationBeforeOption = lastTurn?.speaker === 'maia' && !lastTurnIsReplyOnly
    ? conversation.slice(0, -1)
    : conversation;
  const summary = editorialSummary(summarySource);
  const hasStructuredSummary = Boolean(summary.preserve || summary.friction || summary.tryNext);
  const changeSummary = editorialSummary(props.version?.rationale ?? recommendation?.rationale ?? '');
  const hasChangeSummary = Boolean(
    changeSummary.changed || changeSummary.why || changeSummary.readerEffect || changeSummary.protected,
  );
  const changedWords = useMemo(
    () => wordDiff(props.currentText, props.version?.wording ?? recommendation?.wording ?? props.currentText),
    [props.currentText, props.version?.wording, recommendation?.wording],
  );

  useEffect(() => {
    if (!props.version) return;
    if (workingFromVersionId === props.version.id) return;

    const sameWords = workingText === props.version.wording;
    setWorkingFromVersionId(props.version.id);
    setWorkingText(props.version.wording);
    setPurpose(purposeOf(props.version, Math.max(selectedIndex, 0)));

    /* Saving the exact words the writer already reviewed in context changes
       durable identity, not the reviewed wording. Preserve that review only
       when the text is byte-for-byte the same. */
    if (!sameWords) {
      setReviewedText(null);
      setShowContext(false);
    }
    setLocalMessage(null);
  }, [props.version?.id]);

  const memberVersionMatchingDraft = props.thread?.versions.find((candidate) =>
    candidate.author === 'member' && candidate.wording === workingText,
  ) ?? null;

  const reviewedCurrentDraft = reviewedText === workingText;
  const applyReady = Boolean(
    memberVersionMatchingDraft
    && props.version?.id === memberVersionMatchingDraft.id
    && reviewedCurrentDraft
    && props.appliedVersionId !== memberVersionMatchingDraft.id,
  );

  const chooseVersion = (candidate: RebuildEditorialVersion) => {
    props.onSelectVersion(candidate.id);
    setWorkingFromVersionId(candidate.id);
    setWorkingText(candidate.wording);
    setPurpose(purposeOf(candidate, versions.findIndex((v) => v.id === candidate.id)));
    setReviewedText(null);
    setShowContext(false);
    setLocalMessage(null);
  };

  const requestDirection = (id: typeof EDITORIAL_APPROACHES[number]['id']) => {
    const approach = EDITORIAL_APPROACHES.find((candidate) => candidate.id === id)!;
    props.onSend([
      approachNote(id),
      'Offer one possible revision of this exact passage in that direction.',
      'Begin the rationale with "Editorial purpose: ' + approach.label + '".',
      'Then include four short rationale lines: "What changed: …", "Why: …", "Reader effect: …", and "What I protected: …".',
      'Preserve my stated intention and voice. Separate meaning changes from style changes.',
      'Treat any reader effect as a hypothesis. Do not invent personal experience, quotations, sources, or unseen evidence.',
      'Nothing is to be applied automatically.',
    ].join('\n\n'), { proposalPolicy: 'allow', proposalRequested: true });
  };

  const adjustProposal = (instruction: string) => {
    const selected = props.version?.wording ?? recommendation.wording;
    props.onSend([
      instruction,
      'Original passage:',
      props.currentText,
      '',
      'Currently selected proposal:',
      selected,
      '',
      'Work from these exact two texts. Do not silently broaden the edit or substitute a different locus.',
      'Return at most one new proposal. Preserve my voice, intention, subject, and intentional ambiguity.',
      'The adjusted proposal must differ meaningfully from the currently selected proposal. If no meaningful adjustment in the requested direction is possible, reply without a new proposal and explain why.',
      'In the rationale include: "What changed: …", "Why: …", "Reader effect: …", and "What I protected: …".',
      'Treat reader effect as a hypothesis. Nothing is applied automatically.',
    ].join('\n'), { proposalPolicy: 'allow', proposalRequested: true });
  };

  const sendTalk = () => {
    const q = talk.trim();
    if (!q || !props.thread) return;
    const sent = props.onSend([
      'My working revision (not applied):',
      workingText,
      '',
      'What I want from you:',
      q,
      '',
      'Treat my working revision as the wording I am shaping now. Do not silently restore your earlier proposal.',
      'Respond to my intention first. If you suggest wording, explain what it changes and what might be lost. Nothing is to be applied automatically.',
    ].join('\n'));
    clearWhenSent(sent, q, setTalk);
  };

  const saveMemberVersion = async () => {
    if (!props.thread?.targetSectionId || !props.version || saving) return;
    setSaving(true);
    setLocalMessage(null);
    try {
      const ok = await props.onSaveMember({
        threadId: props.thread.threadId,
        sectionId: props.thread.targetSectionId,
        supersedes: props.version.id,
        text: workingText,
        ...(purpose.trim() ? { purpose: purpose.trim() } : {}),
      });
      setLocalMessage(ok
        ? 'Your wording is saved as your version. The manuscript is still unchanged.'
        : 'Your wording could not be saved just now. It is still held here.');
    } finally {
      setSaving(false);
    }
  };

  // F1: the writer's turn is only their words. On the first turn after arriving from
  // a Develop or Review observation, the reference travels as a closed field and the
  // server frames the observation from the member's own saved reading.
  const withOrigin = <T extends object>(options?: T): (T & { origin?: ArrivalOriginRef }) | undefined => {
    if (!props.origin || props.thread) return options;
    return { ...(options ?? {}), origin: props.origin } as T & { origin: ArrivalOriginRef };
  };

  const begin = (
    prompt: string,
    depth?: EditorialDepth,
    options?: { proposalPolicy?: 'allow' | 'reply_only'; proposalRequested?: boolean; teachingAnchor?: TeachingAnchor; passageAct?: PassageActId; exampleOrigin?: ExampleOriginRef },
  ) => {
    if (depth) props.onDepth(depth);
    props.onSend(prompt, withOrigin(options));
  };

  const sendOpenPrompt = () => {
    const q = startPrompt.trim();
    if (!q) return;
    if (relationshipBlocks) {
      setRelationshipNudge(true);
      relationshipRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
      return;
    }
    // Design 3C: only the writer's words are their turn; the conversational
    // shape is server-owned (turnShape), like a Teach-me's (F1).
    clearWhenSent(sendOwnWords(q, withOrigin({ turnShape: 'conversation' as const })), q, setStartPrompt);
  };

  const postureBlocksEditorial = !props.sessionPosture.resolved || props.sessionPosture.sanctuary;
  const choiceBlocks = !props.thread && (props.conversationChoices?.length ?? 0) > 1;
  /* A card chosen before the posture is answered must answer the click: it
     points the writer at the posture choice instead of silently doing nothing,
     and holds the act so it continues once the writer has answered.
     ⛔ It never chooses a posture, never begins a relationship, and never sends
     anything while a gate is open. Under Sanctuary nothing continues. */
  const runAct = (act: PassageAct) => begin(act.prompt, act.depth, act.options);
  const startAct = (act: PassageAct) => {
    if (postureBlocksEditorial) {
      setHeldAct(act);
      setPostureNudge(true);
      postureRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
      return;
    }
    // Beginning a relationship is the writer's own act; a card never does it.
    if (relationshipBlocks) {
      setHeldAct(act);
      setRelationshipNudge(true);
      relationshipRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
      return;
    }
    if (choiceBlocks) { setHeldAct(act); return; }
    setHeldAct(null);
    runAct(act);
  };
  /* ASKING IS CONSENT (founder 2026-12-14, #1800). A question the writer sent answers the gates that only ask "may we talk?":
     an UNANSWERED privacy choice becomes an ordinary session, the Work's latest relationship with MAIA continues (or begins),
     and the latest conversation about this passage continues. Nothing happens without a question the writer sent.
     ⛔ Only "not yet answered" is answered here, and only for a member whose ACCOUNT default is ordinary: "nothing saved on this device"
     means "use the account default" (studioPosture.ts). A private default, or one that cannot be read, is asked, never assumed.
     ⛔ Settings that could not be read stay closed, and Sanctuary never sends. */
  const [accountAsks, setAccountAsks] = useState(false);
  const postureUnchosen = !props.sessionPosture.resolved && props.sessionPosture.reason === 'no_live_settings' && !accountAsks;
  const askConsents = Boolean(heldAct) && !props.busy && !(props.sessionPosture.resolved && props.sessionPosture.sanctuary);
  const consentAskedRef = useRef<string | null>(null);
  const latestConsent = useRef({ open: false, choose: props.onChooseSessionPosture });
  latestConsent.current = { open: askConsents && postureUnchosen, choose: props.onChooseSessionPosture };
  useEffect(() => () => { latestConsent.current.open = false; }, []);
  useEffect(() => {
    if (!askConsents) { consentAskedRef.current = null; return; }
    const step = postureBlocksEditorial ? (postureUnchosen ? 'posture' : null)
      : relationshipBlocks ? 'relationship' : choiceBlocks ? 'conversation' : null;
    if (!step || consentAskedRef.current === step) return;
    if (step === 'posture') {
      consentAskedRef.current = step;
      void resolveSessionSanctuaryForMember({ memberId: getValidMemberId(), fetcher: apiFetch }).catch(() => null).then((account) => {
        const now = latestConsent.current;
        if (!now.open) return; // the writer answered, withdrew the question or left while this was being read
        if (account && !account.sanctuary) now.choose(false); else setAccountAsks(true);
      });
      return;
    }
    if (step === 'relationship') {
      const relationship = props.maiaRelationship;
      if (!relationship || relationship.busy) return;
      consentAskedRef.current = step;
      const latest = [...relationship.choices].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
      if (latest) relationship.onChoose(latest.id); else relationship.onBegin();
      return;
    }
    const latest = props.conversationChoices?.[0];
    if (latest && props.onChooseConversation) { consentAskedRef.current = step; props.onChooseConversation(latest.threadId); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askConsents, postureBlocksEditorial, postureUnchosen, relationshipBlocks, choiceBlocks, props.maiaRelationship?.busy]);
  /* The controller asks "which conversation?" in the middle of sending. The question already sent answers it: the latest one. */
  useEffect(() => {
    if (!props.stage || !choiceBlocks || !props.pendingQuestion) return;
    const latest = props.conversationChoices?.[0];
    if (latest) props.onChooseConversation?.(latest.threadId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.stage, choiceBlocks, props.pendingQuestion]);
  /* Choosing private while a question is waiting takes the question back: it must not go later because the setting changed again. */
  const sanctuaryOn = props.sessionPosture.resolved && props.sessionPosture.sanctuary;
  const wasSanctuary = useRef(sanctuaryOn);
  useEffect(() => {
    if (sanctuaryOn && !wasSanctuary.current) setHeldAct(null);
    wasSanctuary.current = sanctuaryOn;
  }, [sanctuaryOn]);
  /* While the question is answering a gate, the gate is not also put to the writer. A refusal shows its message and the gate. */
  const askInFlight = askConsents && !props.maiaRelationship?.message
    && ((postureBlocksEditorial && postureUnchosen) || (!postureBlocksEditorial && (relationshipBlocks || choiceBlocks)));
  useEffect(() => {
    if (!heldAct || postureBlocksEditorial || relationshipBlocks || choiceBlocks || props.busy) return;
    const act = heldAct;
    setHeldAct(null);
    runAct(act);
    // runAct reads current props; the held act itself is plain data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heldAct, postureBlocksEditorial, relationshipBlocks, choiceBlocks, props.busy]);
  useEffect(() => {
    if (!props.requestedAct) return;
    const { key: _key, ...act } = props.requestedAct;
    props.onRequestedActTaken?.();
    // Held, not run here: it continues through the effect above, once both
    // gates are answered and MAIA is not busy.
    setHeldAct(act);
    if (postureBlocksEditorial) setPostureNudge(true);
    else if (relationshipBlocks) setRelationshipNudge(true);
    // Each request is taken once, identified by its key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.requestedAct?.key]);
  /* R2: MAIA opens. A ref makes this fire at most ONCE per mounted conversation, whatever
     re-renders happen; it waits for both gates and for a quiet, empty thread. A failure
     never re-fires on its own — the writer's "Try again" is the only second attempt. */
  const openAskedRef = useRef(false);
  const openingWanted = Boolean(props.stage && props.autoOpenWithMaia && props.onOpenWithMaia);
  const threadIsEmpty = (props.thread?.turns.length ?? 0) === 0;
  /* The controller declined to open (nothing was sent): show MAIA's plain greeting, never a
     "reading" state that no request stands behind. */
  const [openingDeclined, setOpeningDeclined] = useState(false);
  /* A different conversation (a fresh one, or the real one arriving after load) earns its
     own chance to open; the controller still refuses a thread it has already opened. */
  const conversationKey = props.thread?.threadId ?? null;
  useEffect(() => {
    openAskedRef.current = false;
    setOpeningDeclined(false);
  }, [conversationKey]);
  useEffect(() => {
    if (!openingWanted || openAskedRef.current) return;
    if (postureBlocksEditorial || relationshipBlocks || choiceBlocks || props.busy || !threadIsEmpty) return;
    if (props.openingFailure || heldAct || props.requestedAct || props.pendingQuestion) return;
    openAskedRef.current = true;
    void Promise.resolve(props.onOpenWithMaia?.()).then((sent) => { if (sent === false) setOpeningDeclined(true); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationKey, openingWanted, postureBlocksEditorial, relationshipBlocks, choiceBlocks, props.busy, threadIsEmpty, props.openingFailure, heldAct, props.requestedAct, props.pendingQuestion]);
  /* A request held only because the panel is busy (every gate already answered): MAIA mid-reply, or an Apply or save in flight,
     hence "as soon as I'm free" rather than "when I've finished replying". The gate notice below is not shown on most of
     this path and its words ("When you've answered…") would be wrong for it, so without this the writer saw only "MAIA is
     reading…" and then their request went by itself, with no way to call it back (independent review 2026-12-01). Each layout
     shows exactly one of the two notices. */
  const heldWhileBusy = heldAct && props.busy && !postureBlocksEditorial && !relationshipBlocks && !choiceBlocks ? (
    <p className="p4r1-dance-held" role="status" data-held-while-busy>
      As soon as I’m free, I’ll continue with “{heldAct.label}”.{' '}
      <button type="button" data-held-while-busy-cancel onClick={() => setHeldAct(null)}>Don’t continue</button>
    </p>
  ) : null;
  const heldNotice = heldWhileBusy ?? (heldAct && !askInFlight ? (
    <p className="p4r1-dance-held" role="status" data-held-act>
      When you’ve answered, I’ll continue with “{heldAct.label}”.{' '}
      <button type="button" onClick={() => setHeldAct(null)}>Don’t continue</button>
    </p>
  ) : null);
  const keepWriting = props.onBackToPage ? (
    <button type="button" data-gate-keep-writing onClick={() => { setHeldAct(null); props.onBackToPage?.(); }}>Just keep writing</button>
  ) : null;
  const gateCopy = relationshipGateCopy(props.maiaRelationship?.choices ?? []);
  const relationshipGate = !askInFlight && relationshipBlocks && !postureBlocksEditorial && props.maiaRelationship ? (
    <div
      ref={relationshipRef}
      className={relationshipNudge ? 'p4r1-dance-posture p4r1-dance-posture--nudge' : 'p4r1-dance-posture'}
      role="group"
      aria-label="Relationship with MAIA for this Work"
      data-relationship-gate
    >
      <div>
        {/* F1: the gate is about a kept conversation, not about reading; it never claims what MAIA has or hasn't read. */}
        <b>{props.notYetCopy ?? gateCopy.heading}</b>
        <MaiaRelationshipPromise paused={Boolean(props.revisionsPaused)} />
        {relationshipNudge ? (
          <span role="status" data-relationship-nudge>{gateCopy.nudge}</span>
        ) : null}
        {props.maiaRelationship.message ? <span role="status">{props.maiaRelationship.message}</span> : null}
      </div>
      <div className="p4r1-dance-posture-actions">
        {gateCopy.primary.kind === 'continue' ? (
          <button type="button" data-relationship-continue disabled={props.maiaRelationship.busy}
            onClick={() => props.maiaRelationship!.onChoose((gateCopy.primary as { id: string }).id)}>
            {gateCopy.primary.label}
          </button>
        ) : null}
        <button type="button" disabled={props.maiaRelationship.busy} onClick={props.maiaRelationship.onBegin}>
          {props.maiaRelationship.busy ? 'Starting…' : gateCopy.beginInstead ?? gateCopy.primary.label}
        </button>
        {gateCopy.older.map((choice) => (
          <button
            key={choice.id}
            type="button"
            disabled={props.maiaRelationship!.busy}
            onClick={() => props.maiaRelationship!.onChoose(choice.id)}
          >
            {choice.label}
          </button>
        ))}
        {/* Conversation-stage step 1 (founder decision 2026-11-04): Keep this private turns Sanctuary on and drops any held act;
            it never sends. Just keep writing goes back to the page. */}
        <button type="button" data-gate-keep-private onClick={() => { setHeldAct(null); props.onChooseSessionPosture(true); }}>Keep this private</button>
        {keepWriting}
      </div>
    </div>
  ) : null;
  const whenSpoke = (t: RebuildEditorialThread) => {
    const at = t.turns.at(-1)?.at;
    if (!at) return 'not started';
    const d = new Date(at);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  };
  const howBegan = (t: RebuildEditorialThread) => {
    const first = t.turns.find((x) => x.speaker === 'author')?.body ?? t.turns[0]?.body ?? '';
    const line = first.replace(/\s+/g, ' ').trim();
    return line.length > 70 ? line.slice(0, 70).trimEnd() + '…' : line;
  };
  const conversationGate = !askInFlight && choiceBlocks && !postureBlocksEditorial && !relationshipBlocks ? (
    <div className="p4r1-dance-posture ws-stage-choose" role="group" aria-label="Which conversation to continue" data-conversation-chooser>
      <div><b>We’ve talked about this passage before.</b>
        <span>Shall we continue our latest conversation, or an earlier one?</span></div>
      <div className="p4r1-dance-posture-actions ws-stage-choose-list">
        {(props.conversationChoices ?? []).map((t, i) => (
          <button key={t.threadId} type="button" data-conversation-choice={t.threadId}
            onClick={() => props.onChooseConversation?.(t.threadId)}>
            <b>{i === 0 ? 'Our latest' : 'Earlier'} · {whenSpoke(t)}</b>
            {howBegan(t) ? <span>“{howBegan(t)}”</span> : null}
          </button>
        ))}
        {props.onStartNewConversation ? (
          <button type="button" data-conversation-new onClick={() => props.onStartNewConversation?.()}>Start a new one</button>
        ) : null}
      </div>
    </div>
  ) : null;
  const postureGate = postureBlocksEditorial && !askInFlight ? (
    <div
      ref={postureRef}
      className={postureNudge ? 'p4r1-dance-posture p4r1-dance-posture--nudge' : 'p4r1-dance-posture'}
      role="group"
      aria-label="Choose privacy posture for this session"
    >
      {!props.sessionPosture.resolved ? (
        <>
          <div>
            <b>How would you like me to hold this conversation?</b>
            <span>I won’t guess. Ordinary can be remembered; Sanctuary is never saved.</span>
            {postureNudge ? (
              <span role="status" data-posture-nudge>Choose Ordinary or Sanctuary first, and I’ll continue. I haven’t sent anything.</span>
            ) : null}
          </div>
          <div className="p4r1-dance-posture-actions">
            <button type="button" onClick={() => props.onChooseSessionPosture(false)}>Ordinary</button>
            <button type="button" onClick={() => props.onChooseSessionPosture(true)}>Sanctuary</button>
            {keepWriting}
          </div>
        </>
      ) : (
        <>
          <div>
            <b>Sanctuary is on, so I’m not working on passages.</b>
            <span>Nothing here is saved. Switch to Ordinary when you want me to look at this one. Your passage is unchanged.</span>
            {postureNudge ? (
              <span role="status" data-posture-nudge>Switch to Ordinary and I’ll work on this passage. I haven’t sent anything.</span>
            ) : null}
          </div>
          <div className="p4r1-dance-posture-actions">
            <button type="button" onClick={() => props.onChooseSessionPosture(false)}>Switch to Ordinary</button>
            {keepWriting}
          </div>
        </>
      )}
    </div>
  ) : null;

  const noticeLine = props.notice
    ? <p className="p4r1-dance-notice" role="note" data-editorial-notice>{props.notice}</p>
    : null;

  /* Conversation-first step 4 (founder adoption 2026-11-03): three starters.
     Examples, ideas and a deeper look are things the writer can simply ask for in
     the box below; MAIA answers in the conversational shape. */
  const entryActions = (
    <div className="p4r1-dance-entry-groups" aria-label="Ways to start with this passage">
      <section>
        <div className="p4r1-dance-start-actions">
          <button type="button" disabled={props.busy} onClick={() => startAct({ label: 'Discuss what’s happening', prompt: passageActQuestion('discuss'), options: { proposalPolicy: 'reply_only', passageAct: 'discuss' } })}>
            <b>Discuss what’s happening</b>
            <span>Talk it through with MAIA before changing anything.</span>
          </button>
          <button
            type="button"
            disabled={props.busy || props.revisionsPaused}
            title={props.revisionsPaused ? PAUSED_NOTE : undefined}
            onClick={() => startAct({ label: 'Show edit options', prompt: passageActQuestion('revise'), options: { proposalPolicy: 'allow', proposalRequested: true, passageAct: 'revise' } })}
          >
            <b>Show edit options</b>
            <span>Let MAIA offer a revision direction and other ways this passage could move. Nothing changes until you apply one.</span>
          </button>
          <button type="button" disabled={props.busy} onClick={() => startAct({ label: 'Teach me about the writing', prompt: teachPassagePrompt(), depth: 'learning', options: { proposalPolicy: 'reply_only', teachingAnchor: 'passage' } })}>
            <b>Teach me about the writing</b>
            <span>Help me understand the craft already at work in my own words.</span>
          </button>
        </div>
      </section>
    </div>
  );

  const openPrompt = (
    <div className="p4r1-dance-open-prompt">
      <div className="p4r1-dance-start-prompt">
        <textarea
          value={startPrompt}
          disabled={props.busy || postureBlocksEditorial}
          onChange={(event) => setStartPrompt(event.target.value)}
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
              event.preventDefault();
              sendOpenPrompt();
            }
          }}
          placeholder="Ask about this passage: examples, ideas, a deeper look, or to teach you more…"
          aria-label="What do you want to do with this passage?"
        />
        <button type="button" disabled={props.busy || postureBlocksEditorial || !startPrompt.trim()} onClick={sendOpenPrompt}>
          Ask MAIA
        </button>
      </div>

      <P4R1VoiceCapture
        disabled={props.busy || postureBlocksEditorial}
        onAsk={(text) => sendOwnWords(text, withOrigin({ turnShape: 'conversation' as const }))}
      />
    </div>
  );

  if (!props.thread && !props.stage) {
    return (
      <section className="p4r1-dance p4r1-dance-start" data-editorial-dance>
        <div className="p4r1-dance-empty">
          <span className="p4r1-eyebrow">Work with the passage</span>
          <h3>What would help you here?</h3>
          <p>You can begin with the writing, the idea, the craft, or simply ask MAIA to help you look.</p>
          {postureGate}
          {relationshipGate}
          {heldNotice}
          {props.message ? <p className="p4r1-dance-status" role="status">{props.message}</p> : null}
          {entryActions}
          {openPrompt}
        </div>
      </section>
    );
  }

  /* ── Conversation Stage ────────────────────────────────────────────────
     One wide conversation about the writer's work. The passage stays pinned
     above it; MAIA's options arrive as turns the writer can use, change, talk
     about or undo; gates are MAIA speaking, with their buttons; the box to
     answer her is always at the bottom. Every act below is the same act the
     Focus layout used: nothing here sends, saves or applies on its own. */
  /* Only the Conversation Stage below answers a typed "use that"; any other layout leaves it to MAIA. */
  useByWordsRef.current = null;
  if (props.stage) {
    const turns = props.thread?.turns ?? [];
    const versionById = new Map(versions.map((v) => [v.id, v] as const));
    const application = props.thread?.application;
    /* The standing edit's wording is on the page once but its place is unconfirmed (`recovery.placeUnconfirmed`). */
    const placeUnconfirmedNow = Boolean(application && !application.undone
      && application.placeUnconfirmed === true && application.atItsPlace !== true);
    const appliedWording = application && !application.undone
      ? versionById.get(application.versionId)?.wording ?? null : null;
    /* ⛔ Never beside a reopened earlier conversation: it is not "the previous wording" of this one. */
    const earlier = props.reopenedEarlier ? null : props.earlierThread ?? null;
    const earlierApp = earlier?.application;
    const earlierUndoable = Boolean(earlierApp && !earlierApp.undone && earlierApp.canUndo && props.onUndo);
    // An option row offers Undo only when its wording is the applied wording.
    const appliedShownOnOption = appliedWording !== null && turns.some((t) => {
      const adj = (t as { adjunct?: { kind: string; id: string } | null }).adjunct;
      return t.speaker === 'maia' && adj?.kind === 'version'
        && versionById.get(adj.id)?.wording === appliedWording;
    });
    const appliedUndoUnshown = Boolean(application && !application.undone && application.canUndo
      && props.onUndo && !appliedShownOnOption);
    const lastAuthor = [...turns].reverse().find((t) => t.speaker === 'author')?.body ?? null;
    const pending = props.pendingQuestion && props.pendingQuestion !== lastAuthor ? props.pendingQuestion : null;
    const gatesOpen = Boolean(postureGate || relationshipGate || conversationGate);

    const useVersion = async (version: RebuildEditorialVersion, ownText?: string) => {
      if (!props.onUseVersion || !props.thread?.targetSectionId || stageUsing) return;
      /* ⭐ The writer's edited wording goes through exactly the same act as "Use it": saved as their own version,
         then applied, with Undo. ⛔ Empty wording is never applied. */
      const text = ownText !== undefined ? ownText.trim() : version.wording;
      if (!text) return;
      setStageUsing(version.id);
      setLocalMessage(null);
      try {
        const ok = await props.onUseVersion({
          threadId: props.thread.threadId,
          sectionId: props.thread.targetSectionId,
          supersedes: props.thread.headVersionId ?? version.id,
          text,
          purpose: ownText !== undefined ? 'Writer-shaped version'
            : purposeOf(version, versions.findIndex((v) => v.id === version.id)).slice(0, 80),
        });
        if (!ok) setLocalMessage('That couldn’t be applied just now. Your passage is unchanged.');
        else if (ownText !== undefined) { setUsedOwn((m) => ({ ...m, [version.id]: text })); setStageEdit(null); }
      } finally {
        setStageUsing(null);
      }
    };
    // Change it: only the writer's words are stored; the server adds how to answer.
    const changeVersion = (act: 'option-lighter' | 'option-keep-mine' | 'option-another') => {
      setStageChangeFor(null);
      props.onSend(passageActQuestion(act), { proposalPolicy: 'allow', proposalRequested: true, passageAct: act });
    };
    /* Refine together: MAIA hears the writer's edited wording as the wording now being shaped. Only their words and
       their wording travel; nothing is applied. */
    const askAboutOwn = (version: RebuildEditorialVersion, ownText: string) => {
      if (props.busy || !ownText.trim()) return;
      props.onSend([
        'My version of your suggestion (not applied):',
        ownText.trim(),
        '',
        'What do you think? Help me refine it. Treat my version as the wording I am shaping now; do not restore yours.',
        'If you offer wording, build on mine. Nothing is to be applied automatically.',
      ].join('\n'), { proposalPolicy: 'allow' });
      void version;
    };
    /* ⭐ "Use that", typed by the writer as their own message, is the same act as pressing Use it / Use my version on the
       LATEST suggestion in THIS conversation. ⛔ Not in Sanctuary, not in a reopened earlier conversation, not when the
       place is unconfirmed, not while MAIA is answering. When it is unclear which wording is meant (the writer is editing
       an older suggestion), the Studio asks and changes nothing. Anything else goes to MAIA as an ordinary message. */
    useByWordsRef.current = (typed: string): boolean => {
      if (!asksToUseExample(typed)) return false;
      if (props.busy || stageUsing || postureBlocksEditorial || placeUnconfirmedNow || props.reopenedEarlier === true) return false;
      const latestVersionTurn = [...turns].reverse().find((t) => {
        const adj = (t as { adjunct?: { kind: string; id: string } | null }).adjunct;
        return t.speaker === 'maia' && adj?.kind === 'version' && versionById.has(adj.id);
      });
      const latestId = (latestVersionTurn as { adjunct?: { id: string } } | undefined)?.adjunct?.id;
      const latest = latestId ? versionById.get(latestId) : undefined;
      if (!latest) return false;
      if (stageEdit && stageEdit.id !== latest.id && stageEdit.text.trim() !== (versionById.get(stageEdit.id)?.wording ?? '').trim()) {
        setLocalMessage('Which one do you mean: your edited version, or MAIA’s latest suggestion? Use the button under the one you want.');
        return true;
      }
      const alreadyOn = appliedWording !== null && (appliedWording === latest.wording || appliedWording === usedOwn[latest.id]);
      if (alreadyOn) { setLocalMessage('That version is already in your copy.'); return true; }
      /* "use that" never places wording the writer did not just see (walk 2026-12-16: "Quieter, please" was answered
         without a new offer, and the older one was placed). Once the conversation has moved on since the latest offer,
         the Studio asks which and changes nothing. */
      if (turns.indexOf(latestVersionTurn!) < turns.length - 1) { setLocalMessage(WHICH_WORDING_NOTICE); return true; }
      const own = stageEdit?.id === latest.id && stageEdit.text.trim() !== latest.wording.trim() ? stageEdit.text : undefined;
      void useVersion(latest, own);
      return true;
    };
    const talkAbout = () => {
      stageComposerRef.current?.focus();
      stageComposerRef.current?.setAttribute('placeholder', 'What do you think of this option?');
    };
    const sendStage = () => {
      const q = startPrompt.trim();
      if (!q || props.busy) return;
      if (useByWordsRef.current?.(q)) { setStartPrompt(''); return; }
      if (postureBlocksEditorial || relationshipBlocks || choiceBlocks) {
        ownWordsRef.current.add(q);
        setHeldAct({ label: q.length > 40 ? q.slice(0, 40) + '…' : q, prompt: q, options: { turnShape: 'conversation' } });
        if (postureBlocksEditorial) setPostureNudge(true); else if (relationshipBlocks) setRelationshipNudge(true);
        setStartPrompt('');
        return;
      }
      clearWhenSent(sendOwnWords(q, withOrigin({ turnShape: 'conversation' as const })), q, setStartPrompt);
    };

    const latestTurn = turns.at(-1);
    const answerChoices = latestTurn?.speaker === 'maia' ? parseAnswerChoices(latestTurn.body).choices : [];
    const renderTurn = (t: (typeof turns)[number], keyPrefix = '') => {
      if (t.speaker === 'author') {
        return (
          <li key={keyPrefix + t.turnIndex} className="ws-stage-turn is-writer" data-turn-speaker="author">
            <p>{t.body.length > TURN_SHOWN_IN_FULL_LIMIT ? t.body.slice(0, 160).trimEnd() + '…' : t.body}</p>
          </li>
        );
      }
      const parsed = parseStudioActions(t.body, 'passage-focus');
      const adj = (t as { adjunct?: { kind: string; id: string } | null }).adjunct;
      const version = adj?.kind === 'version' ? versionById.get(adj.id) ?? null : null;
      const said = editorialSummary(parsed.text);
      // A reply that arrives as an eight-part form is shown as a person speaking:
      // what she noticed and what she'd try. The whole reasoning is one tap away.
      const human = said.preserve || said.friction || said.tryNext
        ? spokenEdit(said.friction, said.tryNext) || firstUsefulSentence(parsed.text)
        : parsed.text;
      const isForm = human !== parsed.text;
      const applied = Boolean(version && appliedWording !== null
        && (appliedWording === version.wording || appliedWording === usedOwn[version.id]));
      const editing = Boolean(version && stageEdit?.id === version.id);
      const ownText = editing ? stageEdit!.text : undefined;
      const edited = Boolean(version && editing && ownText!.trim() !== version.wording.trim());
      return (
        <li key={keyPrefix + t.turnIndex} className="ws-stage-turn is-maia" data-turn-speaker="maia">
          <p>{human}</p>
          {isForm ? (
            <button type="button" className="ws-stage-why" onClick={() => setStageWhyFor(stageWhyFor === t.turnIndex ? null : t.turnIndex)}>
              {stageWhyFor === t.turnIndex ? 'Less' : 'Why?'}
            </button>
          ) : null}
          {isForm && stageWhyFor === t.turnIndex ? <p className="ws-stage-why-full">{parsed.text}</p> : null}
          {version && !keyPrefix ? (
            <div className="ws-stage-option" data-stage-option={version.id}>
              <p className="ws-stage-option-count" data-stage-change-count>
                {changeCount(wordDiff(cardBaseFor(props.thread, version.id, props.sectionBody) ?? props.currentText, version.wording))} to your words
              </p>
              {editing ? (
                <textarea className="ws-stage-option-edit" data-stage-option-edit
                  aria-label="Edit this suggestion in your own words" autoFocus
                  value={ownText} rows={Math.min(14, Math.max(4, Math.ceil((ownText ?? '').length / 70)))}
                  onChange={(e) => setStageEdit({ id: version.id, text: e.target.value })} />
              ) : (
                <p className="ws-stage-option-words" data-stage-option-words
                  {...(!applied ? {
                    role: 'button', tabIndex: 0, title: 'Click to edit',
                    'aria-label': 'Edit this suggestion',
                    onClick: () => setStageEdit({ id: version.id, text: version.wording }),
                    onKeyDown: (e: { key: string; preventDefault: () => void }) => { if (e.key === 'Enter') { e.preventDefault(); setStageEdit({ id: version.id, text: version.wording }); } },
                  } : {})}>
                  {wordDiff(cardBaseFor(props.thread, version.id, props.sectionBody) ?? props.currentText, version.wording).map((part, i) => part.kind === 'remove'
                    ? <del key={i}>{part.text}</del>
                    : part.kind === 'add' ? <ins key={i}>{part.text}</ins> : <span key={i}>{part.text}</span>)}
                </p>
              )}
              {/* Walk 2026-12-03: this was offered on an edit the writer then undid, so what it would change has moved. */}
              {!applied && version.offeredOnUndoneEdit ? (
                <p className="ws-stage-option-moved" data-stage-offered-on-undone role="note">
                  I offered this on an edit you have since undone, so it may change more than I meant. Look at the changes shown above before you use it.
                </p>
              ) : null}
              {/* Walk 2026-12-04: the text AROUND the passage changed, so the place cannot be confirmed and nothing can be
                  applied here. Said by the Studio, with the true reason and the way on; the conversation stays. */}
              {applied && placeUnconfirmedNow ? (
                <p className="ws-stage-option-moved" data-stage-place-unconfirmed role="note">
                  {PLACE_UNCONFIRMED_NOTE}
                </p>
              ) : null}
              {applied ? (
                <div className="ws-stage-option-actions">
                  <span>You used this.</span>
                  {props.onUndo && application?.canUndo ? <button type="button" disabled={props.busy} onClick={props.onUndo}>Undo</button> : null}
                </div>
              ) : (
                <div className="ws-stage-option-actions">
                  <button type="button" className="is-primary" data-stage-use
                    /* ⛔ Place unconfirmed: the server refuses "Use it" here, and the note on the used card says so. A live
                       button beside that note would offer what cannot be done (review 2026-12-04).
                       ⛔ Reopened earlier conversation: its words are not on the page, so there is nowhere for this
                       wording to go. Off, with the reason, like every act that cannot be done here. The two cannot hold
                       at once: a reopened conversation is bound to no passage, so it has no place to be unconfirmed. */
                    disabled={props.busy || Boolean(stageUsing) || !props.onUseVersion || postureBlocksEditorial || placeUnconfirmedNow || props.reopenedEarlier === true}
                    title={placeUnconfirmedNow ? PLACE_UNCONFIRMED_NOTE : props.reopenedEarlier ? EARLIER_CONVERSATION_NOTE : undefined}
                    onClick={() => void useVersion(version, edited ? ownText : undefined)}>{stageUsing === version.id ? 'Using…' : edited ? 'Use my version' : 'Use it'}</button>
                  {edited ? (
                    <button type="button" data-stage-ask-own disabled={props.busy || props.reopenedEarlier === true}
                      onClick={() => askAboutOwn(version, ownText!)}>Ask MAIA about my version</button>
                  ) : null}
                  {editing ? (
                    <button type="button" data-stage-edit-back onClick={() => setStageEdit(null)}>{edited ? 'Back to MAIA’s' : 'Done'}</button>
                  ) : null}
                  {/* ⛔ Place unconfirmed: "Change it" asks MAIA for another version, and none can be offered here; the
                      request ended in "MAIA couldn't answer that just now" (review 2026-12-05). Talking stays open.
                      ⛔ The same holds in a reopened earlier conversation. */}
                  <button type="button" data-stage-change disabled={props.busy || props.revisionsPaused || placeUnconfirmedNow || props.reopenedEarlier === true}
                    title={props.revisionsPaused ? PAUSED_NOTE : placeUnconfirmedNow ? PLACE_UNCONFIRMED_NOTE : props.reopenedEarlier ? EARLIER_CONVERSATION_NOTE : undefined}
                    onClick={() => setStageChangeFor(stageChangeFor === version.id ? null : version.id)}>Change it</button>
                  <button type="button" data-stage-talk disabled={props.busy} onClick={talkAbout}>Talk about it</button>
                  {/* WS-DECISION-CONTINUITY: a way to say no. Records nothing by itself; the controller offers (never assumes) to note it. */}
                  <button type="button" data-stage-keep disabled={props.busy} onClick={props.onKeep}>Keep mine</button>
                </div>
              )}
              {stageChangeFor === version.id ? (
                <div className="ws-stage-change" data-stage-change-choices>
                  <button type="button" onClick={() => changeVersion('option-lighter')}>Lighter</button>
                  <button type="button" onClick={() => changeVersion('option-keep-mine')}>Keep more of mine</button>
                  <button type="button" onClick={() => changeVersion('option-another')}>Another way</button>
                  {props.deeper ? <button type="button" onClick={() => { setStageChangeFor(null); setDeeperOpen(true); }}>Change it myself</button> : null}
                </div>
              ) : null}
            </div>
          ) : null}
          {t.turnIndex === props.lastMaiaTurn?.turnIndex && !keyPrefix ? replyAction : null}
          {/* Answer choices (founder 2026-11-05): one click sends exactly the button's words. */}
          {!keyPrefix && t === turns.at(-1) && !props.busy && !gatesOpen && answerChoices.length > 0 ? (
            <div className="ws-stage-answers" data-stage-answers>
              {answerChoices.map((choice) => (
                <button key={choice} type="button" onClick={() => props.onSend(choice, { turnShape: 'conversation' })}>{choice}</button>
              ))}
            </div>
          ) : null}
        </li>
      );
    };

    return (
      <section className="ws-stage" data-conversation-stage>
        <header className="ws-stage-passage" data-stage-passage>
          <div className="ws-stage-passage-head">
            <span>{props.reopenedEarlier ? EARLIER_CONVERSATION_PASSAGE_LABEL : 'The passage we’re working on'}</span>
            {props.onBackToPage ? <button type="button" onClick={props.onBackToPage}>Back to the page</button> : null}
          </div>
          <p>{props.currentText}</p>
          {props.reopenedEarlier ? <p className="ws-stage-studio-note" role="note" data-stage-earlier-note>{EARLIER_CONVERSATION_NOTE}</p> : null}
        </header>

        <ol className="ws-stage-thread" data-stage-thread aria-label="Your conversation with MAIA about this passage">
          {noticeLine ? <li className="ws-stage-turn is-note">{noticeLine}</li> : null}
          {earlier && earlier.turns.length > 0 ? (
            <li className="ws-stage-earlier" data-stage-earlier>
              <details>
                <summary>Earlier, about the previous wording</summary>
                <ol>{earlier.turns.map((t) => renderTurn(t, 'earlier-'))}</ol>
              </details>
              {earlierUndoable ? (
                <p className="ws-stage-earlier-undo">You used MAIA’s wording here. <button type="button" disabled={props.busy} onClick={props.onUndo}>Undo</button></p>
              ) : null}
            </li>
          ) : null}

          {gatesOpen ? (
            <li className="ws-stage-turn is-maia is-gate" data-turn-speaker="maia" data-stage-gate>
              {postureGate}
              {relationshipGate}
              {conversationGate}
              {heldNotice}
            </li>
          ) : null}

          {turns.length === 0 && !gatesOpen && openingWanted && !openingDeclined && !props.openingFailure && !props.busy ? (
            <li className="ws-stage-turn is-maia is-thinking" aria-live="polite" data-stage-opening-pending>MAIA is reading…</li>
          ) : null}

          {turns.length === 0 && !gatesOpen && !(openingWanted && !openingDeclined && !props.openingFailure) ? (
            <li className="ws-stage-turn is-maia" data-turn-speaker="maia" data-stage-opening>
              {props.openingFailure ? <p data-stage-opening-failure>{props.openingFailure}</p> : null}
              <p>I’m here with this passage. We can talk about what’s happening in it, I can show you an edit, or we can look at the craft already at work. What would you like?</p>
              {props.openingFailure && props.onOpenWithMaia ? (
                <button type="button" data-stage-opening-retry disabled={props.busy}
                  onClick={() => { openAskedRef.current = true; props.onOpenWithMaia?.(); }}>Try again</button>
              ) : null}
            </li>
          ) : null}

          {turns.map((t) => renderTurn(t))}

          {(() => {
            /* Same rule as the Work conversation: under MAIA's LATEST reply to a message that
               plainly disagreed, offer to keep the writer's own words as a correction. Never in
               Sanctuary or an undeclared posture; never without a Work; once per reply. */
            const threadId = props.thread?.threadId;
            if (!threadId || !props.livingWorkId || postureBlocksEditorial) return null;
            const last = turns.at(-1);
            const prev = turns.length > 1 ? turns[turns.length - 2] : null;
            if (!last || last.speaker !== 'maia' || !prev || prev.speaker !== 'author') return null;
            const key = `${threadId}:${last.turnIndex}`;
            if (correctionNote?.key === key) {
              return <li className="ws-stage-turn is-note" data-correction-note role="status"><p>{correctionNote.text}</p></li>;
            }
            if (correctionAnswered.has(key)) return null;
            if (!ownWordsRef.current.has(prev.body.trim())) return null;
            const offer = correctionOfferFor(prev.body);
            if (!offer) return null;
            const workId = props.livingWorkId;
            const draft = correctionDraft?.key === key ? correctionDraft.text : null;
            const keepReviewed = async () => {
              const correction = (draft ?? '').trim();
              if (!correction) return;
              setCorrectionBusy(true);
              const result = await createWriterCorrection({
                workId, threadId, maiaTurnIndex: last.turnIndex, kind: offer.kind, correction,
              });
              setCorrectionBusy(false);
              setCorrectionAnswered((s) => new Set(s).add(key));
              setCorrectionDraft(null);
              setCorrectionNote({ key, text: !result.ok
                ? 'That correction was not kept. Nothing else changed.'
                : result.keptOn && result.keptOn.workId !== workId
                  /* The manuscript belongs to more than one Work; it was kept where this room reads. */
                  ? `Kept with ${result.keptOn.title ? `“${result.keptOn.title}”` : 'the first Work this manuscript belongs to'}. MAIA will read it this way here, and in that Work’s whole-Work conversation.`
                  : 'Kept. MAIA will read your Work this way from now on, here and in the whole-Work conversation.' });
            };
            if (draft !== null) {
              return (
                <li className="ws-stage-turn is-note" data-correction-review={last.turnIndex}>
                  <label htmlFor={`correction-review-${key}`}>Your correction, in your words. Change anything before keeping it.</label>
                  <textarea id={`correction-review-${key}`} data-correction-review-text value={draft} rows={3}
                    onChange={(e) => setCorrectionDraft({ key, text: e.target.value })} />
                  <div className="ws-stage-option-actions">
                    <button type="button" data-correction-review-keep disabled={correctionBusy || !draft.trim()} onClick={() => void keepReviewed()}>
                      Keep correction
                    </button>
                    <button type="button" data-correction-review-cancel disabled={correctionBusy}
                      onClick={() => { setCorrectionDraft(null); setCorrectionAnswered((s) => new Set(s).add(key)); }}>
                      Cancel
                    </button>
                  </div>
                </li>
              );
            }
            return (
              <li className="ws-stage-turn is-note" data-correction-offer={last.turnIndex} role="status">
                <p>{CORRECTION_OFFER_COPY}</p>
                <div className="ws-stage-option-actions">
                  <button type="button" data-correction-offer-accept onClick={() => setCorrectionDraft({ key, text: prev.body.trim() })}>
                    {CORRECTION_OFFER_ACCEPT}
                  </button>
                  <button type="button" data-correction-offer-decline onClick={() => setCorrectionAnswered((s) => new Set(s).add(key))}>
                    {CORRECTION_OFFER_DECLINE}
                  </button>
                </div>
              </li>
            );
          })()}

          {/* Responsive length (founder 2026-11-05: "some want more and some need less").
              The writer steers; the choice is remembered because they made it. The words
              stored are exactly what the button says. */}
          {turns.at(-1)?.speaker === 'maia' && !props.busy && !pending ? (
            <li className="ws-stage-length" data-stage-length>
              <button type="button" onClick={() => { chooseReplyLength('shorter'); props.onSend('Shorter, please', { turnShape: 'conversation' }); }}>
                Shorter, please
              </button>
              <button type="button" onClick={() => { chooseReplyLength('fuller'); props.onSend('Say more', { turnShape: 'conversation' }); }}>
                Say more
              </button>
            </li>
          ) : null}

          {pending ? (
            <li className="ws-stage-turn is-writer is-pending" data-turn-speaker="author" data-pending-turn><p>{pending}</p></li>
          ) : null}
          {props.busy && !choiceBlocks ? <li className="ws-stage-turn is-maia is-thinking" aria-live="polite">MAIA is reading…</li> : null}
          {heldWhileBusy ? <li className="ws-stage-turn is-maia">{heldWhileBusy}</li> : null}
          {appliedUndoUnshown ? (
            // The writer's own applied wording appears on no MAIA option, so no
            // option row can carry its Undo (#1800, production re-walk 2026-12-01).
            <li className="ws-stage-turn is-maia is-status" data-stage-applied-undo>
              <p>Your version is on the page. <button type="button" disabled={props.busy} onClick={props.onUndo}>Undo</button></p>
            </li>
          ) : null}
          {(localMessage || props.message || props.undoMessage) ? (
            <li className="ws-stage-turn is-maia is-status" role="status">
              <p>{localMessage ?? props.message}{props.undoMessage ? ' ' + props.undoMessage : ''}</p>
            </li>
          ) : null}
        </ol>
        {props.onStepBack && props.thread && !props.busy ? (
          <p className="ws-stage-step-back" data-stage-step-back>
            <button type="button" onClick={() => { props.onStepBack?.(); }}>See it in the whole</button>
          </p>
        ) : null}
        <div ref={stageEndRef} />

        {props.deeper && deeperOpen ? (
          <div className="ws-stage-deeper" data-option-deeper aria-label="Change it myself">
            <button type="button" onClick={() => setDeeperOpen(false)}>Done</button>
            {props.deeper}
          </div>
        ) : null}

        <footer className="ws-stage-composer" data-stage-composer>
          {/* No starters while MAIA is asking a question of her own (privacy, relationship,
              which conversation): answer that first. */}
          {!turns.some((t) => t.speaker === 'author') && !props.pendingQuestion && !gatesOpen ? (
            <div className="ws-stage-chips" data-stage-chips>
              <button type="button" disabled={props.busy} onClick={() => startAct({ label: 'Talk about what’s happening', prompt: passageActQuestion('discuss'), options: { proposalPolicy: 'reply_only', passageAct: 'discuss' } })}>Talk about what’s happening</button>
              <button type="button" disabled={props.busy || props.revisionsPaused} onClick={() => startAct({ label: 'Show me an edit', prompt: passageActQuestion('revise'), options: { proposalPolicy: 'allow', proposalRequested: true, passageAct: 'revise' } })}>Show me an edit</button>
              <button type="button" disabled={props.busy} onClick={() => startAct({ label: 'Teach me the craft here', prompt: teachPassagePrompt(), depth: 'learning', options: { proposalPolicy: 'reply_only', teachingAnchor: 'passage' } })}>Teach me the craft here</button>
            </div>
          ) : null}
          <div className="ws-stage-ask">
            <textarea
              ref={stageComposerRef}
              value={startPrompt}
              disabled={props.busy}
              rows={2}
              onChange={(event) => setStartPrompt(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); sendStage(); }
              }}
              placeholder="Ask MAIA about this passage…"
              aria-label="Ask MAIA about this passage"
            />
            <button type="button" className="is-primary" disabled={props.busy || !startPrompt.trim()} onClick={sendStage}>Send</button>
          </div>
        </footer>
      </section>
    );
  }

  if (!recommendation) {
    return (
      <section className="p4r1-dance p4r1-dance-explore" data-editorial-dance>
        {noticeLine}
        <div className="p4r1-dance-response">
          {conversation.length > 0 || props.pendingQuestion ? (
            <>
              {/* Step 2: the whole conversation, oldest first; MAIA's latest turn last. */}
              <span className="p4r1-eyebrow">Your conversation</span>
              <FocusConversation turns={conversation} pending={props.pendingQuestion} latestAction={props.busy || props.message ? null : replyAction} />
              {props.busy ? <p className="p4r1-dance-status" role="status">MAIA is with the passage…</p> : null}
              {heldWhileBusy}
              {props.message ? <p className="p4r1-dance-status" role="status">{props.message}</p> : null}
            </>
          ) : (
            <>
              <span className="p4r1-eyebrow">MAIA</span>
              <h3>{props.busy
                ? 'MAIA is with the passage…'
                : props.message
                  ? 'That turn could not be completed.'
                  : 'Here’s what I’m seeing.'}</h3>
              {heldWhileBusy}
              {props.message ? (
                <p className="p4r1-dance-status" role="status">{props.message}</p>
              ) : reply ? (
                <>
                  <p>{reply.text}</p>
                  {replyAction}
                </>
              ) : (
                <p>I’m staying with the passage and your question. Nothing has been revised or applied.</p>
              )}
            </>
          )}
        </div>

        <div className="p4r1-dance-continue">
          <span className="p4r1-eyebrow">Continue from here</span>
          {props.revisionsPaused ? <p className="p4r1-dance-status" data-revisions-paused>{PAUSED_NOTE}</p> : null}
          <div className="p4r1-dance-followup-actions">
            <button type="button" disabled={props.busy || props.revisionsPaused} title={props.revisionsPaused ? PAUSED_NOTE : undefined} onClick={() => begin(passageActQuestion('revise-after-talk'), undefined, { proposalPolicy: 'allow', proposalRequested: true, passageAct: 'revise-after-talk' })}>
              Show revision options
            </button>
            <button type="button" disabled={props.busy} onClick={() => begin(teachingQuestion('continue'), 'learning', { proposalPolicy: 'reply_only', teachingAnchor: 'continue' })}>
              Teach me more
            </button>
          </div>
          {openPrompt}
        </div>
      </section>
    );
  }

  return (
    <section className="p4r1-dance" data-editorial-dance>
      {noticeLine}
      {heldWhileBusy}
      {props.showOriginal !== false ? (
        <div className="p4r1-dance-original">
          <div>
            <span className="p4r1-eyebrow">Your passage</span>
            <strong>{props.manuscriptTitle}</strong>
          </div>
          <button type="button" disabled={props.busy} onClick={props.onKeep}>Keep mine</button>
          <p>{props.currentText}</p>
        </div>
      ) : null}

      {conversationBeforeOption.length > 0 || props.pendingQuestion ? (
        /* Step 3: the conversation stays on screen; MAIA's option is its latest turn. */
        <div className="p4r1-dance-response" data-option-conversation>
          <span className="p4r1-eyebrow">Your conversation</span>
          <FocusConversation turns={conversationBeforeOption} pending={props.pendingQuestion} />
        </div>
      ) : null}

      <section className="p4r1-option-card" data-option-card aria-label="MAIA’s option">
        <span className="p4r1-eyebrow">{lastTurnIsReplyOnly ? 'MAIA’s earlier option' : 'MAIA’s option'}</span>
        <h4>{purposeOf(recommendation, versions.findIndex((v) => v.id === recommendation.id))}</h4>
        <p className="p4r1-option-in-context" data-option-in-context>
          {context?.before ? <span className="p4r1-option-around">{aroundBefore(context.before)}</span> : null}
          {changedWords.map((part, index) => part.kind === 'remove'
            ? <del key={index}>{part.text}</del>
            : part.kind === 'add'
              ? <ins key={index}>{part.text}</ins>
              : <span key={index}>{part.text}</span>)}
          {context?.after ? <span className="p4r1-option-around">{aroundAfter(context.after)}</span> : null}
        </p>
        <div className="p4r1-option-actions">
          {optionApplied ? (
            <>
              <span>Applied to the manuscript.</span>
              {optionUndoable
                ? <button type="button" disabled={props.busy} onClick={props.onUndo}>Undo this change</button>
                : null}
            </>
          ) : (
            <>
              <button
                type="button"
                className="p4r1-dance-primary"
                data-option-use
                disabled={props.busy || using || !props.onUseVersion || postureBlocksEditorial}
                onClick={() => void useThis()}
              >
                {using ? 'Applying…' : 'Use this'}
              </button>
              <button type="button" data-option-adjust disabled={props.busy} aria-expanded={props.deeper ? deeperOpen : undefined} onClick={adjustOwn}>Adjust</button>
              <button
                type="button"
                data-option-another
                disabled={props.busy || postureBlocksEditorial || props.revisionsPaused}
                title={props.revisionsPaused ? PAUSED_NOTE : undefined}
                onClick={() => adjustProposal('Show me one genuinely different option for this same passage. Do not rank it against the current one.')}
              >
                Another
              </button>
            </>
          )}
        </div>
        {(localMessage || props.message || props.undoMessage) ? (
          <p className="p4r1-dance-status" role="status">
            {localMessage ?? props.message}{props.undoMessage ? ' ' + props.undoMessage : ''}
          </p>
        ) : null}
        {replyAction}
        {props.deeper && deeperOpen ? (
          <div className="p4r1-option-deeper" data-option-deeper aria-label="Work it change by change">
            {props.deeper}
          </div>
        ) : null}
      </section>

      {/* The writer can always answer MAIA here; without it, an option left no
          place to ask for anything else (production walk, 2026-11-05). */}
      <div className="p4r1-option-reply" data-option-reply>{openPrompt}</div>

      <details
        className="p4r1-option-more"
        data-option-more
        open={moreOpen}
        onToggle={(event) => setMoreOpen((event.currentTarget as HTMLDetailsElement).open)}
      >
        <summary>More: why, other options, shape it yourself</summary>

      <div className="p4r1-dance-maia">
        <span className="p4r1-eyebrow">MAIA</span>
        {hasStructuredSummary ? (
          <div className="p4r1-dance-summary">
            {summary.preserve ? <div><b>{EDITORIAL_PACKET_LABELS.preserve}</b><p>{summary.preserve}</p></div> : null}
            {summary.friction ? <div><b>{EDITORIAL_PACKET_LABELS.friction}</b><p>{summary.friction}</p></div> : null}
            {summary.tryNext ? <div><b>{EDITORIAL_PACKET_LABELS.possibility}</b><p>{summary.tryNext}</p></div> : null}
          </div>
        ) : reply ? (
          <div className="p4r1-dance-latest-response" data-editorial-latest-response>
            <b>MAIA’s latest response</b>
            <p>{reply.text}</p>
          </div>
        ) : (
          <h3>{firstUsefulSentence(summarySource || 'Here is one direction I would try.')}</h3>
        )}
        {recommendation.rationale ? <p className="p4r1-dance-rationale">{recommendation.rationale}</p> : null}
      </div>

      {postureGate}

      <div className="p4r1-dance-options" aria-label="Revision directions">
        <button
          type="button"
          className={props.version?.id === recommendation.id ? 'is-selected' : ''}
          onClick={() => chooseVersion(recommendation)}
        >
          <span>MAIA’s recommendation</span>
          <b>{purposeOf(recommendation, versions.findIndex((v) => v.id === recommendation.id))}</b>
          <p>{recommendation.wording}</p>
        </button>

        {maiaVersions
          .filter((candidate) => candidate.id !== recommendation.id)
          .slice(-3)
          .reverse()
          .map((candidate) => (
            <button
              type="button"
              key={candidate.id}
              className={props.version?.id === candidate.id ? 'is-selected' : ''}
              onClick={() => chooseVersion(candidate)}
            >
              <span>{purposeOf(candidate, versions.findIndex((v) => v.id === candidate.id))}</span>
              <p>{candidate.wording}</p>
            </button>
          ))}
      </div>

      <section className="p4r1-dance-change-card" aria-label="What changed in this edit">
        <div className="p4r1-dance-change-compare">
          <div>
            <span className="p4r1-eyebrow">Original</span>
            <p>{props.currentText}</p>
          </div>
          <div>
            <span className="p4r1-eyebrow">Edited</span>
            <p>{props.version?.wording ?? recommendation.wording}</p>
          </div>
        </div>
        <div className="p4r1-dance-changed-words" aria-label="Changed words">
          <span className="p4r1-eyebrow">Changed words</span>
          <p>
            {changedWords.map((part, index) => part.kind === 'remove'
              ? <del key={index}>{part.text}</del>
              : part.kind === 'add'
                ? <ins key={index}>{part.text}</ins>
                : <span key={index}>{part.text}</span>)}
          </p>
        </div>
        <div className="p4r1-dance-change-reasoning">
          <div><b>What changed</b><p>{changeSummary.changed ?? 'MAIA can explain the exact editorial move behind this version.'}</p></div>
          <div><b>Why</b><p>{changeSummary.why ?? props.version?.rationale ?? recommendation.rationale ?? 'Open the explanation to see the reasoning behind this change.'}</p></div>
          <div><b>Reader effect</b><p>{changeSummary.readerEffect ?? 'Ask MAIA what this change may make easier, clearer, faster, or more vivid for a reader.'}</p></div>
          <div><b>What I protected</b><p>{changeSummary.protected ?? summary.preserve ?? 'Your meaning, voice, and intentional ambiguity remain the reference.'}</p></div>
        </div>
        {!hasChangeSummary ? (
          <button
            type="button"
            disabled={props.busy || postureBlocksEditorial}
            onClick={() => props.onSend([
              'Explain the currently selected revision without proposing new wording.',
              'Use exactly four short lines: "What changed: …", "Why: …", "Reader effect: …", and "What I protected: …".',
              'Tie every statement to the original and proposed wording. Treat reader effect as a hypothesis.',
            ].join('\n\n'))}
          >
            Explain this change
          </button>
        ) : null}
      </section>

      <div className="p4r1-dance-adjust" aria-label="Adjust this edit">
        <span>Adjust this edit</span>
        <button type="button" disabled={props.busy || postureBlocksEditorial} onClick={() => adjustProposal('Make this revision lighter. Restore more of my original wording and change only what is necessary.')}>Make it lighter</button>
        <button type="button" disabled={props.busy || postureBlocksEditorial} onClick={() => adjustProposal('Keep more of my original wording and cadence while preserving the useful editorial gain.')}>Keep more of mine</button>
        <button type="button" disabled={props.busy || postureBlocksEditorial} onClick={() => adjustProposal('Go a little further with the same editorial intention, but do not jump to a major rewrite.')}>Go a little further</button>
        <button type="button" disabled={props.busy || postureBlocksEditorial} onClick={() => adjustProposal('Show me one genuinely different option for this same passage. Do not rank it against the current one.')}>Another option</button>
        <button type="button" disabled={props.busy || postureBlocksEditorial} onClick={() => setTalk('Restore this part of my original: ')}>Restore a part</button>
      </div>

      <div className="p4r1-dance-directions">
        <span>Want another direction?</span>
        {EDITORIAL_APPROACHES.map((approach) => (
          <button
            key={approach.id}
            type="button"
            disabled={props.busy}
            onClick={() => requestDirection(approach.id)}
            title={approach.tradeoff}
          >
            {approach.label}
          </button>
        ))}
      </div>

      <div className="p4r1-dance-working">
        <div>
          <span className="p4r1-eyebrow">Your working version</span>
          <h4>{selectedLabel}</h4>
        </div>
        <textarea
          ref={workingRef}
          value={workingText}
          disabled={props.busy || saving}
          onChange={(event) => {
            setWorkingText(event.target.value);
            setReviewedText(null);
            setShowContext(false);
            setLocalMessage(null);
          }}
          aria-label="Edit your working version"
        />
        <p className="p4r1-dance-ownership">
          MAIA offered a direction. You shape the language. The version you apply is yours.
        </p>

        <div className="p4r1-dance-talk">
          <input
            value={talk}
            disabled={props.busy}
            onChange={(event) => setTalk(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                sendTalk();
              }
            }}
            placeholder="Keep the cadence… combine these… make the ending quieter…"
            aria-label="Tell MAIA how you want to shape this version"
          />
          <button type="button" disabled={props.busy || !talk.trim()} onClick={sendTalk}>Talk it through</button>
        </div>

        <label className="p4r1-dance-name">
          <span>Name this version</span>
          <input
            value={purpose}
            maxLength={80}
            disabled={props.busy || saving}
            onChange={(event) => setPurpose(event.target.value)}
            placeholder="More embodied · Quieter ending · Clearer turn"
          />
        </label>

        <div className="p4r1-dance-actions">
          <button
            type="button"
            disabled={!context || props.busy}
            onClick={() => {
              setReviewedText(workingText);
              setShowContext(true);
            }}
          >
            Read my version in context
          </button>
          <button
            type="button"
            disabled={props.busy || saving || !workingText.trim() || workingText === props.currentText}
            onClick={() => void saveMemberVersion()}
          >
            {saving ? 'Saving…' : memberVersionMatchingDraft ? 'Saved as my version' : 'Save my version'}
          </button>
          <button
            type="button"
            className="p4r1-dance-primary"
            disabled={props.busy || !applyReady}
            onClick={props.onApply}
          >
            Apply my version
          </button>
        </div>

        {showContext && context ? (
          <div className="p4r1-dance-context">
            <span className="p4r1-eyebrow">In context · not applied</span>
            <p>{context.before}<mark>{workingText}</mark>{context.after}</p>
          </div>
        ) : null}

      </div>

      <div className="p4r1-dance-depth">
        <span>Want more?</span>
        <button type="button" aria-pressed={showDepth === 'why'} onClick={() => setShowDepth(showDepth === 'why' ? 'none' : 'why')}>Why this works</button>
        <button type="button" aria-pressed={showDepth === 'teach'} onClick={() => {
          const opening = showDepth !== 'teach';
          setShowDepth(opening ? 'teach' : 'none');
          if (opening) {
            props.onDepth('learning');
            props.onSend(teachingQuestion('direction'), { teachingAnchor: 'direction' });
          }
        }}>Teach me why</button>
        <button type="button" aria-pressed={showDepth === 'advanced'} onClick={() => {
          const opening = showDepth !== 'advanced';
          setShowDepth(opening ? 'advanced' : 'none');
          if (opening) {
            props.onDepth('direct');
            props.onSend([
              'Go deeper on this editorial direction.',
              'Use full craft and editorial vocabulary. Separate meaning changes from style changes.',
              'Show the evidence in the supplied wording, the tradeoffs, uncertainty, and any reader-effect hypothesis.',
              'Do not propose replacement wording unless I ask.',
            ].join('\n\n'));
          }
        }}>Advanced view</button>
      </div>

      {showDepth === 'why' ? (
        <div className="p4r1-dance-depth-card">
          <b>Why this direction?</b>
          <p>{props.version?.rationale ?? recommendation.rationale ?? 'Ask MAIA to explain the craft move behind this direction.'}</p>
        </div>
      ) : null}
      {showDepth === 'teach' ? (
        <div className="p4r1-dance-depth-card">
          <b>Teach me why</b>
          <p>{props.busy
            ? 'MAIA is working from this passage and your current direction…'
            : reply?.text ?? 'MAIA will explain the craft principle in plain language using your own words as the example.'}</p>
        </div>
      ) : null}
      {showDepth === 'advanced' ? (
        <div className="p4r1-dance-depth-card">
          <b>Advanced craft view</b>
          <p>{props.busy
            ? 'MAIA is going deeper into the editorial reasoning…'
            : reply?.text ?? 'Full craft vocabulary, meaning/style distinctions, evidence, tradeoffs, uncertainty, and provenance stay available here without changing authority.'}</p>
        </div>
      ) : null}
      </details>
    </section>
  );
}
