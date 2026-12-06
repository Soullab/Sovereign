'use client';

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react';
import type { RebuildSection } from '@/lib/writersStudio/rebuild/model';
import type {
  RebuildEditorialThread,
  RebuildEditorialVersion,
} from '@/lib/writersStudio/rebuild/editorialCollaboration';
import { editorialSegments } from '@/lib/writersStudio/editorialDiff';
import {
  composeCraftWorkingCopy,
  craftWorkingEdits,
  decisionCount,
  initialCraftDecisions,
  type CraftDecision,
  type CraftWorkingEdit,
} from '@/lib/writersStudio/craftWorkingCopy';
import { professionalMarkFor } from '@/lib/writersStudio/craftProfessionalMarks';
import type { CraftWorkingSaveDraft } from '@/lib/writersStudio/craftSaveContractR1';
import type { MemberRevisionDraft } from '@/app/writers-studio/insight/RevisionDesk';
import { typesetProseBlocks } from '@/app/writers-studio/full-redesign/manuscriptTypesetting';
import type { CraftSendOptions } from '@/lib/writersStudio/craftDialogueR1';
import { splitActiveParagraph, craftProseBlocks, craftProseBreaks, craftTypographyChunks, craftInsertedBreaks, type CraftProseBreak } from '@/lib/writersStudio/craftProseLayoutR1';
import type { WriteBlock } from '@/app/writers-studio/full-redesign/WriteRoom';
import { craftTargetKey, type CraftTableSnapshot, type CraftTablePort, type CraftKeptSpan, type CraftCanvasReceipt } from '@/lib/writersStudio/craftFocusR1';
import { locateUniquePresentationPassage } from '@/lib/writersStudio/rebuild/editorialCollaboration';
import { teachingQuestion } from '@/lib/writersStudio/teachingTurn';
import { passageActQuestion } from '@/lib/writersStudio/passageActs';

export type CraftHeldPassage = {
  draftSectionId: string;
  start: number;
  end: number;
  text: string;
  revisionNumber: number;
};

/** Plain names for the five editing latitudes (lib/manuscript/editorialScope). */
const STRENGTH_CHOICES: ReadonlyArray<{ value: 1 | 2 | 3 | 4 | 5; label: string }> = [
  { value: 1, label: 'Keep my words and structure' },
  { value: 2, label: 'Recast a sentence or two' },
  { value: 3, label: 'Rework the passage' },
  { value: 4, label: 'Reshape it, keep my material' },
  { value: 5, label: 'Rewrite fully if it helps' },
];

/** What "Suggest an edit" asks for at each strength, so the button follows the picker. */
const SUGGEST_ASK: Record<1 | 2 | 3 | 4 | 5, { ask: string; keep: string; shown: string }> = {
  1: {
    ask: 'Show one small, useful edit to this exact focused passage directly in the marked copy.',
    keep: 'Preserve the writer’s voice, meaning, imagery, cadence and settled choices.',
    shown: 'Suggest one small edit to this focused passage.',
  },
  2: {
    ask: 'Show a useful edit that recasts a sentence or two of this exact focused passage directly in the marked copy.',
    keep: 'Keep the writer’s voice, meaning and imagery; the rest of the passage stays as written.',
    shown: 'Suggest an edit that recasts a sentence or two of this focused passage.',
  },
  3: {
    ask: 'Show an edit that reworks this exact focused passage directly in the marked copy, as much as it needs.',
    keep: 'Keep the writer’s meaning and voice; sentences may be restructured.',
    shown: 'Suggest a reworking of this focused passage.',
  },
  4: {
    ask: 'Show an edit that reshapes this exact focused passage directly in the marked copy, reordering or recombining as it helps.',
    keep: 'Keep the writer’s material and meaning; the shape may change.',
    shown: 'Suggest a reshaping of this focused passage, keeping my material.',
  },
  5: {
    ask: 'Show a full rewrite of this exact focused passage directly in the marked copy, if that serves it best.',
    keep: 'Keep the writer’s meaning and intent; wording and structure may change freely.',
    shown: 'Suggest a full rewrite of this focused passage if it helps.',
  },
};

export type CraftsmansTableR1Props = {
  /** Conversation-first step 5: shown inside Passage Focus as its change-by-change mode.
   *  Keeps the safeguard line, the per-change choices, Write here, Save and Apply;
   *  hides the view and notation toggles, Suggest/Discuss (Focus has them) and Compose. */
  compact?: boolean;
  /** How much MAIA may change in one suggestion (1 keeps the writer's words). */
  editLatitude?: 1 | 2 | 3 | 4 | 5;
  onEditLatitude?: (value: 1 | 2 | 3 | 4 | 5) => void;
  sections: readonly RebuildSection[];
  bodyOf: (sectionId: string) => string;
  held: CraftHeldPassage | null;
  thread: RebuildEditorialThread | null;
  version: RebuildEditorialVersion | null;
  busy: boolean;
  onSend: (text?: string, options?: CraftSendOptions) => void;
  onSaveMember: (draft: MemberRevisionDraft) => Promise<boolean>;
  onSaveWorking?: (draft: CraftWorkingSaveDraft) => Promise<boolean>;
  onApply: () => void;
  appliedVersionId: string | null;
  onUndo?: () => void;
  /** The exact writer-owned working state, before Save or Apply. */
  onWorkingTextChange?: (text: string) => void;
  focusTools?: ReactNode;
  /** The next editorial gesture stays separate from Save and Apply. */
  nextFocus?: {
    nextLabel: string | null;
    onContinue: () => boolean;
    onChoose: () => void;
    onAskMaia: () => void;
  };
  restoreSnapshot?: CraftTableSnapshot | null;
  onConnect?: (port: CraftTablePort | null) => void;
  onReceipt?: (receipt: CraftCanvasReceipt) => void;
};

function editKind(edit: CraftWorkingEdit): 'Insert' | 'Delete' | 'Replace' {
  if (edit.from && edit.to) return 'Replace';
  if (edit.from) return 'Delete';
  return 'Insert';
}

function decisionFor(
  decisions: ReadonlyMap<number, CraftDecision>,
  id: number,
): CraftDecision {
  return decisions.get(id) ?? { mode: 'original' };
}

