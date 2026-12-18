'use client';

/** A note carried back from Develop (stepBackDraft) holds MAIA's words, so it is never placed on the page as the writer's own. */
const isCarriedNote = (body: string): boolean => /^\s*Coming back from the whole Work, with this:/.test(body);

import { isRequestToMaia, refineForTurn } from '@/lib/writersStudio/refineWithMaia';
import { plainRequest } from '@/app/dev/writers-studio-pc3-live/notebookSelection';
import { leadingAct, type EditorialAct } from '@/lib/writersStudio/editorialActs';
import { deleteOpeningConversation } from '@/lib/writersStudio/openingConversation';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import ReadScopeControl from './ReadScopeControl';
import SettledDecisions from './SettledDecisions';
import { declaredSanctuaryPosture, readCurrentSanctuaryPosture } from '@/lib/sanctuary/currentClientPosture';
import { parseStudioActions, showLabel, SHOW_PLACES, type ShowPlace } from '@/lib/writersStudio/studioActions';
import { readingProgressText } from '@/lib/writersStudio/readingProgress';
import type { DevelopmentalLens } from '@/lib/manuscript/developmentalReader/contract';
import Link from 'next/link';
import { GROUND, INK, MAIA_ACCENT, RADIUS, RULE, SPACE } from '../studioTheme';
import { StudioText, typeStyle } from '../studio/StudioType';
import { useMemberIdentity } from '../useMemberIdentity';
import { useManuscriptKeeps } from '../useManuscriptKeeps';
import { getReadScope, setReadScope } from '@/lib/writersStudio/readScopeClient';
import { handoffToMaia } from '../workContext';
import {
  ask,
  askLivingWork,
  loadThread,
  loadLivingWorkAskThread,
  threadsOn,
  threadsOnLivingWorkAsk,
  type AskThreadView,
} from '@/lib/writersStudio/askClient';
import { deliveryAfterDrop } from '@/lib/writersStudio/deliveryAfterDrop';
import { receiptSentence } from '@/lib/manuscript/ask/readingReceipt';
import {
  companionDecision, resumeDecision, type ThreadSummary, sendMode, threadChoiceTitle, threadChoiceContext,
  type ResumeDecision, type ThreadDiscovery,
} from '@/lib/writersStudio/observationDialogueResume';
import type { LivingWork } from '../useLivingWorks';
import type { KeepWordsResult } from '@/lib/writersStudio/keepWords';
import { createWriterCorrection } from '@/lib/writersStudio/writerCorrectionsClient';
import { readWorkingStyle, writeWorkingStyle } from '@/lib/writersStudio/workingStyle';
import { TEACHING_ANCHORS, teachingQuestion, type TeachingAnchor } from '@/lib/writersStudio/teachingTurn';
import { BEGINNING_WORDS, type StudioIntent } from '@/lib/writersStudio/beginningTurn';
import { DEEPER_EXAMPLE_WORDS, LIGHTER_EXAMPLE_WORDS, containsExample, stepLatitude } from '@/lib/writersStudio/exampleLevel';
import { EXAMPLE_REPLY_MAX, asksToUseExample, type ExampleOriginRef } from '@/lib/writersStudio/exampleOrigin';
import { splitUseThenMoveOn } from '@/lib/writersStudio/stepBack';
import { DEFAULT_EDITORIAL_LATITUDE, LATITUDE_BANDS, type EditorialLatitude } from '@/lib/manuscript/editorialScope/contract';
import { readStoredLatitude, writeStoredLatitude } from '@/lib/writersStudio/editingLatitude';
import {
  proposePresentationRequest, writeStudioPresentation,
  type SafePresentationProposal,
} from '@/lib/writersStudio/presentationRequests';
import { setStudioReadingSize } from '@/lib/writersStudio/readingSizePreference';
import { CONVERSATION_DEPARTURE_EVENT, requestConversationDeparture } from '@/lib/writersStudio/conversationDeparture';
import { type WriterCorrectionKind } from '@/lib/writersStudio/writerCorrections';
import { CORRECTION_OFFER_ACCEPT, CORRECTION_OFFER_COPY, CORRECTION_OFFER_DECLINE, correctionOfferFor } from '@/lib/writersStudio/correctionOffer';
import { studioPathById } from '@/lib/writersStudio/studioPaths';

/**
 * MAIA-CONVERGENCE-01 · CANVAS — MAIA's ordinary conversation about the Work,
 * held by the server.
 *
 * ⭐⭐ WHAT REPLACED WHAT, STATED PLAINLY. This is `StudioConversation`'s
 * presentation on `ASK-WORK-ANCHOR-01`'s spine. ⛔ It is not a new conversation
 * model and it introduces no architecture: every mechanism below was built,
 * witnessed and merged before this component existed.
 *
 * ── ⛔ THE FOUR THINGS THAT ARE GONE, AND WHY EACH ONE HAD TO GO ───────────
 *
 * The predecessor was not lying and was not broken. Its own suite recorded the
 * design honestly — *"conversation identity is minted, never discovered"* — and
 * that was correct for a room with no durable spine. It has one now.
 *
 *   ⛔ `mintStudioConversationId()`   a conversation whose identity is minted in
 *                                    a tab is a conversation that ends with the
 *                                    tab
 *   ⛔ `conversationHistory: [...]`   ⭐⭐ THIS WAS THE CONTINUITY MECHANISM, and
 *                                    there was no other: reload emptied the
 *                                    array, so the next question arrived with
 *                                    MAIA having been told nothing happened
 *   ⛔ `userId: identity.memberId`    the member is established from the request,
 *                                    never from the body that the request carries
 *   ⛔ `sessionId: conversationId`    a browser-minted value in the identity seat
 *
 * ⭐⭐ THE PERMANENT LAW, AND THE ONE THIS FILE EXISTS TO HOLD:
 *
 *     No ordinary Canvas conversation may be durable solely because the browser
 *     replayed it.
 *
 * So the transcript below is `thread.turns` — the server's record — and there is
 * no local array it could be assembled from. The in-flight question is rendered
 * as a PENDING question and marked as one; it is not a turn, it never becomes a
 * turn client-side, and it disappears when the server's record returns with it
 * already in place.
 *
 * ── ⭐ IDENTITY AND LOCUS ARE TWO DIFFERENT THINGS ────────────────────────
 *
 *     the Work anchor `{ on: 'work' }`  = WHO this conversation belongs to
 *     `sectionId`                        = WHERE she presently is
 *
 * Discovery runs on the Work and on nothing else, so moving between passages
 * changes what MAIA has in view and changes neither the thread nor the decision
 * that found it. ⛔ `sectionId` is deliberately absent from the discovery
 * effect's dependencies: re-discovering on scroll would make the locus an input
 * to identity by the back door.
 *
 * ── ⛔ THE ROOM DOES NOT CHOOSE, AND ARRAY POSITION IS NOT A RANKING ──────
 *
 * `resumeDecision` holds the four-state law — `fresh · resume · choose ·
 * unavailable` — including the state that refuses to round *could not find out*
 * to *there are none*, because that rounding WRITES: the next question would
 * post an anchor and open a second thread beside the one it was about to resume.
 *
 * With several threads the writer picks. ⛔ NO THREAD IS PRIVILEGED BY POSITION.
 * `threadsOnAnchor` returns `opened_at DESC`, and that ordering may be used as
 * presentation order and for nothing else — no `threads[0]`, no "current", no
 * pre-selection, no expanded-by-default. It is the tempting shortcut and it is
 * the one that would quietly make one conversation canonical while stranding the
 * rest, so the room would LOOK like it remembered, having picked.
 *
 * ⭐ Exactly one is adopted on arrival, and that is not the room choosing: with
 * one relationship there is nothing to choose between, and `loadThread` is a
 * GET. Nothing is written by arriving.
 *
 * ── PRESERVED FROM THE PREDECESSOR, DELIBERATELY ─────────────────────────
 *
 * The rank — the manuscript is the primary surface and MAIA sits beside it. The
 * situated header. The empty state that says she has the Work in view and has
 * not been given its text. Text only: there is no capture API in this file and
 * no voice component beneath it — not "voice disabled", voice ABSENT, because
 * opening a conversation is an invitation to converse and never permission to
 * listen. The three identity phases, failing closed.
 *
 * ⭐ AND KEEPS, WITH ITS RULE INTACT. A chosen Keep lands in the COMPOSER, never
 * in the exchange. Sending it automatically would make the button a disclosure;
 * putting it in the composer makes it a quotation the writer is choosing to read
 * aloud.
 *
 * ⚠️ ONE THING DID NOT SURVIVE INTACT, AND IT IS NAMED RATHER THAN QUIETLY
 * DROPPED: `Open in MAIA` no longer carries a conversation id. It used to carry
 * the browser-minted one, which full MAIA consumed as a `sessionId`. This
 * room's thread is an `ask_threads` row, and handing that id to a surface that
 * would read it as a session identity would conflate two identity spaces to
 * preserve an appearance of continuity that does not exist across them.
 * `handoffToMaia` already omits the parameter when there is nothing to continue.
 */

export const WORK_CONVERSATION_PLACEHOLDER = 'Ask MAIA about this work…';
/** MAIA's column at rest (founder 2026-12-14): her name, this line, and one box. Everything else waits until it is wanted. */
export const COMPANION_GREETING = 'I’m here when you need me.';
export const COMPANION_PLACEHOLDER = 'Talk with MAIA…';

/** Offer-only: phrasings that suggest the writer may mean the whole book. It NEVER sets the scope (D1); it only shows the offer. */
export const WHOLE_BOOK_OFFER = /\b(whole|entire|this)\s+(book|manuscript)\b|\bthroughout\b|\boverall\b|\bfundamentally\b|\bfrom (the )?(start|beginning) to (the )?end\b/i;

const WORK_ANCHOR = { on: 'work' } as const;

const REORIENTATION_PROMPT = [
  'Help me reorient before we do anything else.',
  'From only this conversation and the Work context you actually have, tell me briefly:',
  'where we are, what question or concern brought us here if that is established, what has changed, what remains untouched, and how I can return to the larger Work.',
  'If any of that is unknown, say so. Do not introduce a new interpretation yet.',
].join('\n');

/**
 * D3 (R3.4.4 founder ruling A, 2026-11-19): the per-answer disclosure. `read` is exactly what the server says it handed MAIA
 * (WS-WORK-CONTINUITY Part B receipts); nothing here infers or widens it. "None of your saved work" is said plainly, because
 * without a permission (or in Sanctuary) that is the truth, and it is the writer's assurance.
 */
export function answerReadSentence(read: readonly { sectionId: string; label: string | null }[]): string {
  if (read.length === 0) return 'For this answer MAIA read none of your saved work.';
  const names = read.map((s) => s.label?.trim() || 'an untitled section');
  return `For this answer MAIA read your saved ${names.length === 1 ? 'section' : 'sections'}: ${names.join(', ')}.`;
}

/* WS-F1: the connection dropped, the server was asked, and the question HAD arrived. Said once, quietly, above her answer. */
const DELIVERED_AFTER_DROP = 'The connection dropped, but your question did reach her. Her answer is above.';
/* Review (2026-11-09): a failed Teach me never touched the box, so it must not say the question is still there. */
const TEACH_NOT_ANSWERED = 'MAIA couldn’t answer the Teach me this time. Nothing you wrote was changed; press it again when you’re ready.';
/* Beginning walk 2026-11-23: a pressed button's words (Teach me, Help me find a beginning) are stored as the writer's turn, but
   they are not writing. Keep my words is offered only under what the writer said themselves. */
const PRESSED_BUTTON_WORDS: ReadonlySet<string> = new Set([
  BEGINNING_WORDS, LIGHTER_EXAMPLE_WORDS, DEEPER_EXAMPLE_WORDS,
  ...TEACHING_ANCHORS.filter((a) => a !== 'change').map((a) => teachingQuestion(a)),
]);
const isPressedButtonWords = (body: string) => PRESSED_BUTTON_WORDS.has(body.trim());
const EXAMPLE_NOT_ANSWERED = 'MAIA couldn’t answer this time. Nothing you wrote was changed; press it again when you’re ready.';
const BEGINNING_NOT_ANSWERED = 'MAIA couldn’t answer this time. Nothing you wrote was changed; press “Help me find a beginning” again when you’re ready.';
const REFUSAL_SAYS: Record<string, string> = {
  /* WS-F1: "That didn't reach her" was removed. Every 'unreachable' now goes through afterDrop, and neither a transport error nor
     one re-read showing nothing new proves the question never arrived (it may still be on its way).
     WS-F1: the connection dropped and it is not established whether the question arrived (no re-read, or nothing visible yet). */
  unconfirmed: 'The connection dropped before her reply came back, so it isn’t known whether that reached her. Your question is still in the box. Reopen this conversation to see whether she answered before you send it again.',
  /* WS-F1 (review 2026-11-21): the question is saved (kept before the model runs) and no answer is visible YET. It may still be
     processing, so the writer is NOT told to resend: a second press could start a second model call while the first runs. */
  held: 'Your question is saved, but MAIA’s answer isn’t available yet. Check the conversation again before sending another request.',
  empty_answer: 'MAIA returned nothing. Try asking again.',
  /* WS-ASK-ANSWER-TRUNCATION: she ran out of room before finishing, so the cut answer was not kept or shown. */
  answer_incomplete: 'MAIA ran out of room before she finished, so that answer wasn’t kept. Nothing you wrote was lost — ask again, or ask about a narrower part of the book.',
  question_too_long: 'That is longer than a question this room can carry.',
  unauthenticated: 'You are signed out. Sign in and your question will go through.',
  not_found: 'This Work could not be opened for conversation.',
  /* Any other failure after the question arrived (e.g. the AI service refused or failed). Said plainly; never shown as one of her answers. */
  not_answered: 'MAIA couldn’t answer this time. Nothing you wrote was lost — your question is still in the box; send it again when you’re ready.',
};

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'earlier' : d.toLocaleDateString();
};


export interface WorkConversationProps {
  work: LivingWork;
  /** Null before a manuscript exists; the conversation then belongs directly to the Living Work. */
  manuscriptId: string | null;
  /**
   * ⭐ The passage the writer is presently in, or null. CONTEXT, NOT IDENTITY —
   * it is handed to the server on each turn and it is not part of the anchor.
   */
  sectionId: string | null;
  /** Optional member-facing starter, offered OUTSIDE the composer as a suggestion ("Use this"). Never auto-sent. Never placed in the box by itself. */
  initialDraft?: string;
  /**
   * A Studio button the writer pressed that opened this conversation (today: "Help me find a beginning"). Offered as one press
   * that sends the button's own words with a closed intent; the server owns how MAIA answers. Never placed in the box.
   */
  startIntent?: StudioIntent;
  /**
   * Words the writer has already sent from the page's own "Talk with MAIA" line (founder 2026-12-14). Asking is the consent: they
   * are sent as soon as the conversation is found. With more than one earlier conversation, the most recent one continues.
   * A new `n` is a new question. Words that could not be answered are handed back, never lost.
   */
  asked?: { n: number; words: string; intent?: StudioIntent } | null;
  onAskedReturned?: (words: string) => void;
  /** Refine with MAIA (founder 2026-12-15): MAIA deliberately moved to a passage in a reply that arrived here. Absent ⇒ no walk. */
  /** Refine with MAIA: the page follows her declared act (focus, or offered wording) on a reply that arrives while open. */
  onEditorialAct?: (act: EditorialAct) => void;
  /** A reply arrived here without an act: an offer standing from an earlier reply is no longer the latest. */
  onReplyWithoutOffer?: () => void;
  /** "Use that": place her offered wording on the held passage. False when there is no offer to use. */
  onUseAgreed?: () => boolean;
  onBusy?: (busy: boolean) => void;
  /**
   * The draft opens a NEW topic the writer brought from elsewhere (e.g. "Show MAIA this note" from a College Essay stage). When the
   * Work has several conversations, begin a new one instead of asking which to continue, so Send never silently waits (live walk
   * 2026-11-16). One existing conversation is still continued, exactly as before. Never sends anything by itself.
   */
  startFresh?: boolean;
  /** Offer words (a starter, or the writer's selected words) to the EXISTING conversation without re-creating it. A new `n` shows
   *  `text` once as the suggestion outside the composer; the composer itself is never touched (WS-STEP4 B). Never sent. (Founder P0
   *  direction 2026-11-11: a late or placed text must not reset the conversation or clear the writer's unsent prompt.) */
  placeDraft?: { text: string; n: number };
  /** Design 1B: open a Develop place MAIA offered (navigation only). Absent → no such button. */
  onStudioPlace?: (place: 'develop-overview' | 'editorial-pass') => void;
  /** The Develop stage keeps MAIA's holdings (reading permission, what you have settled) in its own column, so the conversation stays a conversation. */
  hideHoldings?: boolean;
  /** Develop stage: the secondary controls (Where are we?, new conversation, Focus, close, Keeps, Open in MAIA) sit behind one quiet “More”. */
  quiet?: boolean;
  /** Write: this conversation IS MAIA's column. At rest it is one line and one box; the host's ••• (`more`) shows everything else. */
  companion?: boolean;
  more?: boolean;
  /** Which saved sections MAIA was handed for the answer just received (ids + headings only). */
  onRead?: (read: readonly { sectionId: string; label: string | null }[]) => void;
  /** Whether this conversation has any turn on screen (a count's truth only, never content). The Develop stage uses it to give the
   *  conversation room: its notices go to one line each once there is something to read (founder go-ahead 2026-12-03). */
  onHasTurns?: (has: boolean) => void;
  /** Founder 2026-12-15 (step back): MAIA's latest KEPT reply, so the writer can carry it back to the passage. Never a Sanctuary exchange. */
  onLatestReply?: (text: string | null) => void;
  /** Founder 2026-12-15: the Studio room this conversation is in, so MAIA knows her role there. Absent ⇒ Write (no room line). */
  room?: 'develop';
  /** G4: MAIA offered "Read this chapter" and the writer clicked it. Absent → no such button. Only the click starts a reading. */
  onReadChapter?: (lens: DevelopmentalLens) => Promise<{ ok: true; label: string } | { ok: false; message: string }>;
  /** Design 1B amendment 2: the acting controls MAIA may offer (grant reading, make a plan, note a decision, open the desk). Absent →
   *  no such buttons. ONLY the writer's click performs one; the host refuses in Sanctuary and says so. */
  onStudioAct?: (act: StudioAct) => Promise<{ ok: true; text: string } | { ok: false; message: string }>;
  /** The heading of a chapter id MAIA named, if it is in this Work; null → no "go to chapter" button. */
  chapterLabel?: (sectionId: string) => string | null;
  onClose: () => void;
  /**
   * KEEP MY WORDS (founder standard 2026-11-23: "the writer's first act is authorship").
   * Puts the writer's OWN message, exactly as sent, onto their page through the host's
   * writing queue — the same path as typing. Never offered on MAIA's words. Resolves
   * whether the words are now on the page. Absent → no button.
   */
  /** true = the words are on the page; 'saving' = refused while the page saves; false = they could not be placed here. */
  /** "Try this on my page" (founder 2026-11-24): take MAIA's example to the passage, where she proposes a real edit that is
   *  checked against the writer's level and applied only by their own "Use this". Identities only; the server loads the example. */
  onTryExampleOnPage?: (ref: ExampleOriginRef) => void;
  /** Founder 2026-12-15: the writer's typed "go back" runs the page's own Undo. Returns true when it took the words. */
  onGoBackWords?: (typed: string) => boolean;
  onKeepWords?: (text: string) => Promise<KeepWordsResult> | KeepWordsResult;
}

/** Founder walk 2026-12-15: MAIA's *emphasis* showed as raw asterisks. Single-asterisk spans become italics; nothing else changes. */
function withEmphasis(text: string): React.ReactNode {
  const parts = text.split(/(\*[^*\n]{1,200}\*)/g);
  return parts.map((p, i) => (/^\*[^*\n]+\*$/.test(p) ? <em key={i}>{p.slice(1, -1)}</em> : p));
}

export type StudioAct =
  | { id: 'grant-reading'; level: 'chapter' | 'work' }
  | { id: 'make-plan'; ask: string }
  | { id: 'note-settled'; words: string }
  | { id: 'open-desk'; words: string | null }
  | { id: 'show'; place: ShowPlace }
  | { id: 'go-chapter'; sectionId: string }
  /* Founder walk 2026-12-15: MAIA takes the writer to a passage she found; `carry` is her reply, carried to the passage as a draft. */
  | { id: 'go-passage'; sectionId: string; words: string; carry: string };

/* Offers the host performs (absent host → no button). The conversation's own controls (keeps, focus, close, open in MAIA) it does itself. */
const ACTING = new Set(['grant-reading', 'make-plan', 'note-settled', 'open-desk', 'show', 'go-chapter', 'go-passage']);
const NAVIGATES = new Set(['show', 'go-chapter']);   // navigation within Develop: nothing is written, so no posture gate
/** The writer's own words in their latest question, minus the "About “…”:" frame the stage places for a selection. */
export function latestAuthorWords(turns: readonly { speaker: string; body: string }[]): { question: string; passage: string | null } {
  const last = [...turns].reverse().find((t) => t.speaker === 'author')?.body ?? '';
  const m = /^About “([\s\S]+?)”:\s*/.exec(last);
  return { question: last.trim(), passage: m ? m[1] : null };
}

export default function WorkConversation(props: WorkConversationProps) {
  const identity = useMemberIdentity();
  // A retained room must not carry one member's or Work's unsent text and
  // loaded conversation into another. Section changes keep this same scope.
  return <ScopedWorkConversation
    key={JSON.stringify([identity.memberId ?? identity.phase, props.work.id, props.manuscriptId])}
    {...props}
    identity={identity}
  />;
}