function visibleBlockText(text: string): string {
  const trimmed = text.trim();
  const wrapped = /^(\*|_)([\s\S]+)\1$/.exec(trimmed);
  return wrapped ? wrapped[2]!.trim() : trimmed;
}

function CraftContextBlocks({ text = '', blocks: suppliedBlocks, muted = false }: { text?: string; blocks?: readonly WriteBlock[]; muted?: boolean }) {
  if (!text.trim() && !suppliedBlocks?.length) return null;
  const blocks = suppliedBlocks ?? typesetProseBlocks(text);
  return (
    <div className={muted ? 'p4r1-craft-r1-context p4r1-craft-r1-context-muted' : 'p4r1-craft-r1-context'}>
      {blocks.map((block, index) => {
        const shown = visibleBlockText(block.text);
        if (!shown) return null;
        if (block.kind === 'epigraph') {
          return <blockquote key={index}>{shown}</blockquote>;
        }
        if (block.kind === 'subhead') {
          return <h4 key={index}>{shown}</h4>;
        }
        if (block.kind === 'list') {
          return (
            <div key={index} className="p4r1-craft-r1-list">
              {shown.split('\n').filter(Boolean).map((line, lineIndex) => <p key={lineIndex}>{line}</p>)}
            </div>
          );
        }
        return <p key={index}>{shown}</p>;
      })}
    </div>
  );
}

function CraftTypography({ text, breaks, offset = 0 }: { text: string; breaks: readonly CraftProseBreak[]; offset?: number }) {
  return <>{craftTypographyChunks(text, breaks, offset).map((chunk, index) =>
    chunk.paragraphBreak
      ? <span key={index} className="p4r1-craft-r1-paragraph-break" data-craft-paragraph-break aria-hidden="true">{chunk.text}</span>
      : <span key={index}>{chunk.text}</span>
  )}</>;
}

function compactRationale(text: string | null | undefined): string | null {
  const clean = text?.replace(/\s+/g, ' ').trim() ?? '';
  if (!clean) return null;
  return clean.length <= 360 ? clean : clean.slice(0, 357).trimEnd() + '…';
}

export default function CraftsmansTableR1(props: CraftsmansTableR1Props) {
  const [view, setView] = useState<'markup' | 'preview'>('markup');
  const [notation, setNotation] = useState<'guided' | 'professional'>('guided');
  const [decisions, setDecisions] = useState<ReadonlyMap<number, CraftDecision>>(new Map());
  // Incoming alternatives and the candidate being shaped have separate identity.
  // A new model reply must never reinterpret old decisions against new edit IDs.
  const [candidateVersion, setCandidateVersion] = useState(props.version);
  const [writerHasActed, setWriterHasActed] = useState(false);
  const [manualText, setManualText] = useState<string | null>(null);
  const [manualFromVersionId, setManualFromVersionId] = useState<string | null>(null);
  const [directDraft, setDirectDraft] = useState('');
  const [directEditing, setDirectEditing] = useState(false);
  const [activeEditId, setActiveEditId] = useState<number | null>(null);
  const [customEditId, setCustomEditId] = useState<number | null>(null);
  const [customDraft, setCustomDraft] = useState('');
  const [saving, setSaving] = useState(false);
  // A ref closes the same-event-loop double-click gap before React renders busy.
  // It is local UI protection; the server still requires idempotent custody.
  const savingInFlight = useRef(false);
  const [nextFocusOpen, setNextFocusOpen] = useState(false);
  const nextFocusId = useId();
  const [localMessage, setLocalMessage] = useState<string | null>(null);
  const [kept, setKept] = useState<readonly CraftKeptSpan[]>([]);
  const locusRef = useRef<HTMLSpanElement | null>(null);
  const editControlsRef = useRef<HTMLDivElement | null>(null);
  const editTriggerRef = useRef<HTMLElement | null>(null);
  const editControlsId = useId();
  const [editRevealRequest, setEditRevealRequest] = useState(0);

  // Opening a mark reveals choices. It never chooses, saves, or applies wording.
  // Increment even for the same mark: the writer may have scrolled away since
  // opening it, and a second click must not become an invisible React no-op.
  const openEditControls = (id: number, trigger: HTMLElement) => {
    editTriggerRef.current = trigger;
    setActiveEditId(id);
    setEditRevealRequest(value => value + 1);
  };
  const closeEditControls = () => {
    setActiveEditId(null);
    editTriggerRef.current?.focus({ preventScroll: true });
  };

  useLayoutEffect(() => {
    const controls = editControlsRef.current;
    const scroll = controls?.closest<HTMLElement>('.p4r1-craft-r1-scroll');
    if (!controls || !scroll || activeEditId === null || view !== 'markup') return;
    const bounds = scroll.getBoundingClientRect();
    const panel = controls.getBoundingClientRect();
    const footer = scroll.closest('[data-craftsmans-table-r1]')
      ?.querySelector('.p4r1-craft-r1-footer')?.getBoundingClientRect();
    const top = Math.max(0, bounds.top) + 12;
    const bottom = Math.min(window.innerHeight, bounds.bottom,
      footer && footer.top > top ? footer.top : bounds.bottom) - 12;
    if (bottom > top) {
      const delta = panel.height > bottom - top || panel.top < top
        ? panel.top - top
        : panel.bottom > bottom ? panel.bottom - bottom : 0;
      if (delta !== 0) {
        // Scroll only the manuscript pane, never the outer page or MAIA.
        const previous = scroll.style.scrollBehavior;
        scroll.style.scrollBehavior = 'auto';
        scroll.scrollTop += delta;
        scroll.style.scrollBehavior = previous;
      }
    }
    if (customEditId === null) controls.focus({ preventScroll: true });
  }, [activeEditId, editRevealRequest, view, customEditId]);

  const applied = Boolean(
    props.version?.author === 'member'
    && props.appliedVersionId === props.version.id,
  );
  /* ⛔ Undo is offered only when the server offers it for this conversation's edit (founder 2026-12-03; review the
     same day found this, not the option card, is the control the product shows). Pressing it otherwise did nothing. */
  const undoOffered = applied && Boolean(props.onUndo)
    && props.thread?.application?.undone === false && props.thread.application.canUndo === true;
  // Applied copy is located against current text; its editorial baseline stays frozen.
  const original = applied ? props.thread?.locusText ?? props.held?.text ?? '' : props.held?.text ?? '';
  const focusKey = props.held ? craftTargetKey({ sectionId: props.held.draftSectionId, ...props.held }) : '';
  const [stateFocusKey, setStateFocusKey] = useState(focusKey);
  const announce = (receipt: CraftCanvasReceipt): CraftCanvasReceipt => {
    setLocalMessage(receipt.message);
    props.onReceipt?.(receipt);
    return receipt;
  };
  const proposal = candidateVersion?.wording ?? original;
  const proposalEdits = useMemo(
    () => craftWorkingEdits(original, proposal),
    [original, proposal],
  );

  useEffect(() => {
    setCandidateVersion(props.version);
    setWriterHasActed(false);
    setDecisions(initialCraftDecisions(
      craftWorkingEdits(original, props.version?.wording ?? original),
      props.version?.author ?? null,
    ));
    setManualText(null);
    setManualFromVersionId(null);
    setDirectDraft('');
    setDirectEditing(false);
    setActiveEditId(null);
    setCustomEditId(null);
    setCustomDraft('');
    setLocalMessage(null);
    setNextFocusOpen(false);
    // Current deployed saved-version schema carries wording, not kept marks.
    // Never imply transient annotations were recovered from durable storage.
    setKept([]);
    setStateFocusKey(focusKey);
    // Only an explicitly carried in-memory snapshot from the current verified
    // Work controller may be considered. Legacy sessionStorage is keyed solely
    // by thread ID and cannot prove member/account ownership or revocation.
    // Do not silently resurrect an unverified draft across account switches.
    const restored = props.restoreSnapshot;
    if (restored?.key === focusKey && restored.original === original) {
      setCandidateVersion(restored.candidateVersion);
      setWriterHasActed(restored.writerHasActed);
      setDecisions(new Map(restored.decisions));
      setManualText(restored.manualText);
      setManualFromVersionId(restored.manualFromVersionId);
      setDirectDraft(restored.directDraft);
      setDirectEditing(restored.directEditing);
      setActiveEditId(restored.activeEditId);
      setCustomEditId(restored.customEditId);
      setCustomDraft(restored.customDraft);
      setView(restored.view);
      setNotation(restored.notation);
      setKept(restored.kept);
    }
  }, [
    props.held?.draftSectionId,
    props.held?.start,
    props.held?.end,
    original,
    props.restoreSnapshot,
  ]);

  /* An arriving version is an alternative until the writer chooses it. A Save
     acknowledgement may change version identity only for identical working text. */
  useEffect(() => {
    // The focus-restoration effect above owns this render. An incoming thread
    // version must not reset its restored choices using the previous focus's
    // render-time writerHasActed value.
    if (props.restoreSnapshot?.key === focusKey
      && props.restoreSnapshot.original === original
      && props.restoreSnapshot.writerHasActed && !writerHasActed) return;
    if (props.version?.id === candidateVersion?.id
      && props.version?.wording === candidateVersion?.wording) return;
    const heldCopy = manualText ?? composeCraftWorkingCopy(original, proposalEdits, decisions);
    const savedSameCopy = props.version?.author === 'member'
      && props.version.wording === heldCopy
      && !directEditing && customEditId === null;
    if (!savedSameCopy && (writerHasActed || manualText !== null || directEditing || customEditId !== null)) return;

    setCandidateVersion(props.version);
    if (props.version?.author === 'member') setKept([]);
    setDecisions(initialCraftDecisions(
      craftWorkingEdits(original, props.version?.wording ?? original),
      props.version?.author ?? null,
    ));
    if (savedSameCopy) {
      setManualText(null);
      setManualFromVersionId(null);
    }
    setActiveEditId(null);
    setCustomEditId(null);
    setCustomDraft('');
  }, [props.version?.id, props.version?.author, props.version?.wording]);

  const selectedProposalText = useMemo(
    () => composeCraftWorkingCopy(original, proposalEdits, decisions),
    [original, proposalEdits, decisions],
  );

  const workingText = directEditing ? directDraft : manualText ?? selectedProposalText;
  const displayText = manualText ?? proposal;
  const displaySegments = useMemo(
    () => editorialSegments(original, displayText),
    [original, displayText],
  );
  const displayEdits = useMemo(
    () => craftWorkingEdits(original, displayText),
    [original, displayText],
  );
  const displayDecisions = useMemo(
    () => manualText !== null
      ? initialCraftDecisions(displayEdits, 'member')
      : decisions,
    [manualText, displayEdits, decisions],
  );

  const proposalChosenCount = useMemo(
    () => decisionCount(proposalEdits, decisions),
    [proposalEdits, decisions],
  );
  const hasWriterChange = workingText !== original;
  const liveBody = props.held ? props.bodyOf(props.held.draftSectionId) : '';
  const canonicalAligned = Boolean(stateFocusKey === focusKey && props.held
    && props.held.start >= 0 && props.held.end >= props.held.start
    && props.held.end <= Array.from(liveBody).length
    && Array.from(liveBody).slice(props.held.start, props.held.end).join('') === (applied ? props.held.text : original)
    && (!props.thread || (props.thread.targetSectionId === props.held.draftSectionId
      && props.thread.locusText === original)));
  const pendingComposition = directEditing || customEditId !== null;
  // Legacy save persists wording only; per-word settled marks are session-only.
  // Kept ("Stet") marks are session-only and are never sent to the server: the
  // working text already reflects them, so they must not count as an unsaved
  // change. Counting them blocked Save (the server refuses settled choices) and,
  // through it, Apply.
  const savedWorking = !pendingComposition && candidateVersion?.author === 'member' && candidateVersion.wording === workingText;
  const canSave = !applied && canonicalAligned && Boolean(props.onSaveWorking || (props.thread && candidateVersion)) && hasWriterChange && !savedWorking && !pendingComposition && !props.busy && !saving;
  const canApply = !applied && savedWorking && candidateVersion?.id === props.version?.id && canonicalAligned && Boolean(props.thread && props.version) && !pendingComposition && !props.busy && !saving
    && props.version?.author === 'member' && props.version.wording === workingText;

  useEffect(() => {
    // Do not publish the previous passage's draft under the new focus identity.
    if (stateFocusKey === focusKey) props.onWorkingTextChange?.(workingText);
  }, [workingText, stateFocusKey, focusKey, props.onWorkingTextChange]);

  useEffect(() => {
    if (!props.held || !locusRef.current) return;
    const frame = window.requestAnimationFrame(() => {
      locusRef.current?.scrollIntoView({ block: 'center', behavior: 'auto' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [props.held?.draftSectionId, props.held?.start, props.held?.end]);

  const keepOriginal = (word: string, action: 'keep' | 'restore' = 'keep'): CraftCanvasReceipt => {
    if (applied || !canonicalAligned || props.busy || saving || customEditId !== null) return announce({ ok: false,
      message: 'Finish the current wording action before settling this choice. Nothing was applied.' });
    const span = locateUniquePresentationPassage(original, word);
    if (!span) return announce({ ok: false, message: 'Select the exact original words to keep; this reference is not unique. Nothing changed.' });
    const currentEdits = craftWorkingEdits(original, workingText);
    const overlaps = currentEdits.filter(e => e.start < span.end && e.end > span.start);
    if (overlaps.some(e => e.start < span.start || e.end > span.end || e.protectedSpan)) return announce({ ok: false,
      message: 'Those words are part of a larger draft change. Choose that marked change before settling it.' });
    const nextDecisions = new Map(initialCraftDecisions(currentEdits, 'member'));
    overlaps.forEach(e => nextDecisions.set(e.id, { mode: 'original' }));
    const text = Array.from(original).slice(span.start, span.end).join('');
    const settled = { ...span, text };
    setWriterHasActed(true);
    const restoredText = composeCraftWorkingCopy(original, currentEdits, nextDecisions);
    setManualText(restoredText);
    setManualFromVersionId(candidateVersion?.id ?? null);
    setDirectEditing(false);
    setActiveEditId(null);
    setKept(current => [...current.filter(k => k.start !== span.start || k.end !== span.end), settled]);
    return announce({ ok: true, settled, message: action === 'restore'
      ? restoredText !== workingText
        ? `“${text}” restored in your working copy and kept for this pass. Not applied to the manuscript.`
        : `“${text}” is already in your working copy; kept for this pass. Manuscript unchanged.`
      : `“${text}” kept for this pass. Manuscript unchanged.` });
  };

  const replaceWorking = (from: string, to: string): CraftCanvasReceipt => {
    if (applied || !canonicalAligned || props.busy || saving || customEditId !== null) return announce({ ok: false,
      message: 'Finish the current wording action first. Nothing changed.' });
    const first = workingText.indexOf(from);
    if (!from || first < 0 || workingText.indexOf(from, first + 1) >= 0) return announce({ ok: false,
      message: 'That wording is missing or occurs more than once. Select the exact place first.' });
    if (kept.some(k => from.includes(k.text))) return announce({ ok: false,
      message: 'That choice is settled for this pass. Reopen it on the table before changing it.' });
    setWriterHasActed(true);
    setManualText(workingText.slice(0, first) + to + workingText.slice(first + from.length));
    setDirectEditing(false);
    setActiveEditId(null);
    return announce({ ok: true, message: 'Working copy updated. Not applied to the manuscript.' });
  };

  useEffect(() => {
    if (!props.onConnect) return;
    if (stateFocusKey !== focusKey) {
      props.onConnect(null);
      return;
    }
    props.onConnect({
      snapshot: () => props.held ? ({ key: focusKey, candidateVersion, decisions: [...decisions],
        manualText, manualFromVersionId, directDraft, directEditing, customDraft, customEditId,
        writerHasActed, activeEditId, view, notation, kept, workingText, original }) : null,
      keepOriginal,
      replaceWorking,
      setView: next => {
        if (directEditing) { setManualText(directDraft); setDirectEditing(false); }
        setView(next);
        return announce({ ok: true, message: next === 'preview'
          ? 'Preview shows your working copy. Manuscript unchanged.'
          : 'Markup shows proposed and chosen changes. Manuscript unchanged.' });
      },
    });
    return () => props.onConnect?.(null);
  });

  const activeEdit = activeEditId === null
    ? null
    : displayEdits.find((edit) => edit.id === activeEditId) ?? null;

  const applyDisplayDecision = (id: number, decision: CraftDecision) => {
    const edit = displayEdits.find((candidate) => candidate.id === id);
    if (!canonicalAligned || props.busy || !edit || edit.protectedSpan) return;
    if (decision.mode !== 'original' && kept.some(k => k.start < edit.end && k.end > edit.start)) {
      announce({ ok: false, message: 'This choice is settled. Reopen it before revising it.' });
      return;
    }
    setWriterHasActed(true);
    if (decision.mode === 'original') {
      const settled = { start: edit.start, end: edit.end, text: edit.from };
      setKept(current => [...current.filter(k => k.start !== edit.start || k.end !== edit.end), settled]);
      setActiveEditId(null);
      announce({ ok: true, settled, message: edit.from.trim()
        ? `“${edit.from.trim()}” kept for this pass. Manuscript unchanged.`
        : 'Original spacing kept for this pass. Manuscript unchanged.' });
    }
    const next = new Map(manualText === null ? decisions : initialCraftDecisions(displayEdits, 'member'));
    next.set(id, decision);
    if (manualText === null && decision.mode !== 'custom') {
      setDecisions(next);
    } else {
      // A local author-written phrase is now authored working copy, not a
      // rendering substitution into MAIA's independently tokenized proposal.
      setManualText(composeCraftWorkingCopy(original, displayEdits, next));
      setManualFromVersionId(candidateVersion?.id ?? manualFromVersionId);
      setActiveEditId(null);
    }
    if (decision.mode !== 'original') announce({ ok: true, message: 'Working copy updated. Not applied to the manuscript.' });
  };

  const beginCustom = (edit: CraftWorkingEdit) => {
    const current = decisionFor(displayDecisions, edit.id);
    if (!canonicalAligned || props.busy || edit.protectedSpan) return;
    setWriterHasActed(true);
    setCustomEditId(edit.id);
    setCustomDraft(
      current.mode === 'custom'
        ? current.text
        : edit.to || edit.from,
    );
  };

  const commitCustom = (edit: CraftWorkingEdit) => {
    applyDisplayDecision(edit.id, { mode: 'custom', text: customDraft });
    setCustomEditId(null);
    setCustomDraft('');
  };

  const beginDirectComposition = (seed: string, versionId: string | null) => {
    if (applied || props.busy || !canonicalAligned) return;
    setWriterHasActed(true);
    setDirectDraft(seed);
    setDirectEditing(true);
    setManualFromVersionId(versionId);
    setView('preview');
    setLocalMessage(null);
  };

  const commitDirectComposition = () => {
    setManualText(directDraft);
    setDirectEditing(false);
    setActiveEditId(null);
    announce({ ok: true, message: 'Working copy updated. Not applied to the manuscript.' });
  };

  const saveWorkingVersion = async () => {
    if (
      !props.held
      || (!props.onSaveWorking && (!props.thread || !candidateVersion))
      || !canSave || savingInFlight.current
    ) return;
    savingInFlight.current = true;
    setSaving(true);
    setLocalMessage(null);
    try {
      const ok = props.onSaveWorking ? await props.onSaveWorking({
        held: { ...props.held }, threadId: props.thread?.threadId ?? null,
        supersedes: candidateVersion?.id ?? null, text: workingText, kept: [],
      }) : await props.onSaveMember({
        threadId: props.thread!.threadId,
        sectionId: props.held.draftSectionId,
        supersedes: candidateVersion!.id,
        text: workingText,
        purpose: 'Writer-shaped Craft version',
      });
      announce({ ok, message: ok
        ? (kept.length > 0
          ? 'Your working version is saved. Not applied to the manuscript. Your kept marks stay marked in this session; the saved version holds your wording.'
          : 'Your working version is saved. Not applied to the manuscript.')
        : 'Your save could not be confirmed. Your wording and choices remain here.' });
    } catch {
      // A rejected connection or uncertain acknowledgment is not a saved version.
      // Hold the author's in-memory wording; never retry, Apply, or discard.
      announce({ ok: false,
        message: 'Your save could not be confirmed. Your wording and choices remain here.' });
    } finally {
      savingInFlight.current = false;
      setSaving(false);
    }
  };

  const askAbout = (
    edit: CraftWorkingEdit,
    kind: 'another' | 'why' | 'teach',
  ) => {
    const subject = !edit.from
      ? `the insertion "${edit.to.trim()}"`
      : !edit.to
        ? `the deletion "${edit.from.trim()}"`
        : `the change from "${edit.from.trim()}" to "${edit.to.trim()}"`;

    if (kind === 'another') {
      // Step 5: only the writer's words are stored; the instruction is server-owned.
      props.onSend(passageActQuestion('change-another', subject), {
        proposalPolicy: 'allow',
        proposalRequested: true,
        passageAct: 'change-another',
      });
      return;
    }
    if (kind === 'why') {
      props.onSend(passageActQuestion('change-why', subject), {
        proposalPolicy: 'reply_only',
        passageAct: 'change-why',
      });
      return;
    }
    // F1: the writer's turn is the button's words only; the teaching shape is
    // server-owned and MAIA already sees the change in this conversation.
    props.onSend(teachingQuestion('change', subject), {
      proposalPolicy: 'reply_only',
      teachingAnchor: 'change',
    });
  };

  const insertionIndex = useMemo(() => {
    const first = new Map<number, number>();
    displaySegments.forEach((segment, index) => {
      if (segment.kind === 'ins' && segment.editId !== null && !first.has(segment.editId)) {
        first.set(segment.editId, index);
      }
    });
    return first;
  }, [displaySegments]);

  const firstChangeIndex = useMemo(() => {
    const first = new Map<number, number>();
    displaySegments.forEach((segment, index) => {
      if (segment.kind !== 'same' && segment.editId !== null && !first.has(segment.editId)) {
        first.set(segment.editId, index);
      }
    });
    return first;
  }, [displaySegments]);



  const newerMaiaAlternative = Boolean(
    (writerHasActed || manualText !== null)
    && props.version?.author === 'maia'
    && props.version.id !== (manualFromVersionId ?? candidateVersion?.id)
    && props.version.wording !== workingText,
  );

  return (
    <section className="p4r1-craft-r1" data-craftsmans-table-r1>
      {props.compact ? (
        <header className="p4r1-craft-r1-bar is-compact">
          <small>Bracket: focused passage. Red strikeouts and blue inserts: proposed edits. Apply remains your choice.</small>
        </header>
      ) : (
      <header className="p4r1-craft-r1-bar">
        <div>
          <span className="p4r1-eyebrow">Write · Craftsman's Table</span>
          <strong>The writing is the workbench.</strong>
          <small>Bracket: focused passage. Red strikeouts and blue inserts: proposed edits. Apply remains your choice.</small>
        </div>
        <div className="p4r1-craft-r1-controls">
          <div className="p4r1-craft-r1-view" role="group" aria-label="Craft view">
            <button type="button" aria-pressed={view === 'markup'} onClick={() => {
              if (directEditing) {
                setManualText(directDraft);
                setDirectEditing(false);
                setActiveEditId(null);
              }
              setView('markup');
            }}>Markup</button>
            <button type="button" aria-pressed={view === 'preview'} onClick={() => setView('preview')}>Preview</button>
          </div>
          <details className="p4r1-craft-r1-notation">
            <summary>{notation === 'professional' ? 'Pro marks' : 'Marks'}</summary>
            <div>
              <button type="button" aria-pressed={notation === 'guided'} onClick={() => setNotation('guided')}>Guided</button>
              <button type="button" aria-pressed={notation === 'professional'} onClick={() => setNotation('professional')}>Professional</button>
            </div>
          </details>
        </div>
      </header>
      )}
      {props.focusTools}
      {kept.length > 0 ? <div className="p4r1-craft-kept" data-craft-settled-choices>
        {kept.map(k => <span key={`${k.start}:${k.end}`}>Kept: {k.text.trim() || 'spacing'}
          <button type="button" onClick={() => {
            setKept(current => current.filter(x => x !== k));
            announce({ ok: true, reopened: k, message: 'Choice reopened for this pass. No wording changed.' });
          }}>Reopen</button>
        </span>)}
      </div> : null}
      {kept.length > 0 && !props.onSaveWorking ? (
        <p role="status" className="p4r1-craft-r1-kept-notice">
          Kept marks are for this open session only. Save my version saves your wording,
          not the individual mark history.
        </p>
      ) : null}
      {!applied && hasWriterChange && !props.onSaveWorking && (!props.thread || !candidateVersion) ? (
        <p role="status" className="p4r1-craft-r1-warning" data-craft-author-first-save-unavailable>
          Saving a new, author-first working version is not connected yet. These words exist only in this open workbench;
          they have not been saved or applied. You can continue editing here, but leaving may discard them.
        </p>
      ) : null}

      <div className="p4r1-craft-r1-scroll">
        <article className="p4r1-craft-r1-page">
          {props.sections.map((section) => {
            const body = props.bodyOf(section.draftSectionId);
            const active = props.held?.draftSectionId === section.draftSectionId;
            const Heading = section.headingDepth === 1 ? 'h1' : section.headingDepth === 2 ? 'h2' : 'h3';

            if (!active || !props.held) {
              return (
                <section key={section.draftSectionId} className="p4r1-craft-r1-section p4r1-craft-r1-context-section" data-craft-section-id={section.draftSectionId}>
                  {section.heading?.trim() ? <Heading>{section.heading.trim()}</Heading> : null}
                  <CraftContextBlocks text={body} muted />
                </section>
              );
            }

            const points = Array.from(body);
            const exact = points.slice(props.held.start, props.held.end).join('');
            const authoritative = exact === props.held.text;
            const activeContext = splitActiveParagraph(body, props.held.start, props.held.end);
            const openEdits = applied ? [] : displayEdits.filter(edit => !kept.some(k => k.start === edit.start && k.end === edit.end && k.text === edit.from));
            const marginRationale = manualText === null && openEdits.length ? compactRationale(candidateVersion?.rationale) : null;
            const hasMargin = Boolean(marginRationale || (view === 'markup' && activeEdit));
            const previewBreaks = workingText === original
              ? activeContext.breaks : craftProseBreaks(craftProseBlocks(workingText));
            let sourceOffset = 0;

            return (
              <section
                key={section.draftSectionId}
                className="p4r1-craft-r1-section"
                data-craft-active-section
                data-craft-section-id={section.draftSectionId}
              >
                {section.heading?.trim() ? <Heading>{section.heading.trim()}</Heading> : null}
                <CraftContextBlocks blocks={activeContext.leadingBlocks} muted />
                <div className="p4r1-craft-r1-workrow" data-editorial-margin={hasMargin ? 'true' : 'false'}>
                  <div className="p4r1-craft-r1-worktext">
                    <div className="p4r1-craft-r1-active-paragraph" data-craft-focus-bracket data-prose-reflow={activeContext.reflow ? 'true' : 'false'}>
                      {activeContext.prefix}
                      <span
                        ref={locusRef}
                        className="p4r1-craft-r1-locus"
                        data-craft-authoritative={authoritative ? 'true' : 'false'}
                      >
                        {directEditing ? (
                          <textarea
                            className="p4r1-craft-r1-direct"
                            value={directDraft}
                            autoFocus
                            rows={Math.max(4, Math.min(14, directDraft.split('\n').length + 2))}
                            aria-label="Edit your working passage"
                            onChange={(event) => setDirectDraft(event.target.value)}
                          />
                        ) : view === 'preview' || applied ? (
                          <span className="p4r1-craft-r1-preview"><CraftTypography text={authoritative ? workingText : exact} breaks={authoritative ? previewBreaks : activeContext.breaks} /></span>
                        ) : authoritative && displaySegments.length > 0 && displayText !== original ? (
                          displaySegments.map((segment, index) => {
                            const offset = sourceOffset;
                            if (segment.kind !== 'ins') sourceOffset += Array.from(segment.text).length;
                            const typeset = <CraftTypography text={segment.text} breaks={activeContext.breaks} offset={offset} />;
                            if (segment.kind === 'same') return <span key={index}>{typeset}</span>;
                            if (segment.editId === null) return <span key={index}>{typeset}</span>;

                            const decision = decisionFor(displayDecisions, segment.editId);
                            const chosen = decision.mode !== 'original';
                            const edit = displayEdits.find((candidate) => candidate.id === segment.editId) ?? null;
                            const settled = edit && kept.some(k => k.start === edit.start && k.end === edit.end && k.text === edit.from);
                            if (settled) return segment.kind === 'del'
                              ? <span key={index} data-craft-settled title="Kept for this pass">{typeset}</span>
                              : null;
                            const proof = edit ? professionalMarkFor(edit, displayEdits, decision) : null;
                            const proofMark = notation === 'professional'
                              && proof
                              && firstChangeIndex.get(segment.editId) === index
                              ? <sup className="p4r1-craft-r1-proofmark" title={proof.label}>{proof.symbol}</sup>
                              : null;
                            const common = {
                              'data-edit-id': segment.editId,
                              'data-selected': chosen ? 'true' : undefined,
                              'data-decision': decision.mode,
                              role: 'button',
                              tabIndex: 0,
                              'aria-expanded': activeEditId === segment.editId,
                              'aria-controls': editControlsId,
                              'aria-label': `Change ${segment.editId} · ${segment.kind === 'del' ? 'deletion' : 'insertion'}: ${segment.text.trim() || 'spacing'}. Open edit options`,
                              onClick: (event: ReactMouseEvent<HTMLElement>) => openEditControls(segment.editId!, event.currentTarget),
                              onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => {
                                if (event.key !== 'Enter' && event.key !== ' ') return;
                                event.preventDefault();
                                openEditControls(segment.editId!, event.currentTarget);
                              },
                              title: `Change ${segment.editId} · click to work with this mark`,
                            };

                            if (segment.kind === 'del') {
                              const customWithoutInsertion = decision.mode === 'custom'
                                && edit
                                && !edit.to
                                && decision.text;
                              return (
                                <span key={index} className="p4r1-craft-r1-mark-unit">
                                  {proofMark}
                                  <del {...common}>{typeset}</del>
                                  {customWithoutInsertion ? (
                                    <ins {...common} className="p4r1-craft-r1-custom"><CraftTypography text={decision.text} breaks={craftInsertedBreaks(decision.text)} /></ins>
                                  ) : null}
                                </span>
                              );
                            }

                            const displayed = decision.mode === 'custom'
                              ? insertionIndex.get(segment.editId) === index
                                ? decision.text
                                : ''
                              : segment.text;
                            return displayed ? (
                              <span key={index} className="p4r1-craft-r1-mark-unit">
                                {proofMark}
                                <ins {...common}><CraftTypography text={displayed} breaks={craftInsertedBreaks(displayed)} /></ins>
                              </span>
                            ) : proofMark ? <span key={index}>{proofMark}</span> : null;
                          })
                        ) : (
                          <span className="p4r1-craft-r1-held"><CraftTypography text={exact} breaks={activeContext.breaks} /></span>
                        )}
                      </span>
                      {activeContext.suffix}
                    </div>

                    {directEditing ? (
                      <div className="p4r1-craft-r1-direct-actions">
                        <button type="button" onClick={commitDirectComposition}>Use this as my working copy</button>
                        <button type="button" onClick={() => {
                          setDirectEditing(false);
                          setDirectDraft('');
                        }}>Cancel</button>
                      </div>
                    ) : null}

                    {!directEditing && !(view === 'markup' && activeEdit) ? (
                      <div className="p4r1-craft-r1-focus-actions" data-craft-focus-actions>
                        <span>{applied ? (undoOffered ? 'Applied to the manuscript. Undo is available below.' : 'Applied to the manuscript.') : props.busy ? 'Working with this passage…' : openEdits.length
                          ? 'Edit marks show proposed or chosen wording. Nothing is applied.'
                          : hasWriterChange ? 'Your working copy. Not applied to the manuscript.'
                          : 'Passage selected · no proposed edits yet.'}</span>
                        {props.onEditLatitude && props.editLatitude ? (
                          <label className="p4r1-craft-r1-strength" data-craft-edit-strength>
                            <span>How much may MAIA change?</span>
                            <select
                              value={props.editLatitude}
                              disabled={props.busy}
                              onChange={(event) => props.onEditLatitude?.(Number(event.target.value) as 1 | 2 | 3 | 4 | 5)}
                            >
                              {STRENGTH_CHOICES.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
                            </select>
                          </label>
                        ) : null}
                        <div role="group" aria-label="Work with the focused passage">
                          {props.compact ? null : (<>
                          <button type="button" disabled={props.busy || !canonicalAligned} onClick={() => {
                            const ask = SUGGEST_ASK[props.editLatitude ?? 1];
                            props.onSend([
                              'Use our carried conversation and the writer-owned current working copy.',
                              ask.ask,
                              `${ask.keep} Explain the move briefly. Do not apply anything.`,
                            ].join('\n'), { proposalPolicy: 'require', proposalRequested: true, displayText: ask.shown });
                          }}>Suggest an edit</button>
                          <button type="button" disabled={props.busy || !canonicalAligned} onClick={() => props.onSend(
                            'Discuss this exact focused passage in light of our conversation. What is it doing, and what is the most useful question to consider? Do not draft or change any wording.',
                            { proposalPolicy: 'reply_only', displayText: 'Discuss this focused passage without changing the wording.' },
                          )}>Discuss</button>
                          </>)}
                          <button type="button" disabled={applied || props.busy || !canonicalAligned} onClick={() => beginDirectComposition(workingText, candidateVersion?.id ?? null)}>Write here</button>
                        </div>
                      </div>
                    ) : null}

                    {!authoritative ? (
                      <p className="p4r1-craft-r1-warning" role="status">
                        This passage changed after Craft opened. Re-anchor before making wording decisions.
                      </p>
                    ) : null}
                  </div>

                  {hasMargin ? <aside className="p4r1-craft-r1-margin" aria-label="Editorial margin">
                    {view === 'markup' && activeEdit ? (
                      <div className="p4r1-craft-r1-local" data-craft-local-edit={activeEdit.id}
                        ref={editControlsRef} id={editControlsId} tabIndex={-1}
                        role="group" aria-label={`Edit options for change ${activeEdit.id}`}
                        onKeyDown={event => {
                          if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeEditControls(); }
                        }}
                      >
                        <div>
                          <button type="button" className="p4r1-craft-r1-local-close"
                            aria-label="Close edit options" onClick={closeEditControls}>Close</button>
                          <span>
                            Change {activeEdit.id} · {editKind(activeEdit)}
                            {notation === 'professional'
                              ? ` · ${professionalMarkFor(activeEdit, displayEdits, decisionFor(displayDecisions, activeEdit.id)).symbol}`
                              : ''}
                          </span>
                          <p>
                            {activeEdit.from ? <del>{activeEdit.from.trim()}</del> : null}
                            {activeEdit.from && activeEdit.to ? <span aria-hidden="true"> → </span> : null}
                            {activeEdit.to ? <ins>{activeEdit.to.trim()}</ins> : null}
                          </p>
                        </div>

                        {customEditId === activeEdit.id ? (
                          <div className="p4r1-craft-r1-own-wording">
                            <label>
                              <span>Your wording</span>
                              <textarea
                                value={customDraft}
                                autoFocus
                                rows={3}
                                onChange={(event) => setCustomDraft(event.target.value)}
                                aria-label="Write your wording for this edit"
                              />
                            </label>
                            <div>
                              <button type="button" onClick={() => commitCustom(activeEdit)}>Use my wording</button>
                              <button type="button" onClick={() => {
                                setCustomEditId(null);
                                setCustomDraft('');
                              }}>Cancel</button>
                            </div>
                          </div>
                        ) : (
                          <div>
                            <button
                              type="button"
                              aria-pressed={decisionFor(displayDecisions, activeEdit.id).mode === 'proposal'}
                              onClick={() => applyDisplayDecision(activeEdit.id, { mode: 'proposal' })}
                            >
                              Use this
                            </button>
                            <button
                              type="button"
                              aria-pressed={decisionFor(displayDecisions, activeEdit.id).mode === 'original'}
                              onClick={() => applyDisplayDecision(activeEdit.id, { mode: 'original' })}
                            >
                              {notation === 'professional' ? 'Stet · Keep mine' : 'Keep mine'}
                            </button>
                            <button
                              type="button"
                              aria-pressed={decisionFor(displayDecisions, activeEdit.id).mode === 'custom'}
                              onClick={() => beginCustom(activeEdit)}
                            >
                              Write it
                            </button>
                            <button type="button" disabled={props.busy} onClick={() => askAbout(activeEdit, 'another')}>Another way</button>
                            <button type="button" disabled={props.busy} onClick={() => askAbout(activeEdit, 'why')}>Why?</button>
                            <button type="button" disabled={props.busy} onClick={() => askAbout(activeEdit, 'teach')}>Teach me</button>
                          </div>
                        )}
                      </div>
                    ) : null}
                    {marginRationale ? (
                      <div className="p4r1-craft-r1-margin-note">
                        <span>{candidateVersion?.author === 'maia' ? 'MAIA · craft note' : 'Working version'}</span>
                        <p>{marginRationale}</p>
                      </div>
                    ) : null}

                  </aside> : null}
                </div>
                <CraftContextBlocks blocks={activeContext.trailingBlocks} muted />
              </section>
            );
          })}
        </article>
      </div>

      {props.held || undoOffered ? (
        <footer className="p4r1-craft-r1-footer">
          <span>
            {applied
              ? 'Applied to the manuscript. Your saved version is retained.'
              : pendingComposition
              ? 'Editing a local draft. Not applied to the manuscript.'
              : savedWorking
              ? 'Your working version is saved. Not applied to the manuscript.'
              : manualText !== null
              ? 'You are shaping your own working copy. Not applied to the manuscript.'
              : proposalChosenCount === 0
                ? 'Your original is still the working version.'
                : `${proposalChosenCount} MAIA move${proposalChosenCount === 1 ? '' : 's'} are in your working version.`}
            {newerMaiaAlternative ? ' MAIA has also offered a newer alternative; your wording has not been replaced.' : ''}
          </span>
          <div className="p4r1-craft-r1-footer-actions">
            <details className="p4r1-craft-r1-compose-menu" hidden={applied || props.compact}>
              <summary>Compose</summary>
              <div>
                <button type="button" onClick={() => beginDirectComposition(original, props.version?.id ?? null)}>
                  Write from mine
                </button>
                <button type="button" onClick={() => beginDirectComposition(workingText, props.version?.id ?? null)}>
                  Edit current hybrid
                </button>
                {props.version?.author === 'maia' && props.version.wording !== original ? (
                  <button type="button" onClick={() => beginDirectComposition(props.version!.wording, props.version?.id ?? null)}>
                    Start from MAIA
                  </button>
                ) : null}
              </div>
            </details>
            {!applied && hasWriterChange ? (
              <button type="button" disabled={!canSave} onClick={() => void saveWorkingVersion()}>
                {saving ? 'Saving…' : 'Save my version'}
              </button>
            ) : null}
            {props.version?.author === 'member' && !applied ? (
              <button type="button" className="p4r1-craft-r1-primary" disabled={!canApply} onClick={() => { if (canApply) props.onApply(); }}>
                Apply my version
              </button>
            ) : null}
            {undoOffered ? (
              <button type="button" disabled={props.busy} onClick={props.onUndo}>Undo</button>
            ) : null}
            {props.nextFocus ? (
              <div className="p4r1-craft-r1-next" data-craft-next-focus>
                <button type="button" className="p4r1-craft-r1-next-trigger"
                  aria-expanded={nextFocusOpen} aria-controls={nextFocusId}
                  disabled={props.busy || saving}
                  onClick={() => setNextFocusOpen(value => !value)}>
                  Next focus →
                </button>
                {nextFocusOpen ? (
                  <div id={nextFocusId} className="p4r1-craft-r1-next-menu"
                    role="group" aria-label="Choose next focus"
                    onKeyDown={event => {
                      if (event.key === 'Escape') {
                        event.stopPropagation();
                        setNextFocusOpen(false);
                      }
                    }}>
                    <strong>Where shall we work next?</strong>
                    {!applied && !savedWorking && (hasWriterChange || pendingComposition) ? (
                      <p role="status" data-next-focus-draft-notice>
                        Your changes are not saved. Moving may discard this unsaved wording.
                        Save my version before leaving if that option is available.
                      </p>
                    ) : null}
                    {pendingComposition ? (
                      <p role="status">Finish or cancel the wording you are composing before moving.</p>
                    ) : null}
                    <button type="button" disabled={props.busy || saving || pendingComposition || !props.nextFocus.nextLabel}
                      onClick={() => { if (props.nextFocus?.onContinue()) setNextFocusOpen(false); }}>
                      <b>Continue in order</b>
                      <span>{props.nextFocus.nextLabel ? `Next: ${props.nextFocus.nextLabel}` : 'No later passage in this chapter'}</span>
                    </button>
                    <button type="button" disabled={props.busy || saving || pendingComposition}
                      onClick={() => { setNextFocusOpen(false); props.nextFocus?.onChoose(); }}>
                      <b>I'll choose</b>
                      <span>Select words or choose a section and passage yourself</span>
                    </button>
                    <button type="button" disabled={props.busy || saving || pendingComposition}
                      onClick={() => { setNextFocusOpen(false); props.nextFocus?.onAskMaia(); }}>
                      <b>Ask MAIA</b>
                      <span>Ask for one or two exact passages worth considering</span>
                    </button>
                    <small>MAIA suggests. You decide where to work. Nothing is applied by moving.</small>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
          {localMessage ? <small role="status">{localMessage}</small> : null}
        </footer>
      ) : null}
    </section>
  );
}