function ScopedWorkConversation({
  work, manuscriptId, sectionId, initialDraft = '', startIntent, placeDraft, onClose, onStudioPlace, hideHoldings = false, quiet: quietProp = false, companion = false, more = false, onRead, onHasTurns, onLatestReply, room, onReadChapter, onStudioAct, chapterLabel, identity, startFresh: freshForNewTopic = false, onKeepWords, onTryExampleOnPage, onGoBackWords, asked, onAskedReturned, onBusy, onEditorialAct, onReplyWithoutOffer, onUseAgreed,
}: WorkConversationProps & { identity: ReturnType<typeof useMemberIdentity> }) {
  /* A program Work (e.g. a college essay) names its whole-Work scope in its own words; an ordinary Work keeps "the whole book". */
  const wholeScope = studioPathById(work.studioPath ?? null)?.studioCopy.wholeScope ?? 'the whole book';
  const { keeps } = useManuscriptKeeps(manuscriptId);
  const [showKeeps, setShowKeeps] = useState(false);
  const [moreOpenHere, setMoreOpen] = useState(false);
  const quiet = quietProp || companion;
  const moreOpen = companion ? more : moreOpenHere;
  const showSecondary = !quiet || moreOpen;
  const [focusMode, setFocusMode] = useState(false);

  const [decision, setDecision] = useState<ResumeDecision | null>(null);
  /** Companion only: every conversation about this Work, when there is more than one. Listed behind •••, never a question. */
  const [otherThreads, setOtherThreads] = useState<readonly ThreadSummary[]>([]);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [thread, setThread] = useState<AskThreadView | null>(null);
  /* Sanctuary exchanges: shown for this moment only, held in this component's memory, never stored anywhere. */
  /* `after` = how many kept turns the conversation had when this exchange happened, so it is shown in its place in time. */
  const [sanctuaryTurns, setSanctuaryTurns] = useState<{ question: string; answer: string; after: number }[]>([]);
  /* Is there anything on screen to read? Kept turns or this moment's Sanctuary exchanges. Only the yes/no leaves this component. */
  const hasTurns = (thread?.turns.length ?? 0) > 0 || sanctuaryTurns.length > 0;
  useEffect(() => { onHasTurns?.(hasTurns); }, [hasTurns, onHasTurns]);
  const latestKeptReply = (() => { const t = thread?.turns ?? []; const last = t[t.length - 1]; return last && last.speaker === 'maia' ? last.body : null; })();
  useEffect(() => { onLatestReply?.(latestKeptReply); }, [latestKeptReply, onLatestReply]);
  /* Refine with MAIA: a move is taken only from a reply that arrives while this conversation is open, never from an older one. */
  const refineFrom = useRef<{ id: string; count: number } | null>(null);
  useEffect(() => {
    if (!onEditorialAct || !thread) return;
    const turns = thread.turns;
    if (!refineFrom.current || refineFrom.current.id !== thread.id) { refineFrom.current = { id: thread.id, count: turns.length }; return; }
    const fresh = turns.slice(refineFrom.current.count);
    refineFrom.current = { id: thread.id, count: turns.length };
    for (const t of fresh) {
      if (t.speaker !== 'maia') continue;
      const act = leadingAct(t.acts ?? []);
      if (act) onEditorialAct(act);
      else onReplyWithoutOffer?.();
    }
  }, [thread, onEditorialAct, onReplyWithoutOffer]);
  /* D3: which saved sections the server handed MAIA for her latest answer (ids + headings, never text), tied to the conversation
     generation and the turn count it arrived with, so it is never shown under a different answer or conversation. */
  const [answerRead, setAnswerRead] = useState<{ gen: number; turns: number; read: readonly { sectionId: string; label: string | null }[] } | null>(null);
  /* ⭐ G4 isolation: every switch of conversation (adopt, start fresh) starts a new generation. An async result from an earlier
     generation — a late thread load, a late reading — is dropped, never applied to the conversation now on screen. */
  const conversationGenRef = useRef(0);
  const nextConversation = () => { conversationGenRef.current += 1; return conversationGenRef.current; };
  /* G4: a chapter reading the writer started from MAIA's offer. Shown here; MAIA is not asked anything until the writer asks. */
  const [chapterReading, setChapterReading] = useState<{ phase: 'running'; startedAt: number; now: number } | { phase: 'done' | 'refused'; text: string } | null>(null);
  useEffect(() => {
    if (chapterReading?.phase !== 'running') return;
    const t = window.setInterval(() => setChapterReading((r) => r?.phase === 'running' ? { ...r, now: Date.now() } : r), 1000);
    return () => window.clearInterval(t);
  }, [chapterReading?.phase]);
  const startChapterReading = useCallback(async (lens: DevelopmentalLens) => {
    if (!onReadChapter) return;
    // Readings are kept (they are how MAIA remembers having read), so Sanctuary — which keeps nothing — never starts one.
    const posture = readCurrentSanctuaryPosture();
    if (posture.resolved && posture.sanctuary) {
      setChapterReading({ phase: 'refused', text: 'Sanctuary is on, and a reading is kept, so MAIA will not read the chapter now. Turn Sanctuary off if you want her to. Nothing was read.' });
      return;
    }
    const startedAt = Date.now();
    const gen = conversationGenRef.current;
    setChapterReading({ phase: 'running', startedAt, now: startedAt });
    const result = await onReadChapter(lens);
    if (gen !== conversationGenRef.current) return;   // the writer moved to another conversation; the reading is kept regardless
    setChapterReading(result.ok
      ? { phase: 'done', text: `MAIA has read ${result.label}. Ask her what she noticed. Nothing in your writing changed.` }
      : { phase: 'refused', text: result.message });
  }, [onReadChapter]);

  /* Amendment 2 · what happened when the writer clicked one of MAIA's acting offers. */
  const [actStatus, setActStatus] = useState<{ busy: boolean; text: string } | null>(null);
  const [noteDraft, setNoteDraft] = useState<string | null>(null);
  const performAct = useCallback(async (act: StudioAct) => {
    if (!onStudioAct) return;
    // Sanctuary keeps nothing and suspends permissions: none of these is performed there (the host refuses too). Navigation writes nothing.
    const posture = readCurrentSanctuaryPosture();
    if (!NAVIGATES.has(act.id) && (!posture.resolved || posture.sanctuary)) {
      setActStatus({ busy: false, text: posture.resolved ? 'Sanctuary is on, so that is not done here. Nothing was changed.' : 'Your Sanctuary setting could not be read on this device, so nothing was done.' });
      return;
    }
    setActStatus({ busy: true, text: act.id === 'make-plan' ? 'MAIA is making a plan…' : 'One moment…' });
    const r = await onStudioAct(act);
    setActStatus({ busy: false, text: r.ok ? r.text : r.message });
  }, [onStudioAct]);

  /* WS-STEP4 B (founder decision B, 2026-11-20): the composer holds ONLY the writer's own words. It always opens empty. A starter
     the Studio offers (the starter prop, or a placed text) is shown OUTSIDE the box as a suggestion and enters it only by the writer's
     explicit "Use this", never merged into text she has typed (Benchmark 01: a pre-filled starter merged with S4/S6). */
  const [draft, setDraft] = useState('');
  const [suggestion, setSuggestion] = useState<string | null>(initialDraft.trim() ? initialDraft : null);
  /* Newcomer walk 2026-11-23: the beginning button is offered as one press, never as words placed in the writer's box. */
  const [intentOffered, setIntentOffered] = useState(Boolean(startIntent && manuscriptId));
  /* Founder 2026-11-24: how much an example may change the writer's words. It IS their Revision latitude (one setting for passage
     edits and examples), read after mount so the server render and the first client render agree; unreadable ⇒ the smallest. */
  const [exampleLatitude, setExampleLatitude] = useState<EditorialLatitude>(DEFAULT_EDITORIAL_LATITUDE);
  useEffect(() => { setExampleLatitude(readStoredLatitude().latitude); }, []);
  /* "Not this one": the writer set an example aside. Sends nothing, keeps nothing: held only while this conversation is on
     screen, and the writer can bring it back. It is reset whenever the conversation changes, because it is keyed by reply number
     and reply N of one conversation is not reply N of another (second independent review, finding 7).
     ⛔ Not remembered across a reload. This surface reads and writes no browser storage (the law stated just below), so making a
     decline last needs either a ruling on that law or a server record; neither is decided here. */
  const [setAsideExamples, setSetAsideExamples] = useState<ReadonlySet<number>>(new Set());
  useEffect(() => { setSetAsideExamples(new Set()); }, [threadId]);
  const setExampleAside = (turnIndex: number) => setSetAsideExamples((s) => new Set(s).add(turnIndex));
  const bringExampleBack = (turnIndex: number) => setSetAsideExamples((s) => { const next = new Set(s); next.delete(turnIndex); return next; });
  /* WS-WHOLE-BOOK-CONVERSATION (founder approval 2026-11-10, D1): the writer DECLARES what a question is about. "where I am" is the
     default; "the whole book" carries her complete account. ⛔ A phrase in the draft may only OFFER the whole book, never switch to it. */
  /* Held in component state only: this surface reads and writes no browser storage (identity-is-server-truth law). It lasts while the
     conversation is open and resets to "where I am" when it is reopened. */
  const [carryScope, setCarryScope] = useState<'here' | 'whole_book'>('here');
  /* Complete Develop Experience (founder "Build it", 2026-12-15, superseding the per-question choice): once the writer has let
     MAIA read the saved work, every question reads the whole book, held in the provider cache between turns. Read from the
     server's own grant, never stored here. */
  const [bookAllowed, setBookAllowed] = useState(false);
  /* Founder 2026-12-15: "If I ask MAIA to explore a connection across my book, she should understand the intention." */
  const acrossTitle = (work.title ?? '').trim();
  const offerWholeBook = carryScope === 'here' && (WHOLE_BOOK_OFFER.test(draft)
    || /\bacross\s+(my|the|this)\s+(book|manuscript|work|chapters)\b/i.test(draft)
    || (acrossTitle.length > 2 && draft.toLowerCase().includes(`across ${acrossTitle.toLowerCase()}`))
    );
  const [wholeBookNote, setWholeBookNote] = useState<string | null>(null);
  /* Founder walk 2026-12-15: a question across the book was sent while the offer stood unpressed, so she read only the passage.
     Sending such a question now asks once, plainly; "Just here" sends it as it is. */
  const [scopeAsk, setScopeAsk] = useState(false);
  const [hereChosenFor, setHereChosenFor] = useState<string | null>(null);
  const [sendWhenWhole, setSendWhenWhole] = useState(false);
  const [sendHere, setSendHere] = useState(false);
  const [readScopeTick, setReadScopeTick] = useState(0);
  /* One plain question instead of settings: the writer's press is the permission, as the full control's own button is. */
  const readWholeBook = async () => {
    if (!manuscriptId) return;
    setWholeBookNote(null);
    const now = await getReadScope(manuscriptId);
    if (!(now && typeof now === 'object' && 'level' in now && now.level === 'work')) {
      const next = await setReadScope(manuscriptId, { action: 'grant', level: 'work' });
      if (next && typeof next === 'object' && 'refused' in next) {
        setWholeBookNote(next.refused === 'sanctuary_not_kept'
          ? 'Sanctuary is on, so MAIA stays with this passage. Turn Sanctuary off to let her read the whole book.'
          : 'Choose how MAIA holds this session first (below), then ask again.');
        return;
      }
      if (next === undefined) { setWholeBookNote('That didn’t go through just now. Your setting is as it was.'); return; }
    }
    setReadScopeTick((t) => t + 1);
    setCarryScope('whole_book');
  };
  /* "Just here" is an answer and a send in one press (founder walk 2026-12-15: "it isn't sending"). */
  useEffect(() => {
    if (sendHere && hereChosenFor !== null) { setSendHere(false); void send(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sendHere, hereChosenFor]);
  useEffect(() => {
    if (sendWhenWhole && carryScope === 'whole_book') { setSendWhenWhole(false); void send(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sendWhenWhole, carryScope]);
  useEffect(() => {
    if (!manuscriptId || !companion) return;
    let live = true;
    void getReadScope(manuscriptId).then((now) => {
      if (!live) return;
      const allowed = Boolean(now && typeof now === 'object' && 'level' in now && now.level === 'work');
      setBookAllowed(allowed);
      setCarryScope(allowed ? 'whole_book' : 'here');
    }).catch(() => {});
    return () => { live = false; };
  }, [manuscriptId, companion, readScopeTick]);
  /* A new `placeDraft.n` offers its text as the suggestion; it never touches the composer, so a late or placed text can neither
     reset the conversation nor alter the writer's unsent words (founder P0 direction 2026-11-11 still holds). */
  const placedRef = useRef(placeDraft?.n ?? 0);
  useEffect(() => {
    if (!placeDraft || placeDraft.n === placedRef.current) return;
    placedRef.current = placeDraft.n;
    if (placeDraft.text.trim()) setSuggestion(placeDraft.text);
  }, [placeDraft]);
  /* "Use this": into an empty composer it is placed; over the writer's own words it replaces them only if she confirms. Never appended. */
  const useSuggestion = useCallback(() => {
    if (suggestion === null) return;
    if (draft.length > 0 && !window.confirm('Replace what you have written with this suggestion?')) return;
    draftRevisionRef.current += 1;
    setDraft(suggestion);
    setSuggestion(null);
  }, [suggestion, draft]);
  const [reorientationOffered, setReorientationOffered] = useState(false);
  const [presentationConfirmation, setPresentationConfirmation] = useState<SafePresentationProposal | null>(null);
  const [presentationNotice, setPresentationNotice] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  /* WS-F1: set when a dropped connection is checked and the question HAD reached her. */
  const [deliveryNote, setDeliveryNote] = useState<string | null>(null);
  const [correctingTurn, setCorrectingTurn] = useState<number | null>(null);
  const [correctionKind, setCorrectionKind] = useState<WriterCorrectionKind>('interpretation_rejection');
  const [correctionDraft, setCorrectionDraft] = useState('');
  const [correctionBusy, setCorrectionBusy] = useState(false);
  const [correctionStatus, setCorrectionStatus] = useState<string | null>(null);
  /* Correction offer (2026-11-19): MAIA turns whose offer the writer has answered (accepted or "Not now"), so it never nags. */
  const [offerAnswered, setOfferAnswered] = useState<ReadonlySet<number>>(() => new Set());
  /* Keep my words: which of the writer's turns were placed on the page, and a plain note when one could not be.
     Keyed by CONVERSATION and turn ("thread:index"): turn numbers restart in every conversation, so an index alone
     would mark a message in a newly opened conversation as already placed (review of #2383). */
  const [keptToPage, setKeptToPage] = useState<ReadonlySet<string>>(() => new Set());
  const [keepWordsNote, setKeepWordsNote] = useState<{ key: string; text: string } | null>(null);
  const keepKey = (index: number) => `${threadId ?? 'unsaved'}:${index}`;
  const endRef = useRef<HTMLDivElement | null>(null);
  // A draft belongs to its edit generation, not to text equality.
  const draftRevisionRef = useRef(0);
  // Synchronous fence for two sends before React rerenders.
  const inFlightRef = useRef(false);

  useEffect(() => {
    // Unsent text stays in the mounted conversation. Leaving is an explicit
    // discard; neither browser storage nor a server turn is created for it.
    // The box holds only the writer's words (a suggestion lives outside it), so any text in it is hers.
    const writerDraft = draft.length > 0;
    const hasUnsentText = writerDraft || correctionDraft.length > 0 || pending !== null;
    if (!hasUnsentText) return;
    const warnBeforeLeaving = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    const confirmDeparture = (event: Event) => {
      if (event.defaultPrevented) return;
      if (!window.confirm('You have unsent text in this MAIA conversation. Leave and discard that text?')) {
        event.preventDefault();
      }
    };
    window.addEventListener('beforeunload', warnBeforeLeaving);
    window.addEventListener(CONVERSATION_DEPARTURE_EVENT, confirmDeparture);
    return () => {
      window.removeEventListener('beforeunload', warnBeforeLeaving);
      window.removeEventListener(CONVERSATION_DEPARTURE_EVENT, confirmDeparture);
    };
  }, [draft, correctionDraft, pending]);

  useEffect(() => {
    /* The column is always on screen beside the page, so following the conversation must never scroll the page itself. */
    /* Founder walk 2026-12-15: the newest answer was left below the fold; the end marker's parent is not the scrolling box. */
    const scroller = companion ? ((endRef.current?.closest('.nb-companion-body') as HTMLElement | null) ?? endRef.current?.parentElement) : null;
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
    else endRef.current?.scrollIntoView({ block: 'end' });
  }, [thread, pending, companion]);

  const adopt = useCallback(async (id: string) => {
    // A not-kept Sanctuary exchange belongs to the moment it happened in, never to another conversation — cleared BEFORE loading.
    const gen = nextConversation();
    setSanctuaryTurns([]);
    setChapterReading(null);
    const t = manuscriptId
      ? await loadThread(manuscriptId, id)
      : await loadLivingWorkAskThread(work.id, id);
    if (gen !== conversationGenRef.current) return;   // a later choice superseded this one
    setThreadId(id);
    if (t) setThread(t);
  }, [manuscriptId, work.id]);

  /* ⭐ Design 2A (founder ruling 2026-11-02): the writer may set this
     conversation aside and begin again, as in Passage Focus. Nothing is deleted:
     the earlier thread stays on the server and is offered with the others next
     time. `fresh` here is the writer's explicit act after a SUCCESSFUL lookup,
     never a rounded failure, so the next question may lawfully open a thread.
     The composer draft is the writer's and stays; an unsent correction belongs
     to a turn of the old thread, so the control waits until it is sent or cleared.
     It is not shown while a thread is still being adopted (threadId null). */
  const canStartFresh = pending === null && !correctionBusy && correctionDraft.length === 0
    && (threadId !== null || decision?.kind === 'choose');
  const startFresh = () => {
    if (!canStartFresh || inFlightRef.current) return;
    nextConversation();
    setThreadId(null);
    setThread(null);
    setDecision({ kind: 'fresh' });
    setSanctuaryTurns([]);
    setChapterReading(null);
    setRefusal(null);
    setCorrectingTurn(null);
    setCorrectionStatus(null);
  };

  /* The conversation this Work began from (founder 2026-12-14): kept, said so in one line, and the writer's to delete. */
  const [deletingOpening, setDeletingOpening] = useState<'ask' | 'busy' | 'failed' | null>(null);
  const deleteOpening = async () => {
    if (!manuscriptId || !threadId || pending !== null || inFlightRef.current) return;
    setDeletingOpening('busy');
    const gen = conversationGenRef.current;
    const gone = await deleteOpeningConversation(manuscriptId, threadId);
    if (gen !== conversationGenRef.current) return;
    setDeletingOpening(gone ? null : 'failed');
    if (!gone) return;
    nextConversation();
    setThreadId(null);
    setThread(null);
    setDecision({ kind: 'fresh' });
    setSanctuaryTurns([]);
    setChapterReading(null);
    setRefusal(null);
    setCorrectingTurn(null);
    setCorrectionStatus(null);
  };

  /* ⛔ `sectionId` IS NOT A DEPENDENCY. Discovery is about the Work. */
  useEffect(() => {
    let cancelled = false;
    setDecision(null);
    void (async () => {
      const discovery: ThreadDiscovery = manuscriptId
        ? await threadsOn(manuscriptId, WORK_ANCHOR)
        : await threadsOnLivingWorkAsk(work.id);
      if (cancelled) return;
      const d = companion && !freshForNewTopic ? companionDecision(discovery) : resumeDecision(discovery);
      setOtherThreads(companion && discovery.kind === 'threads' && discovery.threads.length > 1 ? discovery.threads : []);
      // A new topic brought by the writer (startFresh) begins its own conversation rather than waiting on a choice.
      setDecision(freshForNewTopic && d.kind === 'choose' ? { kind: 'fresh' } : d);
      /* ⭐ One relationship is not a choice. Adopting it writes nothing. */
      if (d.kind === 'resume') await adopt(d.threadId);
    })();
    return () => { cancelled = true; };
  }, [manuscriptId, work.id, adopt, freshForNewTopic, companion]);

  const mode = sendMode(decision, threadId);
  // Only a deliberately phrased request is recognized. There is NO model
  // profiling, no MAIA server turn, and no inferred author preference.
  const localPresentationRequest = proposePresentationRequest(draft);
  const displayRequestMaySubmit = Boolean(draft.trim() && (mode.kind !== 'blocked' || localPresentationRequest));
  const approvePresentation = () => {
    if (!presentationConfirmation) return;
    const fresh = proposePresentationRequest(draft, readWorkingStyle());
    if (!fresh || fresh.label !== presentationConfirmation.label) {
      setPresentationConfirmation(null);
      setPresentationNotice('The request changed. Please review it again.');
      return;
    }
    /* Only what was asked for is saved: how MAIA explains and what is on the screen are separate choices. */
    const styleBefore = readWorkingStyle();
    if (fresh.style.pace !== styleBefore.pace || fresh.style.explanation !== styleBefore.explanation) writeWorkingStyle(fresh.style);
    if (fresh.depth) writeStudioPresentation({depth:fresh.depth});
    if (fresh.readingSize) setStudioReadingSize(fresh.readingSize);
    draftRevisionRef.current += 1;
    setDraft('');
    setPresentationConfirmation(null);
    setPresentationNotice('The Studio presentation changed on this device. No manuscript was read or changed, and nothing was sent to MAIA.');
  };

  const addReorientation = () => {
    draftRevisionRef.current += 1;
    setDraft((current) => current.includes(REORIENTATION_PROMPT)
      ? current
      : current ? current + '\n\n' + REORIENTATION_PROMPT : REORIENTATION_PROMPT);
    setReorientationOffered(false);
    setPresentationConfirmation(null);
    setPresentationNotice(null);
  };
  const reorient = () => {
    if (draft.includes(REORIENTATION_PROMPT)) return;
    if (draft.length > 0) {
      setReorientationOffered(true);
      return;
    }
    addReorientation();
  };

  const keepCorrection = async (maiaTurnIndex: number) => {
    if (!threadId || correctionBusy || !correctionDraft.trim()) return;
    setCorrectionBusy(true);
    setCorrectionStatus(null);
    const result = await createWriterCorrection({
      workId: work.id,
      threadId,
      maiaTurnIndex,
      kind: correctionKind,
      correction: correctionDraft.trim(),
    });
    setCorrectionBusy(false);
    if (!result.ok) {
      setCorrectionStatus('That correction was not kept. Nothing else changed.');
      return;
    }
    setCorrectionDraft('');
    setCorrectingTurn(null);
    setCorrectionStatus('Correction kept. MAIA will receive this as the current working understanding for this Work.');
  };

  /* G-3: `teach` is a pressed Teach me (the writer's click on MAIA's offer). Its words are the button's own; the writer's draft is
     neither sent nor cleared. */
  const send = async (teach?: TeachingAnchor, intent?: StudioIntent, example?: { words: string; latitude: EditorialLatitude }, spoken?: string) => {
    /* A pressed button (Teach me, Help me find a beginning, Lighter / Deeper) sends only its own words; the draft is neither sent nor cleared. */
    const pressed = Boolean(teach || intent || example || spoken);
    const question = teach ? teachingQuestion(teach) : intent ? BEGINNING_WORDS : example ? example.words : spoken ? spoken : draft.trim();
    const pressedNotAnswered = spoken ? REFUSAL_SAYS.not_answered : teach ? TEACH_NOT_ANSWERED : example ? EXAMPLE_NOT_ANSWERED : BEGINNING_NOT_ANSWERED;
    /* Founder 2026-11-24: every turn says how much an example may change the writer's words, as they selected it. */
    const latitudeForTurn: EditorialLatitude = example ? example.latitude : exampleLatitude;
    // Synchronous guard: two send events can fire before pending state renders.
    if (!question || pending !== null || inFlightRef.current) return;
    /* (In Sanctuary the walk itself declines to move: goToStop waits, and the words go to MAIA as usual.) */
    if (companion && !pressed && offerWholeBook && hereChosenFor !== question) { setScopeAsk(true); return; }
    setScopeAsk(false);
    /* Co-writing (founder ruling 2026-12-14): the writer's own "use that", right after MAIA's example, takes it to the page as
       "Try this on my page" does. The page shows the change; the writer still accepts it there. */
    /* Security review 2026-12-15: never in Sanctuary (the same reading as this conversation's own sends: a writer who never set
       the toggle has no stored posture and is not in Sanctuary; the page path's own gates refuse Sanctuary again), and only for an example in the last four turns (widened from "the latest turn" on the
       founder walk 2026-12-15; the page still shows the change for the writer to accept). Otherwise the words go to MAIA as an ordinary message, never silently swallowed. */
    const useThatPosture = readCurrentSanctuaryPosture();
    /* Founder walk 2026-12-15: the agreed wording is often MAIA's example from a turn or two back (the writer tried it in the
       conversation and she affirmed it), and "Use that. Let's move on." is one breath. So "use that" takes the latest
       example within the last four turns, still never set aside, and "Let's move on" waits in the box for the writer. */
    const useSplit = !pressed ? splitUseThenMoveOn(question) : null;
    const useAsk = useSplit ? useSplit.use : question;
    /* EDITORIAL INSTRUMENT: when MAIA has offered wording on the page, "Use that" places exactly that wording (no second call). */
    if (!pressed && asksToUseExample(useAsk) && onUseAgreed && !(useThatPosture.resolved && useThatPosture.sanctuary)
      && sanctuaryTurns.length === 0 && onUseAgreed()) {
      setDraft(useSplit ? 'Let’s move on' : '');
      return;
    }
    if (!pressed && asksToUseExample(useAsk) && onTryExampleOnPage && manuscriptId && thread?.id && mode.kind !== 'blocked'
      && !(useThatPosture.resolved && useThatPosture.sanctuary) && sanctuaryTurns.length === 0) {
      const lastFourTurns = thread.turns.slice(-4);
      const exampleTurn = [...lastFourTurns].reverse().find((t) => t.speaker === 'maia' && containsExample(t.body));
      if (exampleTurn && !setAsideExamples.has(exampleTurn.index) && exampleTurn.body.length <= EXAMPLE_REPLY_MAX) {
        setDraft(useSplit ? 'Let’s move on' : '');
        onTryExampleOnPage({ askThreadId: thread.id, turnIndex: exampleTurn.index });
        return;
      }
    }
    /* "Actually, go back." The page's own Undo, exactly as its button (founder 2026-12-15); never in Sanctuary. */
    if (!pressed && onGoBackWords && !(useThatPosture.resolved && useThatPosture.sanctuary) && onGoBackWords(question)) {
      setDraft('');
      return;
    }
    const requestedPresentation = pressed ? null : proposePresentationRequest(question, readWorkingStyle());
    if (requestedPresentation) {
      setPresentationConfirmation(requestedPresentation);
      setPresentationNotice(null);
      return;
    }
    if (mode.kind === 'blocked') return;

    const submittedRevision = draftRevisionRef.current;
    const gen = conversationGenRef.current;
    const turnsBefore = thread?.turns.length ?? 0;
    const knownThreadId = mode.kind === 'resume' ? mode.threadId : null;
    /* WS-F1: a dropped connection is ambiguous. Ask the server before saying anything; never claim it did not arrive unless it did not. */
    const afterDrop = async (serverThreadId?: string) => {
      if (gen !== conversationGenRef.current) return;   // the conversation on screen is no longer the one this send belonged to
      // G4 isolation: a refusal that names a conversation adopts it AT ONCE (a not-kept exchange is cleared now, not after a load).
      if (serverThreadId) void adopt(serverThreadId);
      const checkGen = conversationGenRef.current;
      const id = serverThreadId ?? knownThreadId;
      const t = id ? await (manuscriptId ? loadThread(manuscriptId, id) : loadLivingWorkAskThread(work.id, id)).catch(() => null) : null;
      if (checkGen !== conversationGenRef.current) return;
      const delivery = id ? deliveryAfterDrop(id === knownThreadId ? turnsBefore : 0, t, question) : 'unknown';
      if ((delivery === 'answered' || delivery === 'held') && id && t) {
        setThreadId(id);
        setThread(t);   // her question (and, if it exists, her answer) is shown as the server holds it
      }
      if (delivery === 'answered') {
        answered = true;
        if (!pressed) setDraft((current) => draftRevisionRef.current === submittedRevision ? '' : current);
        setDeliveryNote(DELIVERED_AFTER_DROP);
        return;
      }
      // 'held' keeps the words in the box (an unchanged resend would reuse the held turn), but does not invite a resend: the first
      // request may still be running. 'not_arrived' after a transport error is only "nothing visible yet", never proof, so it is
      // said as unconfirmed (review 2026-11-21).
      setRefusal(pressed ? pressedNotAnswered
        : delivery === 'held' ? REFUSAL_SAYS.held
        : REFUSAL_SAYS.unconfirmed);
    };
    inFlightRef.current = true;
    setReorientationOffered(false);
    setRefusal(null);
    setDeliveryNote(null);
    setPending(question);
    /* Founder walk 2026-12-15: "It should clear the question or comment out of the text field once it is received and registered."
       The words leave the box as they are shown as sent; if they are not answered, and the writer has typed nothing since, they
       come back to the box exactly as before, so nothing is ever lost. */
    let answered = false;
    const sentDraft = draft;
    if (!pressed) setDraft('');
    try {
      const r = manuscriptId
        ? await ask({
            manuscriptId,
            question,
            ...(mode.kind === 'resume' ? { threadId: mode.threadId } : { anchor: WORK_ANCHOR }),
            ...(sectionId ? { sectionId } : {}),
            /* G-3: the writer's own working-style preference, as the observation dialogue sends it; and a pressed Teach me. */
            responseStyle: readWorkingStyle().explanation,
            ...(teach ? { teachingAnchor: teach } : {}),
            ...(intent ? { studioIntent: intent } : {}),
            /* WS-WHOLE-BOOK-CONVERSATION: the writer's declared scope, exactly as the "About" control shows it. */
            ...(carryScope === 'whole_book' ? { carryScope } : {}),
            /* Only a room that can carry out her acting offers (onStudioAct) says so; elsewhere she is told only about buttons shown here. */
            ...(onStudioAct ? { roomActs: true } : {}),
            /* Refine with MAIA: only the room that walks the writer through passages says so. */
            /* Founder 2026-12-18: ordinary talk is discussion only. Refine (Passage Light, offered wording) only on a turn that asks. */
            ...(onEditorialAct && refineForTurn({
              question,
              explicitControl: Boolean(teach || intent || example),
              wordingAsked: plainRequest(question) === 'wording',
              lastMaiaReply: [...(thread?.turns ?? [])].reverse().find((t) => t.speaker === 'maia')?.body ?? null,
            }) ? { refine: true } : {}),
            ...(room ? { room } : {}),
            exampleLatitude: latitudeForTurn,
            /* The member's CURRENT posture, read at this gesture. Unresolved ⇒ omitted, and the server then withholds the standing read. */
            ...declaredSanctuaryPosture(),
          })
        : await askLivingWork({
            workId: work.id,
            question,
            ...(mode.kind === 'resume' ? { threadId: mode.threadId } : {}),
            exampleLatitude: latitudeForTurn,
          });
      if (gen !== conversationGenRef.current) {
        // The conversation on screen is no longer the one this answer belongs to; its text stays where it was.
        return;
      }
      if (r.ok) {
        answered = true;
        if (intent) setIntentOffered(false);
        /* Founder 2026-12-15: "one intentional whole-book inquiry first, then continue the conversation around whatever emerges.
           There is no need to resend the entire manuscript with every follow-up." The whole book is chosen per question. */
        if (carryScope === 'whole_book' && !bookAllowed) setCarryScope('here');
        // Text can be edited away and retyped identically. Compare edit
        // ownership, not string equality; read the live ref in the updater.
        if (!pressed) setDraft((current) => draftRevisionRef.current === submittedRevision ? '' : current);
        if (r.sanctuary) {
          // Not kept: nothing was stored, so there is no thread to reload. Show the exchange here only.
          setSanctuaryTurns((list) => [...list, { question: r.sanctuary!.question, answer: r.sanctuary!.answer, after: thread?.turns.length ?? 0 }]);
          if (r.threadId) { setThreadId(r.threadId); }
          if (r.thread) setThread(r.thread);
          if (onRead && manuscriptId) onRead([]);
          return;
        }
        setThreadId(r.threadId);
        setThread(r.thread);
        setAnswerRead({ gen, turns: r.thread.turns.length, read: r.read ?? [] });
        if (onRead && manuscriptId) onRead(r.read ?? []);
        return;
      }
      // A transport failure (the client's 'unreachable') is ambiguous: checked against the server, never assumed (WS-F1).
      if (r.refusal === 'unreachable') { await afterDrop(r.threadId); return; }
      // Refusals must retain literal text and any server-returned thread id.
      if (r.threadId) { setThreadId(r.threadId); void adopt(r.threadId); }
      setRefusal(pressed ? pressedNotAnswered : REFUSAL_SAYS[r.refusal] ?? REFUSAL_SAYS.not_answered);
    } catch {
      // A transport error is an ambiguous delivery, never an automatic retry: checked against the server, never assumed (WS-F1).
      await afterDrop();
    } finally {
      inFlightRef.current = false;
      setPending(null);
      if (!pressed && !answered) setDraft((current) => (draftRevisionRef.current === submittedRevision && current === '' ? sentDraft : current));
    }
  };

  /* The page's own line has spoken. Each question is sent once, when the conversation can lawfully receive it. */
  const askedTaken = useRef(0);
  const askedWaiting = useRef<string | null>(null);
  useEffect(() => {
    if (!asked || asked.n === askedTaken.current || pending !== null || inFlightRef.current) return;
    if (!identity.memberId) return;
    if (decision?.kind === 'choose') {
      const latest = [...decision.threads].sort((a, b) => Date.parse(b.lastAt ?? b.openedAt) - Date.parse(a.lastAt ?? a.openedAt))[0];
      if (latest) { setDecision({ kind: 'resume', threadId: latest.id }); void adopt(latest.id); }
      return;
    }
    if (mode.kind === 'blocked') {
      if (mode.why !== 'unavailable') return;
      askedTaken.current = asked.n;
      onAskedReturned?.(asked.words);
      return;
    }
    askedTaken.current = asked.n;
    askedWaiting.current = asked.words;
    if (asked.intent) void send(undefined, asked.intent);
    else void send(undefined, undefined, undefined, asked.words);
    // `send` reads current state; a question is identified by its number and goes once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, decision, mode.kind, pending, identity.memberId]);
  useEffect(() => {
    if (pending !== null || askedWaiting.current === null) return;
    if (refusal) onAskedReturned?.(askedWaiting.current);
    if (refusal || thread || sanctuaryTurns.length > 0) askedWaiting.current = null;
  }, [pending, refusal, thread, sanctuaryTurns.length, onAskedReturned]);
  useEffect(() => { onBusy?.(pending !== null); }, [pending, onBusy]);

  if (identity.phase === 'loading') {
    return companion ? null : <StudioText role="metadata">opening…</StudioText>;
  }
  if (identity.phase === 'unauthorized') {
    return (
      <StudioText role="metadata">
        This conversation is yours, so it opens only to you.{' '}
        <a href="/signin" style={{ textDecoration: 'underline' }}>Sign in</a>.
      </StudioText>
    );
  }
  if (identity.phase === 'error' || !identity.memberId) {
    return (
      <StudioText role="metadata">
        MAIA could not confirm who you are just now, so this conversation has not
        opened. Your work is not affected.
      </StudioText>
    );
  }

  const turns = thread?.turns ?? [];
  /* Not-kept Sanctuary exchanges, each shown in its place in time among the kept turns (G4 isolation). */
  const sanctuaryAt = (pick: (after: number) => boolean) => {
    const items = sanctuaryTurns.filter((entry) => pick(entry.after));
    if (items.length === 0) return null;
    return (
      <div data-sanctuary-turns="true" style={{ borderTop: '1px solid color-mix(in srgb, currentColor 16%, transparent)', paddingTop: SPACE.base, marginBottom: SPACE.base }}>
        <StudioText role="metadata" tone="quiet" style={{ marginBottom: SPACE.base }}>Sanctuary · this exchange is not kept. When you leave, it is gone.</StudioText>
        {items.map((entry, n) => (
          <div key={`s${entry.after}-${n}`} style={{ marginBottom: SPACE.base }} data-sanctuary-turn={entry.after}>
            <StudioText role="metadata" tone="quiet">You</StudioText>
            <StudioText role="maiaReading" style={{ color: INK.secondary, fontSize: '1rem', lineHeight: 1.7, maxWidth: '64ch', whiteSpace: 'pre-wrap' }}>{entry.question}</StudioText>
            <StudioText role="metadata" tone="quiet" style={{ marginTop: SPACE.hairline }}>MAIA</StudioText>
            <StudioText role="maiaReading" style={{ color: MAIA_ACCENT.reading, fontSize: '1rem', lineHeight: 1.7, maxWidth: '64ch', whiteSpace: 'pre-wrap' }}>{parseStudioActions(entry.answer, 'work-conversation').text}</StudioText>
          </div>
        ))}
      </div>
    );
  };
  const latestMaiaIndex = [...turns].reverse().find((x) => x.speaker === 'maia')?.index ?? null;
  /* Quieter conversation (founder control rule, 2026-12-14): the per-turn offers sit under the latest turn only, not under
     every turn. Nothing is removed: the latest of the writer's own messages can still be kept, and MAIA's latest reply can
     still be corrected, until the conversation itself can carry both ("use that", "that's not right"). */
  const latestAuthorIndex = [...turns].reverse().find((x) => x.speaker === 'author')?.index ?? null;

  return (
    <div
      data-maia-work-conversation="true"
      data-maia-focus={focusMode ? 'true' : 'false'}
      style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}
    >
      {/* D3 (ruling A): with holdings hidden, an ACTIVE permission is still shown with its Stop; the unset choice stays behind More. */}
      {/* Founder ruling 2026-11-19 (WS B0 + D3 laptop experience): elsewhere the permission is one persistent status line (Change,
          and Stop always visible when active), not a choice put to the writer before they have said anything. The choice is offered
          when they turn to the whole book, where a reading permission could serve the question. */}
      {/* Companion: at rest nothing about permissions is said. Once they are talking, an ACTIVE permission is one line with its Stop. */}
      {manuscriptId && !(companion && !more && !hasTurns) ? (hideHoldings || (companion && !more)
        ? <ReadScopeControl key={`rs-${readScopeTick}`} manuscriptId={manuscriptId} compact brief={hasTurns} />
        : <ReadScopeControl key={`rs-${readScopeTick}`} manuscriptId={manuscriptId} status offerNow={carryScope === 'whole_book'} />) : null}
      {!hideHoldings && (!companion || more) ? <SettledDecisions workId={work.id} /> : null}
      {/* ── The Work this exchange is in, where the member can see it. ── */}
      {showSecondary && <div
        data-studio-conversation="situated"
        data-work-thread={threadId ?? undefined}
        style={{
          display: 'flex', alignItems: 'baseline', gap: SPACE.snug,
          paddingBottom: SPACE.snug, marginBottom: SPACE.base,
          borderBottom: `1px solid ${RULE.soft}`, flexWrap: 'wrap',
        }}
      >
        {/* data-situated-label: at laptop widths MAIA's column already names the Work, so this label steps aside (CSS) and the
            conversation's controls keep to one row (founder ruling 2026-11-19, laptop experience). */}
        <StudioText role="metadata" as="span" tone="quiet" data-situated-label="true">In relation to</StudioText>
        <StudioText role="navItem" as="span" tone="secondary" data-situated-label="true">
          {work.title ?? 'your work'}
        </StudioText>
        <span style={{ flex: 1 }} data-situated-label="true" />
        <button
          type="button"
          onClick={reorient}
          data-reorient-work="true"
          style={{
            background: 'transparent', border: `1px solid ${RULE.soft}`,
            borderRadius: RADIUS.sm, padding: `${SPACE.hairline}px ${SPACE.tight}px`,
            cursor: 'pointer', color: INK.secondary,
          }}
        >
          <StudioText role="metadata" as="span">Where are we?</StudioText>
        </button>
        {(threadId !== null || decision?.kind === 'choose') && (
          <button
            type="button"
            onClick={startFresh}
            disabled={!canStartFresh}
            data-start-fresh-work-conversation="true"
            title="Sets this conversation aside. It stays saved."
            style={{
              background: 'transparent', border: `1px solid ${RULE.soft}`,
              borderRadius: RADIUS.sm, padding: `${SPACE.hairline}px ${SPACE.tight}px`,
              cursor: canStartFresh ? 'pointer' : 'default', color: INK.secondary,
              opacity: canStartFresh ? 1 : 0.5,
            }}
          >
            <StudioText role="metadata" as="span">Start a new conversation</StudioText>
          </button>
        )}
        <button
          type="button"
          onClick={() => setFocusMode((v) => !v)}
          data-maia-focus-toggle="true"
          aria-pressed={focusMode}
          style={{
            background: focusMode ? GROUND.active : 'transparent',
            border: `1px solid ${RULE.soft}`, borderRadius: RADIUS.sm,
            padding: `${SPACE.hairline}px ${SPACE.tight}px`, cursor: 'pointer',
            color: INK.secondary,
          }}
        >
          <StudioText role="metadata" as="span">{focusMode ? 'Close focus' : 'Focus'}</StudioText>
        </button>
        {companion ? null : <button
          type="button"
          onClick={() => { if (requestConversationDeparture()) onClose(); }}
          aria-label="Close the conversation and return to writing"
          data-close-conversation="true"
          style={{
            background: 'none', border: 'none', cursor: 'pointer',
            padding: 0, lineHeight: 1, color: INK.quiet,
          }}
        >
          <StudioText role="metadata" as="span">✕</StudioText>
        </button>}
      </div>}

      {companion && more && otherThreads.some((t) => t.id !== threadId) ? (
        <div data-other-conversations="true" style={{ display: 'flex', flexDirection: 'column', gap: SPACE.tight, marginBottom: SPACE.base, maxHeight: 180, overflowY: 'auto', flex: 'none' }}>
          <StudioText role="metadata" tone="quiet">Other conversations about this Work</StudioText>
          {otherThreads.filter((t) => t.id !== threadId).map((t) => (
            <button key={t.id} type="button" data-resume={t.id} disabled={pending !== null || correctionBusy || correctionDraft.length > 0}
              onClick={() => { setRefusal(null); setCorrectingTurn(null); setDecision({ kind: 'resume', threadId: t.id }); void adopt(t.id); }}
              style={{ textAlign: 'left', background: 'none', border: `1px solid ${RULE.soft}`, borderRadius: RADIUS.sm, padding: `${SPACE.tight}px ${SPACE.snug}px`, color: INK.primary, cursor: 'pointer' }}>
              {threadChoiceTitle(t) ? <span style={{ display: 'block' }}>{threadChoiceTitle(t)}</span> : null}
              <span style={{ display: 'block', fontSize: 12, color: INK.muted }}>{threadChoiceContext(t, when)}</span>
            </button>
          ))}
        </div>
      ) : null}

      {/* ── The exchange, as the server holds it ── */}
      {/* Companion at rest: the box sits right under her line, where the writer is looking, until there is something to read. */}
      <div style={{ flex: companion && !hasTurns && pending === null ? '0 1 auto' : 1, minHeight: 0, overflowY: 'auto', paddingRight: SPACE.tight }}>
        {companion && !hasTurns && pending === null && decision?.kind !== 'unavailable' && decision?.kind !== 'choose' ? (
          <StudioText role="maiaReading" data-maia-at-rest="true">{COMPANION_GREETING}</StudioText>
        ) : null}
        {decision === null && !companion && (
          <StudioText role="metadata" style={{ opacity: 0.7 }} data-discovery="pending">
            Looking for your conversation about this Work…
          </StudioText>
        )}

        {/* ⛔⛔ AND HERE THE ROOM DOES NOT OFFER TO SPEAK. Rounding a failed
            lookup to "there are none" is the rounding that WRITES. */}
        {decision?.kind === 'unavailable' && (
          <StudioText role="maiaReading" style={{ color: INK.muted }} data-discovery="unavailable">
            Your earlier conversation about this Work couldn’t be looked up just
            now, so the Studio won’t start a new one and risk leaving it behind.
            Try again in a moment.
          </StudioText>
        )}

        {/* ⛔ NOTHING IS PRE-SELECTED, EXPANDED OR CALLED CURRENT. Presentation
            order only; selection is the writer's gesture. */}
        {decision?.kind === 'choose' && (
          <div data-discovery="choose" style={{ display: 'flex', flexDirection: 'column', gap: SPACE.snug }}>
            <StudioText role="maiaReading" style={{ color: INK.muted }}>
              {`You have ${decision.threads.length} conversations about this Work. Choose one to continue, or start a new one. Send waits until you do.`}
            </StudioText>
            {decision.threads.map((t) => (
              <button
                key={t.id}
                type="button"
                data-resume={t.id}
                onClick={() => { setDecision({ kind: 'resume', threadId: t.id }); void adopt(t.id); }}
                style={{
                  ...typeStyle('panelLabel'), textAlign: 'left', background: 'none',
                  border: `1px solid ${RULE.soft}`, borderRadius: RADIUS.sm,
                  padding: `${SPACE.tight}px ${SPACE.snug}px`,
                  color: INK.primary, cursor: 'pointer',
                }}
              >
                {/* Founder 2026-11-24: a title in the writer's own first words, then when it was last used. */}
                {threadChoiceTitle(t) ? (
                  <span data-resume-title style={{ display: 'block', textTransform: 'none', letterSpacing: 'normal',
                    fontSize: '0.95rem', lineHeight: 1.35, color: INK.primary }}>
                    {threadChoiceTitle(t)}
                  </span>
                ) : null}
                <span data-resume-context style={{ display: 'block', color: INK.muted, marginTop: threadChoiceTitle(t) ? 2 : 0 }}>
                  {threadChoiceContext(t, when)}
                </span>
              </button>
            ))}
          </div>
        )}

        {!companion && decision?.kind === 'fresh' && turns.length === 0 && pending === null && (
          <StudioText role="metadata" style={{ opacity: 0.7, maxWidth: '34ch' }} data-discovery="fresh">
            {/* L8 — the same facts the prompt gives her (askReader workSays). */}
            {sectionId
              ? 'She can read the section you are in, and only that one. She sees the other sections by heading.'
              : 'She has your Work in view by its headings. She has not been given its text —'}
            {sectionId ? null : keeps.length > 0
              ? ' bring a Keep if you want her to read a passage.'
              : ' a Keep is how you would hand her one.'}
          </StudioText>
        )}

        {thread?.opening && manuscriptId ? (
          <div data-opening-kept-line style={{ marginBottom: SPACE.base }}>
            <StudioText role="metadata" as="span" tone="quiet">
              {deletingOpening === null ? 'This conversation is kept with your Work. '
                : deletingOpening === 'failed' ? 'It couldn’t be deleted just now. '
                : 'Delete this whole conversation? This can’t be undone. Your writing stays. '}
            </StudioText>
            {deletingOpening === null ? (
              <button type="button" className="wsio-link" data-delete-opening onClick={() => setDeletingOpening('ask')}>Delete it</button>
            ) : (
              <>
                <button type="button" className="wsio-link" data-delete-opening-confirm
                  disabled={deletingOpening === 'busy' || pending !== null} onClick={() => void deleteOpening()}>
                  {deletingOpening === 'busy' ? 'Deleting…' : deletingOpening === 'failed' ? 'Try again' : 'Delete conversation'}
                </button>{' '}
                <button type="button" className="wsio-link" disabled={deletingOpening === 'busy'} onClick={() => setDeletingOpening(null)}>Keep it</button>
              </>
            )}
          </div>
        ) : null}
        {turns.length > 0 ? sanctuaryAt((after) => after === 0) : null}
        {turns.map((t, position) => (
          <Fragment key={t.index}>
          <div style={{ marginBottom: SPACE.base }} data-turn={t.index}>
            <StudioText role="metadata" tone="quiet" style={{ marginBottom: SPACE.hairline }}>
              {t.speaker === 'maia' ? 'MAIA' : 'You'}
            </StudioText>
            <StudioText
              role="maiaReading"
              style={{
                color: t.speaker === 'maia' ? MAIA_ACCENT.reading : INK.secondary,
                // Readable at conversation distance: body-size text, open leading, a comfortable line length, and the
                // author's own line breaks kept, so a reply that has paragraphs is not squashed into one block.
                /* Founder walk 2026-12-15 ("make this type bigger and more readable"): larger, more open, brighter. */
                fontSize: '1.15rem', lineHeight: 1.75, maxWidth: '62ch', whiteSpace: 'pre-wrap',
                ...(t.speaker === 'maia' ? { color: 'rgb(226, 228, 240)' } : {}),
              }}
            >
              {t.speaker === 'maia' ? withEmphasis(parseStudioActions(t.body, 'work-conversation').text) : t.body}
            </StudioText>
            {/* Founder walk 2026-12-15: a carried note is MAIA's words brought back from Develop, not the writer's; it is never
                offered for placing on the page. */}
            {t.speaker === 'author' && onKeepWords && t.body.trim() && !isPressedButtonWords(t.body) && !isCarriedNote(t.body) && !isRequestToMaia(t.body)
              && (t.index === latestAuthorIndex || keptToPage.has(keepKey(t.index))) ? (
              keptToPage.has(keepKey(t.index)) ? (
                /* Says what happened (placed), never "saved": the page's own status line is the authority on saving. */
                <StudioText role="metadata" tone="quiet" as="p" data-keep-words-done={t.index}>Placed on your page, exactly as you wrote it. It saves like anything you type.</StudioText>
              ) : (
                <div data-keep-words={t.index} style={{ marginTop: SPACE.hairline }}>
                  <button type="button" data-keep-words-button={t.index}
                    onClick={async () => {
                      setKeepWordsNote(null);
                      const placed = await onKeepWords(t.body);
                      if (placed === true) setKeptToPage((s) => new Set(s).add(keepKey(t.index)));
                      else setKeepWordsNote({ key: keepKey(t.index), text: placed === 'saving'
                        ? 'Your page is still saving. Try again in a moment; nothing was changed.'
                        : 'These words could not be placed on this page. Nothing was changed.' });
                    }}
                    style={{ background: 'transparent', border: `1px solid ${RULE.soft}`, borderRadius: RADIUS.sm,
                      padding: `${SPACE.hairline}px ${SPACE.tight}px`, cursor: 'pointer', color: INK.secondary }}>
                    <StudioText role="metadata" as="span">Add to manuscript</StudioText>
                  </button>
                  {keepWordsNote?.key === keepKey(t.index) ? (
                    <StudioText role="metadata" tone="secondary" as="p" data-keep-words-note="true">{keepWordsNote.text}</StudioText>
                  ) : null}
                </div>
              )
            ) : null}
            {/* D3 (R3.4.4 ruling A, 2026-11-19): every answer shows which saved sections MAIA read for it. Hosts that show
                this themselves (onRead, e.g. the Develop stage) keep theirs; everywhere else it is said here, under her answer. */}
            {/* Package C (R20 decision 1): the server now sends each answer's own receipt, so the line is under EVERY answer and
                survives reopening. The live `read` remains the fallback for a server that sends no receipt. */}
            {/* D-LL1: her wording did not reach the page, so the Studio says where it is, whatever her reply says. */}
            {t.speaker === 'maia' && t.offerNotPlaced ? (
              <StudioText role="metadata" as="p" data-offer-not-placed={t.offerNotPlaced}>
                {t.offerNotPlaced === 'too_long'
                  ? 'This wording is here in the conversation. It is longer than one proposal can hold, so your page is as you left it.'
                  : t.offerNotPlaced === 'not_here'
                    ? 'This wording is here in the conversation. Your page is as you left it.'
                    : 'This wording is here in the conversation. The words it would replace were not found exactly on your page, so your page is as you left it.'}
              </StudioText>
            ) : null}
            {!onRead && t.speaker === 'maia' && t.receipt ? (
              <StudioText role="metadata" as="p" data-answer-read={t.receipt.evidence === 'not_recorded' ? 'not_recorded' : t.receipt.reading === 'some_supplied' ? 'sections' : 'none'}
                data-answer-receipt={t.receipt.evidence}>
                {receiptSentence(t.receipt)}
              </StudioText>
            ) : !onRead && t.speaker === 'maia' && t.index === latestMaiaIndex && answerRead
              && answerRead.gen === conversationGenRef.current && answerRead.turns === turns.length ? (
              <StudioText role="metadata" as="p" data-answer-read={answerRead.read.length > 0 ? 'sections' : 'none'}>
                {answerReadSentence(answerRead.read)}
              </StudioText>
            ) : null}
            {/* An example stays reachable after later turns (founder directive 2026-12-01, #1800 comment 7326127161): under an
                older reply the writer keeps the two choices that name THAT reply, "Try this on my page" and "Not this one".
                Lighter and Deeper, and the level line, stay under the latest reply only: they ask for a NEW example in the
                current conversation and carry no turn, so under an older example they would act on something else and relabel it. */}
            {t.speaker === 'maia' && containsExample(t.body) && setAsideExamples.has(t.index) ? (
              <StudioText role="metadata" tone="quiet" as="p" data-example-set-aside={t.index}>
                Set aside. Nothing was changed, and nothing was sent to MAIA.{' '}
                <button type="button" data-example-bring-back="true" onClick={() => bringExampleBack(t.index)}
                  style={{ background: 'transparent', border: 'none', padding: 0, color: INK.secondary, textDecoration: 'underline', cursor: 'pointer', font: 'inherit' }}>
                  Bring it back
                </button>
              </StudioText>
            ) : null}
            {t.speaker === 'maia' && containsExample(t.body) && !setAsideExamples.has(t.index) ? (() => {
              /* Founder 2026-11-24: under an example, the writer sees how much it may change their words and chooses lighter or
                 deeper. Pressing one changes their Revision latitude (the same setting as Passage Focus) and asks for a new example. */
              const band = LATITUDE_BANDS[exampleLatitude];
              const lighter = stepLatitude(exampleLatitude, 'lighter');
              const deeper = stepLatitude(exampleLatitude, 'deeper');
              const press = (words: string, latitude: EditorialLatitude) => {
                setExampleLatitude(latitude);
                writeStoredLatitude(latitude);
                void send(undefined, undefined, { words, latitude });
              };
              const busy = pending !== null || mode.kind === 'blocked';
              /* Founder 2026-12-15 (walk): the boxed "HOW MUCH THIS EXAMPLE MAY CHANGE YOUR WORDS: TOUCH" panel read as a blunder on an
                 otherwise well-made moment. The same choices stay, as quiet words under her reply; how far each would go is said on the
                 button itself when asked (title / accessible name), and where an earlier example came from is still said for earlier ones. */
              const buttonStyle = { background: 'transparent', border: 0, padding: `${SPACE.hairline}px 0`, cursor: 'pointer', color: INK.secondary,
                textDecoration: 'underline', textDecorationColor: RULE.soft, textUnderlineOffset: 3 } as const;
              const isLatestReply = t.index === latestMaiaIndex;
              return (
                <div {...(isLatestReply ? { 'data-example-level': exampleLatitude } : { 'data-example-earlier': t.index })} role="group"
                  aria-label={isLatestReply ? `How much this example may change your words: ${band.label}. ${band.description}` : 'This earlier example'}
                  title={isLatestReply ? `${band.label}: ${band.description}` : undefined}
                  style={{ marginTop: SPACE.snug, maxWidth: '64ch' }}>
                  {!isLatestReply && t.receipt?.current ? (
                    /* An earlier example was written about the passage the writer was in THEN. "Try this on my page" takes it to
                       the passage in view NOW, which may be another one, so it says where it came from (the server's own
                       receipt for that answer; names only). With no receipt nothing is claimed. */
                    <StudioText role="metadata" tone="secondary" as="p" data-example-written-for="true" style={{ margin: 0 }}>
                      Written for {t.receipt.current.name}.
                    </StudioText>
                  ) : null}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: SPACE.base, marginTop: !isLatestReply && t.receipt?.current ? SPACE.hairline : 0 }}>
                    {isLatestReply ? (
                      <>
                        <button type="button" data-example-lighter="true" disabled={busy || lighter === exampleLatitude}
                          onClick={() => press(LIGHTER_EXAMPLE_WORDS, lighter)} style={buttonStyle} title={LATITUDE_BANDS[lighter].description}>
                          <StudioText role="metadata" as="span">Lighter</StudioText>
                        </button>
                        <button type="button" data-example-deeper="true" disabled={busy || deeper === exampleLatitude}
                          onClick={() => press(DEEPER_EXAMPLE_WORDS, deeper)} style={buttonStyle} title={LATITUDE_BANDS[deeper].description}>
                          <StudioText role="metadata" as="span">Deeper</StudioText>
                        </button>
                      </>
                    ) : null}
                    {onTryExampleOnPage && manuscriptId && thread?.id && t.body.length <= EXAMPLE_REPLY_MAX ? (
                      <button type="button" data-example-try-on-page="true" disabled={busy}
                        onClick={() => onTryExampleOnPage({ askThreadId: thread.id, turnIndex: t.index })} style={buttonStyle}>
                        <StudioText role="metadata" as="span">Try this on my page</StudioText>
                      </button>
                    ) : null}
                    <button type="button" data-example-set-aside-button="true" disabled={busy}
                      onClick={() => setExampleAside(t.index)} style={buttonStyle}>
                      <StudioText role="metadata" as="span">Not this one</StudioText>
                    </button>
                  </div>
                </div>
              );
            })() : null}
            {(() => {
              /* Design 1B: only MAIA's latest reply may offer a control, and only
                 one this room can honour. Clicking only takes the writer there. */
              if (t.speaker !== 'maia' || t.index !== latestMaiaIndex) return null;
              const parsed = parseStudioActions(t.body, 'work-conversation');
              /* Where the room cannot start a reading itself (no onReadChapter), MAIA's "Read this chapter" offer degrades to the
                 Design 1B navigation that takes the writer to where they can start one — never to a button that silently does nothing. */
              const offered = parsed.action?.id === 'read-chapter' && !onReadChapter
                ? parseStudioActions('[[studio:develop-overview]]', 'work-conversation').action
                : parsed.action;
              if (!offered) return null;
              const place = offered.id === 'develop-overview' || offered.id === 'editorial-pass' ? offered.id : null;
              if (place && !onStudioPlace) return null;
              if (ACTING.has(offered.id) && !onStudioAct) return null;   // a room that cannot honour it shows no button
              const chapterName = offered.id === 'go-chapter' && parsed.target ? chapterLabel?.(parsed.target) ?? null : null;
              if (offered.id === 'go-chapter' && !chapterName) return null;   // ⛔ an id not in this Work is no button
              if (offered.id === 'go-passage' && !(parsed.target && parsed.words && chapterLabel?.(parsed.target))) return null;
              if ((offered.id === 'show-keeps' || offered.id === 'open-in-maia' || offered.id === 'teach-me') && !manuscriptId) return null;
              if (offered.id === 'teach-me' && !sectionId) return null;   // review: a passage teaching turn needs a passage in view
              const mine = latestAuthorWords(thread?.turns ?? []);
              const run = () => {
                if (offered.id === 'grant-reading') { void performAct({ id: 'grant-reading', level: parsed.level ?? 'chapter' }); return; }
                if (offered.id === 'make-plan') { if (mine.question) void performAct({ id: 'make-plan', ask: mine.question }); return; }
                if (offered.id === 'note-settled') { setNoteDraft(mine.question); setActStatus(null); return; }
                if (offered.id === 'open-desk') { if (requestConversationDeparture()) void performAct({ id: 'open-desk', words: mine.passage }); return; }
                if (offered.id === 'show' && parsed.target) { void performAct({ id: 'show', place: parsed.target as ShowPlace }); return; }
                if (offered.id === 'go-chapter' && parsed.target) { void performAct({ id: 'go-chapter', sectionId: parsed.target }); return; }
                if (offered.id === 'go-passage' && parsed.target && parsed.words) { if (requestConversationDeparture()) void performAct({ id: 'go-passage', sectionId: parsed.target, words: parsed.words, carry: parsed.text }); return; }
                if (offered.id === 'show-keeps') { setMoreOpen(true); setShowKeeps(true); return; }
                if (offered.id === 'focus') { setFocusMode(true); return; }
                if (offered.id === 'close-conversation') { if (requestConversationDeparture()) onClose(); return; }
                if (offered.id === 'open-in-maia') { if (manuscriptId && requestConversationDeparture()) window.location.assign(handoffToMaia('/maia', { workId: work.id, manuscriptId })); return; }
                if (offered.id === 'new-conversation') { startFresh(); return; }
                if (offered.id === 'teach-me') { void send('passage'); return; }
                if (offered.id === 'read-chapter') { void startChapterReading(parsed.lens ?? 'overview'); return; }
                if (place && requestConversationDeparture()) onStudioPlace?.(place);
              };
              const enabled = offered.id === 'new-conversation' ? canStartFresh
                : offered.id === 'read-chapter' ? pending === null && chapterReading?.phase !== 'running'
                : ACTING.has(offered.id) ? pending === null && !actStatus?.busy
                : pending === null;
              return (
                <button
                  type="button"
                  onClick={run}
                  disabled={!enabled}
                  data-studio-action={offered.id}
                  style={{
                    marginTop: SPACE.tight, background: 'transparent', border: `1px solid ${RULE.soft}`,
                    borderRadius: RADIUS.sm, padding: `${SPACE.hairline}px ${SPACE.tight}px`,
                    cursor: enabled ? 'pointer' : 'default', color: INK.secondary, opacity: enabled ? 1 : 0.5,
                  }}
                >
                  <StudioText role="metadata" as="span">{offered.id === 'grant-reading' && parsed.level === 'work' ? 'Let MAIA read my whole saved work' : offered.id === 'grant-reading' ? 'Let MAIA read this saved chapter' : offered.id === 'show' && (SHOW_PLACES as readonly string[]).includes(parsed.target ?? '') ? showLabel(parsed.target as ShowPlace) : offered.id === 'go-chapter' ? `Go to ${chapterName}` : offered.label}</StudioText>
                </button>
              );
            })()}
            {(() => {
              /* Correction offer (WS real-model walk 01): a plain-words disagreement was revised in the moment but lost in the next
                 conversation; kept through "Correct MAIA" it carried. So under MAIA's LATEST reply to a message that plainly
                 disagreed, offer to keep it. Accepting only opens the existing form with the writer's own words and a pre-selected
                 kind; nothing is kept until they press "Keep correction". Kept turns only (Sanctuary exchanges are never kept turns),
                 and never while Sanctuary is on or the posture is undeclared. */
              if (t.speaker !== 'maia' || !threadId || t.index !== latestMaiaIndex || correctingTurn === t.index) return null;
              if (offerAnswered.has(t.index)) return null;
              const prev = position > 0 ? turns[position - 1] : null;
              if (!prev || prev.speaker !== 'author') return null;
              const offer = correctionOfferFor(prev.body);
              const posture = readCurrentSanctuaryPosture();
              if (!offer || !posture.resolved || posture.sanctuary) return null;
              const answer = (accept: boolean) => {
                setOfferAnswered((s) => new Set(s).add(t.index));
                if (!accept) return;
                setCorrectingTurn(t.index);
                setCorrectionKind(offer.kind);
                setCorrectionDraft(prev.body.trim());
                setCorrectionStatus(null);
              };
              return (
                <div data-correction-offer={t.index} role="status"
                  style={{ marginTop: SPACE.tight, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: SPACE.tight }}>
                  <StudioText role="metadata" tone="secondary" as="span">{CORRECTION_OFFER_COPY}</StudioText>
                  <button type="button" data-correction-offer-accept="true" onClick={() => answer(true)}
                    style={{ background: 'transparent', border: `1px solid ${RULE.soft}`, borderRadius: RADIUS.sm,
                      padding: `${SPACE.hairline}px ${SPACE.tight}px`, cursor: 'pointer', color: INK.secondary }}>
                    <StudioText role="metadata" as="span">{CORRECTION_OFFER_ACCEPT}</StudioText>
                  </button>
                  <button type="button" data-correction-offer-decline="true" onClick={() => answer(false)}
                    style={{ background: 'transparent', border: 0, cursor: 'pointer', color: INK.quiet }}>
                    <StudioText role="metadata" as="span">{CORRECTION_OFFER_DECLINE}</StudioText>
                  </button>
                </div>
              );
            })()}
            {t.speaker === 'maia' && threadId && (t.index === latestMaiaIndex || correctingTurn === t.index) ? (
              <div style={{ marginTop: SPACE.tight }} data-maia-correction={t.index}>
                {correctingTurn !== t.index ? (
                  <button
                    type="button"
                    onClick={() => {
                      setCorrectingTurn(t.index);
                      setCorrectionDraft('');
                      setCorrectionStatus(null);
                    }}
                    style={{
                      background: 'transparent', border: 0, padding: 0,
                      cursor: 'pointer', color: INK.quiet,
                    }}
                  >
                    <StudioText role="metadata" as="span">Not quite</StudioText>
                  </button>
                ) : (
                  <div
                    style={{
                      border: `1px solid ${RULE.soft}`, borderRadius: RADIUS.sm,
                      padding: SPACE.snug, background: GROUND.base,
                    }}
                  >
                    <StudioText role="metadata" tone="secondary" style={{ marginBottom: SPACE.tight }}>
                      What did MAIA miss?
                    </StudioText>
                    {/* One sentence, no form (founder "Build it", 2026-12-15): the kind stays as offered or its default; the writer only says what MAIA missed. */}
                    <textarea
                      aria-label="Your correction"
                      rows={3}
                      value={correctionDraft}
                      onChange={(e) => setCorrectionDraft(e.target.value)}
                      placeholder="Say what MAIA should understand differently…"
                      style={{
                        ...typeStyle('maiaReading'), width: '100%', resize: 'vertical',
                        background: GROUND.raised, color: INK.primary,
                        border: `1px solid ${RULE.soft}`, borderRadius: RADIUS.sm,
                        padding: SPACE.tight, outline: 'none',
                      }}
                    />
                    <div style={{ display: 'flex', gap: SPACE.tight, marginTop: SPACE.tight }}>
                      <button
                        type="button"
                        onClick={() => void keepCorrection(t.index)}
                        disabled={correctionBusy || !correctionDraft.trim()}
                        style={{
                          background: MAIA_ACCENT.voice, border: `1px solid ${MAIA_ACCENT.voice}`,
                          borderRadius: RADIUS.sm, padding: `${SPACE.tight}px ${SPACE.snug}px`,
                          cursor: 'pointer', color: INK.primary,
                          opacity: correctionBusy || !correctionDraft.trim() ? 0.45 : 1,
                        }}
                      >
                        <StudioText role="metadata" as="span">{correctionBusy ? 'Keeping…' : 'Keep this'}</StudioText>
                      </button>
                      <button
                        type="button"
                        onClick={() => { setCorrectingTurn(null); setCorrectionDraft(''); }}
                        style={{ background: 'transparent', border: 0, cursor: 'pointer', color: INK.muted }}
                      >
                        <StudioText role="metadata" as="span">Cancel</StudioText>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </div>
          {position + 1 < turns.length ? sanctuaryAt((after) => after === position + 1) : null}
          </Fragment>
        ))}
        {sanctuaryAt((after) => after >= turns.length)}

        {chapterReading ? (
          <div data-chapter-reading={chapterReading.phase} role="status" aria-live="polite" style={{ marginTop: SPACE.tight }}>
            <StudioText role="metadata" tone="secondary">
              {chapterReading.phase === 'running'
                ? readingProgressText('MAIA is reading the chapter', chapterReading.now - chapterReading.startedAt)
                : chapterReading.text}
            </StudioText>
          </div>
        ) : null}

        {noteDraft !== null ? (
          /* A settled decision is the writer's own words: prefilled from what they said, editable, recorded only on "Note it". */
          <div data-note-settled="true" style={{ marginTop: SPACE.tight, display: 'flex', flexDirection: 'column', gap: SPACE.tight }}>
            <label htmlFor="ws-note-settled"><StudioText role="metadata" as="span">In your words, what have you settled about the book?</StudioText></label>
            <textarea id="ws-note-settled" value={noteDraft} onChange={(e) => setNoteDraft(e.target.value)} rows={3} maxLength={1000}
              style={{ font: 'inherit', fontSize: 14, padding: 8, borderRadius: RADIUS.sm, border: `1px solid ${RULE.soft}`, background: 'transparent', color: INK.primary }} />
            <div style={{ display: 'flex', gap: SPACE.tight }}>
              <button type="button" data-note-settled-confirm="true" disabled={!noteDraft.trim() || Boolean(actStatus?.busy)}
                onClick={() => { const words = noteDraft.trim(); setNoteDraft(null); void performAct({ id: 'note-settled', words }); }}
                style={{ background: 'transparent', border: `1px solid ${RULE.soft}`, borderRadius: RADIUS.sm, padding: `${SPACE.hairline}px ${SPACE.tight}px`, cursor: 'pointer', color: INK.secondary }}>
                <StudioText role="metadata" as="span">Note it</StudioText>
              </button>
              <button type="button" onClick={() => setNoteDraft(null)} style={{ background: 'transparent', border: 0, cursor: 'pointer', color: INK.quiet }}>
                <StudioText role="metadata" as="span">Not now</StudioText>
              </button>
            </div>
          </div>
        ) : null}
        {actStatus ? (
          <div data-studio-act-status={actStatus.busy ? 'busy' : 'done'} role="status" aria-live="polite" style={{ marginTop: SPACE.tight }}>
            <StudioText role="metadata" tone="secondary">{actStatus.text}</StudioText>
          </div>
        ) : null}

        {correctionStatus ? (
          <StudioText role="metadata" data-correction-status="true">{correctionStatus}</StudioText>
        ) : null}

        {/* ⛔ A PENDING QUESTION IS NOT A TURN. It is shown so the writer can see
            their words went somewhere, and it is replaced by the server's record
            rather than promoted into one. */}
        {pending !== null && (
          <div style={{ marginBottom: SPACE.base }} data-pending-question="true">
            <StudioText role="metadata" tone="quiet" style={{ marginBottom: SPACE.hairline }}>You</StudioText>
            <StudioText role="maiaReading" style={{ color: INK.secondary, opacity: 0.6 }}>
              {pending}
            </StudioText>
            {/* Founder 2026-12-15 (walk: "why is Send greyed out"): say plainly that the words arrived and MAIA is answering. */}
            <StudioText role="metadata"><span data-maia-thinking="true">Sent. MAIA is answering; this can take up to a minute.</span></StudioText>
          </div>
        )}

        {/* A failed answer is unmistakable: never a quiet line the writer can miss. The question stays in the box; nothing is retried by itself. */}
        {refusal && (
          <div role="alert" data-maia-refusal="true"
            style={{ margin: `${SPACE.snug}px 0`, padding: `${SPACE.tight}px ${SPACE.snug}px`, borderRadius: RADIUS.sm,
              border: '1px solid color-mix(in srgb, #c0392b 55%, transparent)', background: 'color-mix(in srgb, #c0392b 10%, transparent)' }}>
            <StudioText role="metadata" as="span">{refusal}</StudioText>
          </div>
        )}
        {deliveryNote && !refusal && (
          <p role="status" data-maia-delivery-note="true" style={{ margin: `${SPACE.snug}px 0` }}>
            <StudioText role="metadata" as="span">{deliveryNote}</StudioText>
          </p>
        )}
        <div ref={endRef} />
      </div>

      {/* ── The member's kept passages, offered rather than inserted. ── */}
      {manuscriptId && showKeeps && (
        <div
          data-keeps-chooser="true"
          style={{
            maxHeight: '38%', overflowY: 'auto',
            border: `1px solid ${RULE.soft}`, borderRadius: RADIUS.sm,
            padding: SPACE.snug, marginBottom: SPACE.snug, background: GROUND.base,
          }}
        >
          {keeps.length === 0 ? (
            <StudioText role="metadata" style={{ opacity: 0.75 }}>
              You have not kept any passages yet. Keeps are made in the Source,
              where your sections live.
            </StudioText>
          ) : (
            keeps.map((k) => (
              <button
                key={k.id}
                type="button"
                onClick={() => {
                  /* Into the composer — never straight into the exchange. The
                     member decides what to ask about it, and sends it as their
                     own turn. */
                  const quoted = `From ${k.sectionHeading ?? 'my manuscript'}:\n\n“${k.verbatimText}”\n\n`;
                  draftRevisionRef.current += 1;
                  setDraft((d) => (d ? `${quoted}${d}` : quoted));
                  setShowKeeps(false);
                }}
                style={{
                  display: 'block', width: '100%', textAlign: 'left',
                  background: 'transparent', border: 'none',
                  borderBottom: `1px solid ${RULE.quiet}`,
                  padding: `${SPACE.snug}px ${SPACE.tight}px`, cursor: 'pointer',
                }}
              >
                <StudioText role="metadata" tone="quiet">
                  {k.sectionHeading ?? 'Untitled section'}
                </StudioText>
                <StudioText role="metadata" tone="secondary" style={{ opacity: 0.9 }}>
                  {k.verbatimText.length > 120
                    ? `${k.verbatimText.slice(0, 120)}…`
                    : k.verbatimText}
                </StudioText>
              </button>
            ))
          )}
        </div>
      )}

      {/* ── Composer. The writer gets a real writing surface, not a utility slot. ── */}
      <div
        data-maia-composer="true"
        style={{
          borderTop: companion && !hasTurns ? 'none' : `1px solid ${RULE.soft}`, paddingTop: SPACE.base,
          marginTop: SPACE.snug, background: companion ? 'transparent' : GROUND.raised,
        }}
      >
        {companion ? null : <div data-composer-hint="true" style={{ display: 'flex', alignItems: 'baseline', gap: SPACE.snug, marginBottom: SPACE.tight }}>
          <StudioText role="panelLabel" as="span">Ask MAIA</StudioText>
          <StudioText role="metadata" tone="quiet" as="span">Write naturally · Enter sends · Shift+Enter adds a line</StudioText>
        </div>}
        {/* Companion: she is about where the writer is. The choice appears when their words reach for the whole, or behind •••. */}
        {manuscriptId && !(companion && bookAllowed && !more) && (!companion || more || hasTurns || carryScope === 'whole_book' || offerWholeBook) ? (
          <div role="group" aria-label="What this question is about" data-carry-scope={carryScope}
            style={{ display: 'flex', alignItems: 'center', gap: SPACE.tight, flexWrap: 'wrap', marginBottom: SPACE.tight }}>
            <StudioText role="metadata" tone="quiet" as="span">About:</StudioText>
            {(['here', 'whole_book'] as const).map((s) => (
              <button key={s} type="button" aria-pressed={carryScope === s} onClick={() => setCarryScope(s)}
                style={{ fontSize: 12, padding: '2px 8px', borderRadius: RADIUS.sm, cursor: 'pointer',
                  border: `1px solid ${carryScope === s ? INK.primary : RULE.soft}`,
                  background: carryScope === s ? GROUND.base : 'transparent', color: INK.primary,
                  fontWeight: carryScope === s ? 600 : 400 }}>
                {/* Stable place (founder walk 2026-12-15): the writer always sees which chapter "where I am" means. */}
                {s === 'here' ? (sectionId && chapterLabel?.(sectionId) ? `where I am: ${chapterLabel(sectionId)}` : 'where I am') : wholeScope}
              </button>
            ))}
            {carryScope === 'whole_book' ? (
              /* A statement of PERMISSION, which is the one thing this line can say truly in every state. Saved text beyond the
                 passage in view can be supplied only under the WORK-level grant, whose button reads "Let MAIA read my saved work"
                 (a chapter-level grant sits under the same status label and supplies no other pages, so the button is named).
                 It says "can read", not "reads": even with that grant, what is supplied is bounded by a budget (selectSections),
                 and what she actually read for an answer is that answer's own receipt. It says nothing about her earlier
                 readings, which this chip does carry more fully but in amounts this line cannot state. Three earlier wordings
                 each claimed more than the code does (independent reviews 1, 2 and 3). */
              <StudioText role="metadata" tone="quiet" as="span" data-whole-book-on="true">
                Your next question is about {wholeScope}. After MAIA answers, you return to where you are. She reads your other saved pages only after you choose “Let MAIA read my saved work”.
              </StudioText>
            ) : null}
            {offerWholeBook ? (
              <span data-whole-book-offer="true" style={{ display: 'inline-flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
                <StudioText role="metadata" tone="quiet" as="span">This reaches across {wholeScope}.</StudioText>
                <button type="button" data-whole-book-read="true" onClick={() => { void readWholeBook(); }}
                  style={{ fontSize: 12, padding: '2px 8px', border: `1px solid ${RULE.soft}`, borderRadius: RADIUS.sm, background: 'transparent', color: INK.primary, cursor: 'pointer' }}>
                  Let MAIA read {wholeScope}
                </button>
              </span>
            ) : null}
            {scopeAsk && offerWholeBook ? (
              <span data-whole-book-ask="true" role="group" aria-label="How far should MAIA read for this question?"
                style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', width: '100%', marginTop: 4 }}>
                {/* Founder walk 2026-12-15: two equal, plainly named choices; the first cut's small underlined "Just here" was unreadable. */}
                <StudioText role="metadata" as="span">How much should MAIA read for this question?</StudioText>
                <button type="button" data-whole-book-ask-yes="true"
                  onClick={() => { setScopeAsk(false); setSendWhenWhole(true); void readWholeBook().then(() => { /* a refusal leaves its note */ }); }}
                  style={{ fontSize: 13, padding: '6px 14px', border: `1px solid ${RULE.soft}`, borderRadius: 999, background: 'transparent', color: INK.primary, cursor: 'pointer' }}>
                  The whole book
                </button>
                <button type="button" data-whole-book-ask-here="true"
                  onClick={() => { setScopeAsk(false); setHereChosenFor(draft.trim()); setSendHere(true); }}
                  style={{ fontSize: 13, padding: '6px 14px', border: `1px solid ${RULE.soft}`, borderRadius: 999, background: 'transparent', color: INK.primary, cursor: 'pointer' }}>
                  Only where I am
                </button>
              </span>
            ) : null}
            {wholeBookNote ? (
              <StudioText role="metadata" tone="quiet" as="span" data-whole-book-note="true">{wholeBookNote}</StudioText>
            ) : null}
          </div>
        ) : null}
        {intentOffered && startIntent ? (
          <div data-start-intent={startIntent} role="group" aria-label="Help me find a beginning"
            style={{ border: `1px dashed ${RULE.soft}`, borderRadius: RADIUS.sm, padding: SPACE.snug, marginBottom: SPACE.tight }}>
            <StudioText role="metadata" tone="quiet" as="span">MAIA will ask you one question to help you begin. Your words stay yours.</StudioText>
            <div style={{ display: 'flex', gap: SPACE.tight, marginTop: 6 }}>
              <button type="button" data-start-intent-send="true" disabled={pending !== null || mode.kind === 'blocked'}
                onClick={() => void send(undefined, startIntent)}
                style={{ fontSize: 12, padding: '2px 8px', borderRadius: RADIUS.sm, border: `1px solid ${INK.primary}`, background: 'transparent', color: INK.primary, cursor: 'pointer' }}>
                Help me find a beginning
              </button>
              <button type="button" data-start-intent-dismiss="true" onClick={() => setIntentOffered(false)}
                style={{ fontSize: 12, padding: '2px 8px', border: 'none', background: 'transparent', color: INK.secondary, textDecoration: 'underline', cursor: 'pointer' }}>
                Not now
              </button>
            </div>
          </div>
        ) : null}
        {suggestion !== null ? (
          <div data-composer-starter="true" role="group" aria-label="Suggested start"
            style={{ border: `1px dashed ${RULE.soft}`, borderRadius: RADIUS.sm, padding: SPACE.snug, marginBottom: SPACE.tight }}>
            <StudioText role="metadata" tone="quiet" as="span">Suggested start (not in your message)</StudioText>
            <p style={{ fontSize: 13, whiteSpace: 'pre-wrap', margin: '6px 0' }}>{suggestion}</p>
            <div style={{ display: 'flex', gap: SPACE.tight }}>
              <button type="button" data-composer-starter-use="true" onClick={useSuggestion}
                style={{ fontSize: 12, padding: '2px 8px', borderRadius: RADIUS.sm, border: `1px solid ${INK.primary}`, background: 'transparent', color: INK.primary, cursor: 'pointer' }}>
                Use this
              </button>
              <button type="button" data-composer-starter-dismiss="true" onClick={() => setSuggestion(null)}
                style={{ fontSize: 12, padding: '2px 8px', border: 'none', background: 'transparent', color: INK.secondary, textDecoration: 'underline', cursor: 'pointer' }}>
                Not now
              </button>
            </div>
          </div>
        ) : null}
        <textarea
          value={draft}
          onChange={(e) => { draftRevisionRef.current += 1; setDraft(e.target.value); setPresentationConfirmation(null); setPresentationNotice(null); }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
          placeholder={companion ? COMPANION_PLACEHOLDER : WORK_CONVERSATION_PLACEHOLDER}
          rows={companion ? 1 : 3}
          aria-label="Message MAIA"
          data-maia-composer-input="true"
          data-send-mode={mode.kind === 'blocked' ? `blocked:${mode.why}` : mode.kind}
          style={{
            ...typeStyle('maiaReading'), width: '100%', resize: 'vertical',
            minHeight: focusMode ? 190 : companion ? (draft ? 96 : 52) : 132, maxHeight: focusMode ? 360 : 260,
            background: GROUND.base, color: INK.primary,
            border: `1px solid ${RULE.soft}`, borderRadius: RADIUS.sm,
            padding: SPACE.snug, outline: 'none',
          }}
        />
        {reorientationOffered ? (
          <div data-reorientation-confirm role="group" aria-label="Reorientation prompt"
            style={{ border: `1px solid ${RULE.soft}`, borderRadius: RADIUS.sm, padding: SPACE.snug, marginTop: SPACE.snug }}>
            <StudioText role="panelLabel" as="strong">Keep your question, then add a prompt</StudioText>
            <p style={{ fontSize: 13, whiteSpace: 'pre-wrap', margin: '8px 0' }}>{REORIENTATION_PROMPT}</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: SPACE.tight }}>
              <button type="button" onClick={addReorientation}
                style={{ border: `1px solid ${RULE.soft}`, borderRadius: RADIUS.sm, padding: '8px 12px' }}>
                Add to my draft
              </button>
              <button type="button" onClick={() => setReorientationOffered(false)}
                style={{ border: `1px solid ${RULE.soft}`, borderRadius: RADIUS.sm, padding: '8px 12px' }}>
                Keep my draft
              </button>
            </div>
          </div>
        ) : null}
        {presentationConfirmation ? (
          <div data-maia-presentation-confirm role="group" aria-label="Review Studio presentation change"
            style={{border:`1px solid ${RULE.soft}`,padding:SPACE.snug,borderRadius:RADIUS.sm,marginTop:SPACE.snug}}>
            <StudioText role="panelLabel" as="strong">{presentationConfirmation.label}</StudioText>
            <p style={{margin:'6px 0',fontSize:13}}>{presentationConfirmation.explanation}</p>
            <p style={{margin:'4px 0',fontSize:12}}>Presentation only. Your words, permissions, and MAIA reading consent remain unchanged.</p>
            <div style={{display:'flex',gap:10,marginTop:10}}>
              <button type="button" onClick={approvePresentation}
                style={{border:`1px solid ${RULE.soft}`,borderRadius:RADIUS.sm,padding:'8px 12px'}}>
                Apply display change
              </button>
              <button type="button" onClick={() => setPresentationConfirmation(null)}
                style={{border:`1px solid ${RULE.soft}`,borderRadius:RADIUS.sm,padding:'8px 12px'}}>
                Keep current view
              </button>
            </div>
          </div>
        ) : null}
        {presentationNotice ? <p role="status" data-maia-presentation-notice
          style={{fontSize:12,margin:'8px 0'}}>{presentationNotice}</p> : null}
        <div style={{ display: 'flex', alignItems: 'center', gap: SPACE.base, marginTop: SPACE.snug }}>
          {manuscriptId && showSecondary ? (
            <button
              type="button"
              data-keeps-toggle="true"
              aria-expanded={showKeeps}
              onClick={() => setShowKeeps((v) => !v)}
              style={{
                background: showKeeps ? GROUND.active : 'transparent',
                border: `1px solid ${RULE.soft}`, borderRadius: RADIUS.sm,
                padding: `${SPACE.tight}px ${SPACE.snug}px`,
                cursor: 'pointer', color: INK.secondary,
              }}
            >
              <StudioText role="metadata" as="span">
                Keeps{keeps.length > 0 ? ` ${keeps.length}` : ''}
              </StudioText>
            </button>
          ) : null}
          {/* ⚠️ Cross-surface handoff still requires a manuscript return contract. */}
          {manuscriptId && showSecondary ? (
            <Link
              href={handoffToMaia('/maia', { workId: work.id, manuscriptId })}
              data-open-in-maia="true"
              onClick={(event) => { if (!requestConversationDeparture()) event.preventDefault(); }}
              style={{ textDecoration: 'none' }}
            >
              <StudioText role="metadata" as="span">Open in MAIA →</StudioText>
            </Link>
          ) : null}
          {quiet && decision?.kind === 'choose' && !moreOpen ? (
            /* The room is asking which conversation to continue: starting a new one must not hide behind More (walk 2026-11-09). */
            <button type="button" data-start-fresh-quiet="true" onClick={startFresh} disabled={!canStartFresh}
              style={{ background: 'transparent', border: `1px solid ${RULE.soft}`, borderRadius: RADIUS.sm, padding: `${SPACE.hairline}px ${SPACE.tight}px`, cursor: 'pointer', color: INK.secondary }}>
              <StudioText role="metadata" as="span">Start a new conversation</StudioText>
            </button>
          ) : null}
          {quiet && !companion ? (
            <button type="button" data-conversation-more="true" aria-expanded={moreOpen} onClick={() => setMoreOpen((v) => !v)}
              style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: INK.secondary, padding: 0 }}>
              <StudioText role="metadata" as="span">{moreOpen ? 'Fewer options' : 'More'}</StudioText>
            </button>
          ) : null}
          <span style={{ flex: 1 }} />
          {companion && !draft.trim() ? null : <button
            type="button"
            onClick={() => void send()}
            disabled={pending !== null || !displayRequestMaySubmit}
            style={{
              background: GROUND.active, border: `1px solid ${RULE.soft}`,
              borderRadius: RADIUS.sm, padding: `${SPACE.tight}px ${SPACE.base}px`,
              cursor: pending !== null || !displayRequestMaySubmit ? 'default' : 'pointer',
              opacity: pending !== null || !displayRequestMaySubmit ? 0.4 : 1,
              color: INK.primary,
            }}
          >
            <StudioText role="metadata" as="span">{localPresentationRequest ? 'Review change' : pending !== null ? 'MAIA is answering…' : 'Send'}</StudioText>
          </button>}
        </div>
      </div>
    </div>
  );
}
