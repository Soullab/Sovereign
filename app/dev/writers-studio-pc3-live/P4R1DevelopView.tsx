'use client';

import SessionPostureChoice from '@/app/writers-studio/canvas/SessionPostureChoice';
import { keepRefusalCopy } from '@/lib/writersStudio/keepPosture';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { STUDIO_PLACE_HASH, type StudioPlace } from '@/lib/writersStudio/studioActions';
import { GUIDED_STARTERS, OBSERVATION_STARTERS, placeStarter, type ObservationStarter } from '@/lib/writersStudio/developStarters';
import Link from 'next/link';
import { teachingQuestion } from '@/lib/writersStudio/teachingTurn';
import { usePathname, useSearchParams } from 'next/navigation';
import { Shell, ChevronDown } from '@/app/writers-studio/full-redesign/Shell';
import { STATE_GEOMETRY } from '@/app/writers-studio/full-redesign/tokens';
import { IMAGES } from '@/app/writers-studio/full-redesign/fixtures';
import ObservationDialogue from '@/app/writers-studio/develop/ObservationDialogue';
import WorkConversation from '@/app/writers-studio/canvas/WorkConversation';
import { requestConversationDeparture } from '@/lib/writersStudio/conversationDeparture';
import type { LivingWork } from '@/app/writers-studio/useLivingWorks';
import type { DevelopmentalLens } from '@/lib/manuscript/developmentalReader/contract';
import type { ReadingView } from '@/lib/writersStudio/developPresentation';
import type { ReadingSummary } from '@/lib/writersStudio/developClient';
import type { LiveThemesPayload, LiveGovernedTheme, LiveThemeCandidate } from '@/lib/writersStudio/themes/liveTypes';
import { chapterSpanFor, isConfirmedChapterRoot, type RebuildSection } from '@/lib/writersStudio/rebuild/model';
import type { DevelopPreparation } from '@/lib/writersStudio/developPreparationClient';
import type { WholeManuscriptAttentionMap, AttentionItem } from '@/lib/writersStudio/studio/attentionMap';
import type { WriterUnderstanding, WriterUnderstandingDraft } from '@/lib/writersStudio/writerUnderstanding';
import type { IntellectualLineageOrientation } from '@/lib/writersStudio/intellectualLineageOrientation';
import { requestStructureReading } from '@/lib/writersStudio/reviewClient';
import type {
  ChapterLineageCandidate,
  ChapterLineageScan,
} from '@/lib/writersStudio/intellectualLineageChapter';
import type { DevelopmentalOrientation } from '@/lib/writersStudio/developmentalOrientation';
import { observeTextExtent } from '@/lib/writersStudio/workMaturity';
import { nextMoveOptions, type WriterNextMove } from '@/lib/writersStudio/writerNextMoves';
import { readStudioPresentation, subscribeStudioPresentation, writeStudioPresentation, STUDIO_DEPTHS, STUDIO_DEPTH_LABEL, type StudioDepth } from '@/lib/writersStudio/presentationRequests';
import { lineageProcessForState } from '@/lib/writersStudio/intellectualLineageProcess';
import {
  sourceVerificationOptions,
  verificationStanding,
} from '@/lib/writersStudio/sourceVerification';
import P4R1WriterUnderstanding from './P4R1WriterUnderstanding';
import { DevelopAddToWork } from './DevelopAddToWork';
import { FOCUSED_INTENTS, guidedIntents } from './developStarterSets';
import { PlaceStubNotice } from './PlaceStubNotice';
import { findLongerSibling } from './stubSibling';
import { CoverageLine } from './CoverageLine';
import { DevelopStage, DevelopHoldings, DevelopCompanion, ChapterReadingPane, StageReadingCard, StageReadingInvitation, chapterWordCount, type StageReading, type StageEditorialPass } from './DevelopStage';
import type { StudioAct } from '@/app/writers-studio/canvas/WorkConversation';
import { setReadScope, getReadScope } from '@/lib/writersStudio/readScopeClient';
import { settleDecisionNote } from '@/lib/writersStudio/decisionClient';
import { encodePassageHandoff, PASSAGE_HANDOFF_EVENT, PASSAGE_HANDOFF_KEY } from '@/lib/writersStudio/passageHandoff';
import { decodeStepBack, encodeStepBackReturn, STEP_BACK_KEY, STEP_BACK_RETURN_KEY, stepBackDraft, type StepBack } from '@/lib/writersStudio/stepBack';
import { HANDOFF_REFUSAL_COPY, PLAN_HANDOFF_KEY, PLAN_HANDOFF_EVENT, locateAnchor } from '@/lib/writersStudio/developmentPlan';
import { startersFor, type WorkKind } from '@/lib/writersStudio/workKindShared';
import { getWorkKindClient } from '@/lib/writersStudio/workKindClient';
import { fetchPlan, makePlanClient, editPlanClient, type PlanView, deletePlanClient } from '@/lib/writersStudio/planClient';
import { readCurrentSanctuaryPosture } from '@/lib/sanctuary/currentClientPosture';
import type { Appearance } from '@/app/writers-studio/full-redesign/types';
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

export const DEVELOP_FIELDS = [
  'overview',
  'development',
  'structure',
  'arc',
  'themes',
  'voice',
  'coherence',
  'continuity',
  'reader',
] as const;
export type DevelopField = (typeof DEVELOP_FIELDS)[number];

export const DEVELOP_INTENTS = [
  'exploring',
  'maia-thinks',
  'feels-off',
  'shape',
  'thread',
  'voice',
  'chapter-role',
  'recurrence',
  'reader',
  'help-look',
] as const;
export type DevelopIntentKey = (typeof DEVELOP_INTENTS)[number];

/* Complete Develop Experience (founder "Build it", 2026-12-15): each way of seeing is a question the writer asks MAIA, about the whole
   book she already has. No lens page to open, no reading to commission first. */
export const WAY_QUESTION: Partial<Record<DevelopField, string>> = {
  development: 'How does the book develop from beginning to end?',
  structure: 'How is the book built? Where does the structure hold, and where does it slip?',
  arc: 'How does the book move, chapter by chapter, and where does it turn?',
  themes: 'What keeps returning in the book, and how does it change?',
  voice: 'Where does the voice hold, and where does it shift?',
  coherence: 'Where does the book hold together, and where does it contradict itself?',
  continuity: 'What carries through the book, and what drops away?',
  reader: 'Where might a first-time reader lose their footing?',
};
export const QUOTATIONS_QUESTION = 'Are the quotations and their attributions accurate?';

const LABEL: Record<DevelopField, string> = {
  overview: 'Overview',
  development: 'Development',
  structure: 'Structure',
  arc: 'Arc',
  themes: 'Themes',
  voice: 'Voice',
  coherence: 'Coherence',
  continuity: 'Continuity',
  reader: 'Reader Perspective',
};

const NAV_LABEL: Record<DevelopField, string> = {
  ...LABEL,
  reader: 'Reader',
};

const QUESTION: Record<Exclude<DevelopField, 'overview'>, string> = {
  development: 'How is the work developing across what MAIA read?',
  structure: 'How are the parts arranged, repeated, missing, or out of sequence?',
  arc: 'How does the work move, locally and across the larger journey?',
  themes: 'What recurs, where does it recur, and how does its presence change?',
  voice: 'Where does the voice of this Work hold, shift, or depart from itself?',
  coherence: 'Where do the parts hold together, change meaning, or contradict?',
  continuity: 'What carries through, what drops, and what later has already happened?',
  reader: 'What does the reader already know here, and where might orientation be lost?',
};

const FRIENDLY_PHENOMENON: Record<string, { title: string; lead: string }> = {
  recurrence: {
    title: 'Something is returning here',
    lead: 'MAIA noticed an idea, image, phrase, or gesture coming back. The useful question is what changes each time it returns — not whether repetition is automatically a problem.',
  },
  'unresolved thread': {
    title: 'Something may still be open',
    lead: 'MAIA noticed something introduced here that is not yet taken up again in what she read. That can be intentional. It is worth asking whether the openness feels alive or unfinished to you.',
  },
  'register shift': {
    title: 'The way the chapter speaks changes here',
    lead: 'MAIA noticed a change in voice, distance, tense, or mode of telling. The question is whether the change serves the movement you want.',
  },
  'prospective reference': {
    title: 'The text points forward',
    lead: 'MAIA noticed language that asks the reader to hold something for later. It may be useful to see whether that promise feels clear and well placed.',
  },
  're-explanation / first-mention': {
    title: 'An idea may be arriving twice',
    lead: 'MAIA noticed something being introduced or explained in a way that may overlap with an earlier moment. The question is whether the second arrival deepens the idea or simply repeats it.',
  },
  movement: {
    title: 'The chapter changes direction here',
    lead: 'MAIA noticed a shift in what the section is doing. We can look at what opens, what closes, and whether that movement feels true to the chapter.',
  },
  'term drift': {
    title: 'A word may be changing meaning',
    lead: 'MAIA noticed a term carrying a different sense here than elsewhere. That may be growth, nuance, or confusion; the manuscript itself has to decide which.',
  },
  'positional asymmetry': {
    title: 'The weight is uneven across the chapter',
    lead: 'MAIA noticed that something is concentrated in one part of the chapter more than another. That is not a flaw by itself; it may reveal where the chapter is doing its deepest work.',
  },
};

function friendlyObservation(phenomenonLabel: string | null | undefined) {
  const key = (phenomenonLabel ?? '').trim().toLowerCase();
  return FRIENDLY_PHENOMENON[key] ?? {
    title: 'There is something here worth looking at together',
    lead: 'MAIA noticed a pattern in this reading. You do not need to accept it as a verdict. The useful next move is to see whether it helps you understand what this part of the Work is doing.',
  };
}

/** The scope in a writer's words, for "Read … now". */
function scopeName(scope: DevelopScopeChoice): string {
  if (scope.kind === 'whole') return 'the whole Work';
  if (scope.kind === 'range') return `sections ${scope.fromIndex + 1}–${scope.toIndex + 1}`;
  return scope.label;
}

export type DevelopScopeChoice =
  | { kind: 'whole' }
  | { kind: 'section'; sectionId: string; label: string }
  | { kind: 'chapter'; label: string; fromSectionId: string; toSectionId: string }
  | { kind: 'range'; fromIndex: number; toIndex: number };

export interface P4R1DevelopViewProps {
  manuscriptId: string;
  work: LivingWork | null;
  workContextKind: 'unknown' | 'none' | 'work' | 'ambiguous';
  allWorks: readonly LivingWork[];
  declaring: boolean;
  declareError: string | null;
  onAddToWork: (workId: string) => void;
  onMakeWork: (title: string) => void;
  workTitle: string;
  appearance: Appearance;
  field: DevelopField;
  intent: DevelopIntentKey | null;
  sections: readonly RebuildSection[];
  currentSectionId: string | null;
  summaries: readonly ReadingSummary[];
  summariesLoading: boolean;
  reading: ReadingView | null;
  readingLoading: boolean;
  readingError: string | null;
  observationTargets: Readonly<Record<string, string>>;
  observationWorkTargets: Readonly<Record<string, string>>;
  prep: DevelopPreparation | null;
  prepError: string | null;
  preparing: boolean;
  commissioning: boolean;
  commissionError: string | null;
  commissionNeedsCheckpoint: boolean;
  attentionMap: WholeManuscriptAttentionMap | null;
  attentionBusy: boolean;
  attentionError: string | null;
  attentionProgress: string | null;
  selectedAttentionItemId: string | null;
  chapterReview: WholeManuscriptAttentionMap | null;
  chapterReviewBusy: boolean;
  chapterNeedsCheckpoint: boolean;
  chapterReviewError: string | null;
  chapterReviewProgress: string | null;
  chapterScorecard: WholeManuscriptAttentionMap | null;
  previousChapterScorecard: WholeManuscriptAttentionMap | null;
  previousChapterScoreRevision: number | null;
  chapterScoreBusy: boolean;
  chapterScoreError: string | null;
  chapterMinimalPath: WholeManuscriptAttentionMap | null;
  chapterMinimalPathBusy: boolean;
  chapterMinimalPathError: string | null;
  chapterBookFit: WholeManuscriptAttentionMap | null;
  chapterBookFitBusy: boolean;
  chapterBookFitError: string | null;
  chapterMovement: WholeManuscriptAttentionMap | null;
  chapterMovementBusy: boolean;
  chapterMovementError: string | null;
  writerUnderstanding: WriterUnderstanding | null;
  writerUnderstandingBusy: boolean;
  writerUnderstandingError: string | null;
  developmentalOrientation: DevelopmentalOrientation | null;
  developmentalOrientationBusy: boolean;
  developmentalOrientationError: string | null;
  selectedDevelopmentalMovementId: string | null;
  lineageOrientation: IntellectualLineageOrientation | null;
  lineageBusy: boolean;
  lineageError: string | null;
  chapterLineage: ChapterLineageScan | null;
  chapterLineageBusy: boolean;
  chapterLineageError: string | null;
  selectedLineageCandidateId: string | null;
  scope: DevelopScopeChoice;
  sectionScope: Extract<DevelopScopeChoice, { kind: 'section' }> | null;
  chapterScope: Extract<DevelopScopeChoice, { kind: 'chapter' }> | null;
  themes: LiveThemesPayload | null | undefined;
  themeBusy: boolean;
  themeError: string | null;
  onField: (field: DevelopField) => void;
  onIntent: (intent: DevelopIntentKey, field: Exclude<DevelopField, 'overview'>) => void;
  onMode: (mode: 'home' | 'write' | 'develop' | 'review' | 'publish' | 'listen') => void;
  /** Founder 2026-12-15 (crossing 2): back to the passage and its conversation. */
  onReturnToPassage?: (to: { sectionId: string; editorialThread: string | null; relationship: string | null }) => void;
  onSection: (sectionId: string) => void;
  onReading: (readingId: string) => void;
  onScope: (scope: DevelopScopeChoice) => void;
  onCommission: () => void;
  onCheckpointAndCommission: () => void;
  onReadChapter: () => void;
  onCheckpointAndReadChapter: () => void;
  /** G4: the writer clicked MAIA's "Read this chapter" offer in the conversation. */
  onCommissionChapterReading?: (lens: import('@/lib/manuscript/developmentalReader/contract').DevelopmentalLens) => Promise<{ ok: true; label: string } | { ok: false; message: string }>;
  onReadChapterInBook: () => void;
  onReadChapterMovement: () => void;
  onScoreChapter: () => void;
  onMinimalPathChapter: () => void;
  onCommissionAttentionMap: () => void;
  onShowAttentionItem: (itemId: string, sectionId: string) => void;
  onWorkWithAttentionItem: (itemId: string, sectionId: string, source: 'chapter-review' | 'minimal-path' | 'attention-map') => void;
  onDiscussAttentionItem: (item: AttentionItem) => void;
  onSaveWriterUnderstanding: (draft: WriterUnderstandingDraft) => void;
  onReflectDevelopmentalProcess: () => void;
  onDevelopmentalMovement: (movementId: string | null) => void;
  onScanLineage: () => void;
  onInvestigateChapterLineage: (chapterRootId: string) => void;
  onSelectLineageCandidate: (chapterRootId: string, candidateId: string) => void;
  onShowLineageCandidate: (chapterRootId: string, candidateId: string, sectionId: string) => void;
  onPrepare: () => void;
  onGoToObservation: (readingId: string, observationKey: string, sectionId: string) => void;
  onWorkWithObservation: (readingId: string, observationKey: string, sectionId: string) => void;
  onThemeMutation: (mutation:
    | { action: 'accept-candidate'; readingId: string; observationId: string }
    | { action: 'rename-candidate'; readingId: string; observationId: string; label: string }
    | { action: 'reject-candidate'; readingId: string; observationId: string }
    | { action: 'declare'; label: string }
    | { action: 'rename-theme'; themeId: string; label: string }
    | { action: 'reject-theme'; themeId: string }
    | { action: 'restore-theme'; themeId: string }
  ) => void;
}

function DevelopMark() {
  return (
    <div className="fr-dev-mark" aria-hidden="true">
      <svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
        <path d="M11 20v-9" /><path d="M11 12c-.4-3.6-2.8-5.8-6-6 .2 3.4 2.6 5.8 6 6z" />
        <path d="M11 12c.4-3.6 2.8-5.8 6-6-.2 3.4-2.6 5.8-6 6z" /><path d="M11 9.5c-1.6-1.8-1.6-4.2 0-6 1.6 1.8 1.6 4.2 0 6z" />
      </svg>
    </div>
  );
}

function ManuscriptRail({ sections, currentSectionId, onSection }: {
  sections: readonly RebuildSection[];
  currentSectionId: string | null;
  onSection: (id: string) => void;
}) {
  const current = sections.find((section) => section.draftSectionId === currentSectionId) ?? null;
  /* EA walk 2026-11-11: a headed section with NO confirmed level (e.g. "My Morning Ritual" inside Chapter 4) vanished from this rail
     while Write's rail listed it and the chapter span included it. It is listed now, under the chapter it falls in, marked
     data-depth-unconfirmed: shown as part of its chapter, never claimed to be a level-2 heading. */
  /* EA live walk 2026-11-12: in Elemental Alchemy, Chapters 1-4 keep their sub-sections at level 3 ("My Morning Ritual", "The Story
     of the Four Yogis"), which this rail also left out. A level-3 or unconfirmed heading is listed when it sits INSIDE a confirmed
     chapter (the nearest level-1 heading before it is a Chapter), so table-of-contents lines in the front matter are not duplicated. */
  const insideChapter = (section: RebuildSection): boolean => {
    if (section.headingDepth !== null && section.headingDepth !== 3) return false;
    const before = sections.filter((s) => s.position < section.position && s.headingDepth === 1);
    return isConfirmedChapterRoot(before[before.length - 1]);
  };
  const structural = sections
    .filter((section) => section.heading?.trim() && (section.headingDepth === 1 || section.headingDepth === 2 || insideChapter(section)))
    .filter((section, index, all) => {
      if (index === 0) return true;
      return all[index - 1]?.heading?.trim().toLowerCase() !== section.heading?.trim().toLowerCase();
    });
  // A new Work starts with an editable section that has no heading.
  // Keep it addressable without inventing a chapter title or changing its text.
  const railSections = sections.filter((section) => structural.length > 0
    ? structural.includes(section) || (!section.heading?.trim() && section.editable)
    : Boolean(section.heading?.trim()) || section.editable);

  let activeRailId: string | null = currentSectionId;
  if (current && !railSections.some((section) => section.draftSectionId === currentSectionId)) {
    activeRailId = [...railSections]
      .filter((section) => section.position <= current.position)
      .sort((a, b) => b.position - a.position)[0]?.draftSectionId ?? null;
  }

  return (
    <div className="fr-ms">
      <div className="fr-ms-head"><h2>Manuscript <ChevronDown /></h2></div>
      <ol className="fr-chapters p4r1-structural-rail">
        {railSections.map((section) => (
          <li
            key={section.draftSectionId}
            className={section.draftSectionId === activeRailId ? 'fr-current' : undefined}
            data-depth={section.headingDepth ?? (section.heading?.trim() && insideChapter(section) ? '2' : undefined)}
            data-depth-unconfirmed={section.headingDepth === null && section.heading?.trim() && insideChapter(section) ? 'true' : undefined}
          >
            <button
              type="button"
              onClick={() => onSection(section.draftSectionId)}
              aria-current={section.draftSectionId === activeRailId ? 'true' : undefined}
            >
              <b>{section.heading?.trim() || `Section ${section.position + 1}`}</b>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}

function SavedReadings({ field, summaries, loading, onReading }: {
  field: DevelopField;
  summaries: readonly ReadingSummary[];
  loading: boolean;
  onReading: (id: string) => void;
}) {
  const matches = field === 'overview' ? summaries : summaries.filter((s) => s.commissionedLens === field);
  if (loading) return <p className="p4r1-empty">Opening saved readings…</p>;
  if (matches.length === 0) return <p className="p4r1-empty">No saved reading here yet.</p>;
  return (
    <div className="p4r1-saved-list">
      {matches.map((summary) => (
        <button key={summary.id} type="button" onClick={() => onReading(summary.id)}>
          <span>{new Date(summary.frozenAt).toLocaleDateString()}</span>
          <b>{summary.commissionedLens}</b>
          <small>{summary.outcome === 'none' ? 'complete · nothing noticed' : `${summary.observationCount} observation${summary.observationCount === 1 ? '' : 's'}`}</small>
        </button>
      ))}
    </div>
  );
}

function sectionWordCount(section: RebuildSection): number {
  let body = section.body ?? '';
  const heading = section.heading?.trim();
  if (heading && body.trimStart().startsWith(heading)) {
    body = body.trimStart().slice(heading.length);
  }
  return body.trim() ? body.trim().split(/\s+/).length : 0;
}

function openingEpigraph(section: RebuildSection): string | null {
  let body = section.body ?? '';
  const heading = section.heading?.trim();
  if (heading && body.trimStart().startsWith(heading)) {
    body = body.trimStart().slice(heading.length);
  }
  const opening = body.trim().split(/\n\s*\n+/)[0]?.trim() ?? '';
  if (!opening || opening.length > 900) return null;
  return /^[“"‘']/.test(opening) ? opening : null;
}

function ChapterShape({ manuscriptId, sections, scope }: {
  manuscriptId: string;
  sections: readonly RebuildSection[];
  scope: Extract<DevelopScopeChoice, { kind: 'chapter' }>;
}) {
  const [recovering, setRecovering] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const from = sections.findIndex((section) => section.draftSectionId === scope.fromSectionId);
  const to = sections.findIndex((section) => section.draftSectionId === scope.toSectionId);
  if (from < 0 || to < from) return null;

  const chapter = sections.slice(from, to + 1);
  const root = chapter[0] ?? null;
  const epigraph = root ? openingEpigraph(root) : null;
  const chapterWords = chapter.reduce((sum, section) => sum + sectionWordCount(section), 0);

  // Only an explicit heading depth is structural evidence. Generic ALL-CAPS
  // cuts are useful ingestion coordinates, but they are not authored hierarchy.
  const explicit = chapter
    .map((section, index) => ({ section, index }))
    .filter(({ section }) => Boolean(section.heading?.trim()) && section.headingDepth !== null)
    .filter(({ section }) => section.draftSectionId !== root?.draftSectionId);

  const detectedOnly = chapter
    .filter((section) => Boolean(section.heading?.trim()) && section.headingDepth === null);

  const wordsInExplicitSpan = (index: number, depth: number): number => {
    let end = chapter.length;
    for (let i = index + 1; i < chapter.length; i += 1) {
      const nextDepth = chapter[i]?.headingDepth;
      if (nextDepth !== null && nextDepth !== undefined && nextDepth <= depth) {
        end = i;
        break;
      }
    }
    return chapter.slice(index, end)
      .reduce((sum, section) => sum + sectionWordCount(section), 0);
  };

  return (
    <section className="fr-card p4r1-chapter-shape" aria-label="Chapter shape from the manuscript">
      <span className="p4r1-eyebrow">The chapter as it is</span>
      <h3>{scope.label}</h3>
      <p>
        {chapterWords.toLocaleString()} words in this chapter span. Writer’s Studio separates structure the
        manuscript explicitly preserved from headings the import merely detected, so an ingestion cut is never
        presented as an authored section.
      </p>
      {epigraph ? (
        <blockquote className="p4r1-chapter-epigraph">
          <span>Opening epigraph</span>
          <p>{epigraph}</p>
        </blockquote>
      ) : null}

      {explicit.length > 0 ? (
        <>
          <span className="p4r1-eyebrow">Explicit structure preserved by the manuscript</span>
          <ol className="p4r1-chapter-outline">
            {explicit.map(({ section, index }) => (
              <li key={section.draftSectionId} data-depth={section.headingDepth ?? undefined}>
                <span>{section.heading?.trim()}</span>
                <small>
                  {wordsInExplicitSpan(index, section.headingDepth ?? 3).toLocaleString()} words
                </small>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <p>
          No subchapter hierarchy survived this import with enough evidence to call it authored structure.
          MAIA should not infer one from storage boundaries.
        </p>
      )}

      {detectedOnly.length > 0 ? (
        <div className="p4r1-structure-recovery" data-structure-recovery>
          <b>Some of this chapter’s hierarchy was lost in import.</b>
          <p>
            Writer’s Studio can see the headings, but some of their levels were lost in import.
            MAIA can suggest the chapter’s shape. You can correct it before anything changes.
          </p>
          <button
            type="button"
            disabled={recovering}
            onClick={async () => {
              if (recovering) return;
              setRecovering(true);
              setRecoveryError(null);
              const result = await requestStructureReading(manuscriptId);
              setRecovering(false);
              if (!result.ok) {
                setRecoveryError('MAIA could not prepare a structure proposal just now. Nothing changed.');
                return;
              }
              window.location.assign(result.reviewPath);
            }}
          >
            {recovering ? 'Reading the manuscript…' : 'Restore chapter structure'}
          </button>
          {recoveryError ? <p role="status">{recoveryError}</p> : null}
        </div>
      ) : null}

      {detectedOnly.length > 0 ? (
        <details className="p4r1-chapter-detected">
          <summary>Import details</summary>
          <p>
            {detectedOnly.length} headings were detected whose level was not preserved. They remain visible
            without being treated as chapters or numbered sections.
          </p>
          <ol className="p4r1-chapter-outline">
            {detectedOnly.map((section) => (
              <li key={section.draftSectionId}>
                <span>{section.heading?.trim()}</span>
                <small>level unconfirmed</small>
              </li>
            ))}
          </ol>
        </details>
      ) : null}
    </section>
  );
}

function ScopeChooser({ scope, sections, sectionScope, chapterScope, onScope }: {
  scope: DevelopScopeChoice;
  sections: readonly RebuildSection[];
  sectionScope: Extract<DevelopScopeChoice, { kind: 'section' }> | null;
  chapterScope: Extract<DevelopScopeChoice, { kind: 'chapter' }> | null;
  onScope: (scope: DevelopScopeChoice) => void;
}) {
  const from = scope.kind === 'range' ? scope.fromIndex : 0;
  const to = scope.kind === 'range' ? scope.toIndex : Math.max(0, sections.length - 1);
  return (
    <div className="p4r1-scope" aria-label="Where MAIA reads">
      <span className="p4r1-scope-label">Read</span>
      {sectionScope ? (
        <button type="button" aria-pressed={scope.kind === 'section'} onClick={() => onScope(sectionScope)}>
          Current section
        </button>
      ) : null}
      {chapterScope ? (
        <button type="button" aria-pressed={scope.kind === 'chapter'} onClick={() => onScope(chapterScope)}>
          Current chapter
        </button>
      ) : null}
      <button type="button" aria-pressed={scope.kind === 'whole'} onClick={() => onScope({ kind: 'whole' })}>Whole Work</button>
      <button type="button" aria-pressed={scope.kind === 'range'} onClick={() => onScope({ kind: 'range', fromIndex: from, toIndex: to })}>Choose a range</button>
      {scope.kind === 'range' ? (
        <div className="p4r1-range">
          <select value={from} onChange={(e) => {
            const n = Number(e.target.value);
            onScope({ kind: 'range', fromIndex: n, toIndex: Math.max(n, to) });
          }}>
            {sections.map((s, i) => <option key={s.draftSectionId} value={i}>{s.heading?.trim() || `Section ${s.position + 1}`}</option>)}
          </select>
          <span>to</span>
          <select value={to} onChange={(e) => onScope({ kind: 'range', fromIndex: from, toIndex: Number(e.target.value) })}>
            {sections.map((s, i) => <option key={s.draftSectionId} value={i} disabled={i < from}>{s.heading?.trim() || `Section ${s.position + 1}`}</option>)}
          </select>
        </div>
      ) : null}
    </div>
  );
}

function ReadingField({
  reading,
  field,
  selectedObservationKey,
  onSelectObservation,
  onTalkObservation,
  onTeachObservation,
  onDeepObservation,
  onGoToObservation,
  onWorkWithObservation,
  targets,
  workTargets,
}: {
  reading: ReadingView;
  field: DevelopField;
  selectedObservationKey: string | null;
  onSelectObservation: (key: string) => void;
  onTalkObservation: (key: string) => void;
  onTeachObservation: (key: string) => void;
  onDeepObservation: (key: string) => void;
  onGoToObservation: (readingId: string, observationKey: string, sectionId: string) => void;
  onWorkWithObservation: (readingId: string, observationKey: string, sectionId: string) => void;
  targets: Readonly<Record<string, string>>;
  workTargets: Readonly<Record<string, string>>;
}) {
  if (reading.outcome === 'none') {
    return (
      <div className="p4r1-reading-field">
        <div className="p4r1-reading-meta">
          <span>{reading.coverage.sentence}</span>
          <span>Read {new Date(reading.frozenAt).toLocaleDateString()}</span>
          <span>{reading.stateLabel}</span>
        </div>
        <div className="fr-card p4r1-reading-none">
          <span className="p4r1-eyebrow">MAIA completed this reading</span>
          <h4>Nothing admissible stood out here.</h4>
          <p>
            MAIA read this scope for {LABEL[field].toLowerCase()} and did not find an observation
            she could support with the evidence available.
          </p>
        </div>
      </div>
    );
  }

  const observations = reading.observations;
  const selectedIndex = Math.max(
    0,
    observations.findIndex((observation) => observation.key === selectedObservationKey),
  );
  const observation = observations[selectedIndex] ?? observations[0]!;
  const sectionId = targets[observation.key];
  const workSectionId = workTargets[observation.key];

  /* Design pass (founder go-ahead 2026-11-05): MAIA's own observation comes first, in her
     voice; one next step leads into the conversation; the rest waits under More. */
  const friendly = friendlyObservation(observation.phenomenonLabel);
  const hasMore = observations.length > 1;
  return (
    <div className="p4r1-reading-field">
      <section className="p4r1-discovery" data-develop-observation={observation.key}>
        <div className="p4r1-discovery-top">
          <span className="p4r1-discovery-kind" data-develop-observation-kind>{friendly.title}</span>
          {hasMore ? (
            <span className="p4r1-discovery-count">{selectedIndex + 1} of {observations.length}</span>
          ) : null}
        </div>

        <div className="p4r1-discovery-said" data-develop-observation-said>
          <span className="p4r1-eyebrow">MAIA</span>
          <p>{observation.observation}</p>
        </div>

        <div className="p4r1-discovery-actions">
          {workSectionId ? (
            <button
              type="button"
              className="p4r1-discovery-primary"
              data-develop-talk-passage
              onClick={() => onWorkWithObservation(reading.id, observation.key, workSectionId)}
            >
              Talk about this passage
            </button>
          ) : (
            <button type="button" className="p4r1-discovery-primary" onClick={() => onTalkObservation(observation.key)}>
              Talk with MAIA about this
            </button>
          )}
          {sectionId ? (
            <button type="button" onClick={() => onGoToObservation(reading.id, observation.key, sectionId)}>
              Show me in the manuscript
            </button>
          ) : null}
          {hasMore && selectedIndex < observations.length - 1 ? (
            <button
              type="button"
              data-develop-see-another
              onClick={() => onSelectObservation(observations[selectedIndex + 1]!.key)}
            >
              See another
            </button>
          ) : null}
        </div>

        <details className="p4r1-discovery-detail" data-develop-observation-more>
          <summary>More</summary>
          <div>
            <div className="p4r1-discovery-more-actions">
              {workSectionId ? (
                <button type="button" onClick={() => onTalkObservation(observation.key)}>Talk about it here</button>
              ) : null}
              <button type="button" onClick={() => onTeachObservation(observation.key)}>Help me understand</button>
              <button type="button" onClick={() => onDeepObservation(observation.key)}>Go deeper</button>
              {hasMore && selectedIndex > 0 ? (
                <button type="button" onClick={() => onSelectObservation(observations[selectedIndex - 1]!.key)}>Previous</button>
              ) : null}
            </div>
            <h5>What this rests on</h5>
            {observation.evidence.map((evidence) => <p key={evidence}>{evidence}</p>)}
            <h5>What this does not establish</h5>
            {observation.limits.map((limit) => (
              <p key={limit.name}><b>{limit.name}</b> — {limit.meaning}</p>
            ))}
            <p className="p4r1-reading-meta">
              {reading.coverage.sentence} · Read {new Date(reading.frozenAt).toLocaleDateString()} · {reading.stateLabel}
            </p>
          </div>
        </details>
      </section>
    </div>
  );
}


/** Said when "Add your theme" is pressed with the box empty. */
export const THEME_NEEDS_NAME_COPY = 'Type a theme in the box first, in your own words, then press “Add your theme”.';

function ThemeField({ payload, busy, error, onMutation, onTalkCandidate }: {
  payload: LiveThemesPayload | null | undefined;
  busy: boolean;
  error: string | null;
  onMutation: P4R1DevelopViewProps['onThemeMutation'];
  onTalkCandidate: (candidate: LiveThemeCandidate) => void;
}) {
  const [draft, setDraft] = useState('');
  /* Guided beta session 2026-11-19, F4: pressing "Add your theme" with the box empty did nothing visible (the button was
     disabled without a reason). Now the press answers: it puts the cursor in the box and says what to do. */
  const [needsName, setNeedsName] = useState(false);
  const themeInputRef = useRef<HTMLInputElement>(null);
  const [selectedThemeId, setSelectedThemeId] = useState<string | null>(null);
  const [pace, setPace] = useState<WorkingPace>(DEFAULT_WORKING_STYLE.pace);
  const [explanationDepth, setExplanationDepth] = useState<ExplanationDepth>(DEFAULT_WORKING_STYLE.explanation);
  const [candidateIndex, setCandidateIndex] = useState(0);
  const [held, setHeld] = useState<ReadonlySet<string>>(new Set());
  const [rested, setRested] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    const sync = () => {
      const style = readWorkingStyle();
      setPace(style.pace);
      setExplanationDepth(style.explanation);
    };
    sync();
    window.addEventListener('writers-studio-working-style-changed', sync as EventListener);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('writers-studio-working-style-changed', sync as EventListener);
      window.removeEventListener('storage', sync);
    };
  }, []);

  useEffect(() => {
    if (!payload || typeof window === 'undefined') return;
    const key = `writers-studio:noticings:${payload.manuscriptId}`;
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { held?: string[]; rested?: string[] };
      setHeld(new Set(Array.isArray(parsed.held) ? parsed.held : []));
      setRested(new Set(Array.isArray(parsed.rested) ? parsed.rested : []));
    } catch {
      // A presentation preference failure must never block the reading.
    }
  }, [payload?.manuscriptId]);

  if (payload === undefined) return <p className="p4r1-empty">Opening Themes…</p>;
  if (payload === null) return <p className="p4r1-empty">Themes are unavailable just now. Nothing has changed.</p>;

  const selected = payload.themes.find((theme) => theme.id === selectedThemeId) ?? payload.themes[0] ?? null;
  const updateWorkingStyle = (next: { pace?: WorkingPace; explanation?: ExplanationDepth }) => {
    writeWorkingStyle({
      pace: next.pace ?? pace,
      explanation: next.explanation ?? explanationDepth,
    });
  };
  const noticingKey = (candidate: LiveThemeCandidate) => `${candidate.readingId}:${candidate.observationId}`;
  const availableCandidates = payload.candidates.filter((candidate) => !rested.has(noticingKey(candidate)));
  const safeIndex = availableCandidates.length === 0 ? 0 : Math.min(candidateIndex, availableCandidates.length - 1);
  const shownCandidates = pace === 'mapped'
    ? availableCandidates
    : pace === 'guided'
      ? availableCandidates.slice(0, 3)
      : availableCandidates.slice(safeIndex, safeIndex + 1);

  const persistNoticings = (nextHeld: ReadonlySet<string>, nextRested: ReadonlySet<string>) => {
    setHeld(nextHeld);
    setRested(nextRested);
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(`writers-studio:noticings:${payload.manuscriptId}`, JSON.stringify({
        held: [...nextHeld], rested: [...nextRested],
      }));
    } catch {
      // Incubation state is supportive UI, never a prerequisite for writing.
    }
  };

  const keepNearby = (candidate: LiveThemeCandidate) => {
    const key = noticingKey(candidate);
    const nextHeld = new Set(held); nextHeld.add(key);
    const nextRested = new Set(rested); nextRested.delete(key);
    persistNoticings(nextHeld, nextRested);
  };

  const letRest = (candidate: LiveThemeCandidate) => {
    const key = noticingKey(candidate);
    const nextHeld = new Set(held); nextHeld.delete(key);
    const nextRested = new Set(rested); nextRested.add(key);
    persistNoticings(nextHeld, nextRested);
    if (pace === 'intimate' && availableCandidates.length > 1) {
      setCandidateIndex((safeIndex + 1) % Math.max(1, availableCandidates.length - 1));
    }
  };

  return (
    <>
      <div className="fr-hero" data-landmark="hero">
        <img src={IMAGES.heroThemes} alt="" />
      </div>
      <div className="fr-sec-h">
        <div>
          <h3>Themes</h3>
          <p>Themes you have chosen to carry in this Work. MAIA’s noticings stay provisional until you decide otherwise.</p>
        </div>
      </div>

      <details className="p4r1-theme-working-style">
        <summary>Working style · {PACE_COPY[pace].label} · {EXPLANATION_COPY[explanationDepth].label}</summary>
        <div className="p4r1-theme-working-style-body">
          <label>
            <span><b>How much MAIA shows at once</b><em>{PACE_COPY[pace].description}</em></span>
            <input type="range" min={0} max={PACE_VALUES.length - 1} step={1}
              value={PACE_VALUES.indexOf(pace)} aria-valuetext={PACE_COPY[pace].label}
              onChange={(event) => updateWorkingStyle({ pace: PACE_VALUES[Number(event.target.value)] ?? DEFAULT_WORKING_STYLE.pace })} />
          </label>
          <div className="p4r1-theme-style-scale p4r1-theme-style-scale-three" aria-hidden="true">
            {PACE_VALUES.map((value) => <span key={value}>{PACE_COPY[value].label}</span>)}
          </div>
          <label>
            <span><b>How MAIA explains what she sees</b><em>{EXPLANATION_COPY[explanationDepth].description}</em></span>
            <input type="range" min={0} max={EXPLANATION_VALUES.length - 1} step={1}
              value={EXPLANATION_VALUES.indexOf(explanationDepth)} aria-valuetext={EXPLANATION_COPY[explanationDepth].label}
              onChange={(event) => updateWorkingStyle({ explanation: EXPLANATION_VALUES[Number(event.target.value)] ?? DEFAULT_WORKING_STYLE.explanation })} />
          </label>
          <div className="p4r1-theme-style-scale" aria-hidden="true">
            {EXPLANATION_VALUES.map((value) => <span key={value}>{EXPLANATION_COPY[value].label}</span>)}
          </div>
          <div className="p4r1-theme-style-preview">
            <span>MAIA would say</span>
            <p>{EXPLANATION_COPY[explanationDepth].preview}</p>
          </div>
        </div>
      </details>

      {error ? <p className="p4r1-error" role="status">{error}</p> : null}

      <div className="p4r1-theme-declare">
        <input ref={themeInputRef} value={draft} onChange={(e) => { setDraft(e.target.value); if (e.target.value.trim()) setNeedsName(false); }}
          placeholder="Name a theme you want to hold…" aria-describedby="p4r1-theme-declare-hint" />
        <button type="button" disabled={busy} onClick={() => {
          const label = draft.trim();
          if (!label) { setNeedsName(true); themeInputRef.current?.focus(); return; }
          setNeedsName(false);
          onMutation({ action: 'declare', label });
          setDraft('');
        }}>Add your theme</button>
      </div>
      <p id="p4r1-theme-declare-hint" className="p4r1-theme-declare-hint" role="status" data-theme-needs-name={needsName ? 'true' : undefined}>
        {needsName ? THEME_NEEDS_NAME_COPY : ''}
      </p>

      {payload.themes.length === 0 ? (
        <p className="p4r1-empty">No governed themes yet. You can name one yourself or commission a Themes reading.</p>
      ) : (
        <div className="fr-themes">
          {payload.themes.map((theme) => (
            <button key={theme.id} type="button" className="fr-theme"
              aria-pressed={selected?.id === theme.id} onClick={() => setSelectedThemeId(theme.id)}>
              <span className="p4r1-theme-orb" aria-hidden="true" />
              <span className="fr-theme-text">
                <b>{theme.label}</b>
                <span>{theme.provenance === 'member-declared' ? 'Named by you' : 'Accepted from a MAIA reading'} · {theme.sourceState}</span>
              </span>
              <span className="fr-range">
                {theme.projection ? `${theme.projection.coverage.read}/${theme.projection.coverage.total}` : '—'}
              </span>
              <span aria-hidden="true">›</span>
            </button>
          ))}
        </div>
      )}

      {payload.candidates.length > 0 ? (
        <section className="fr-card p4r1-theme-candidates">
          <h4>Noticings</h4>
          <p className="fr-sub">Interesting things MAIA sees. You do not need to decide what they mean yet.</p>
          <p className="p4r1-noticing-pace">
            {pace === 'intimate'
              ? 'Showing one at a time.'
              : pace === 'guided'
                ? 'Showing a few at a time.'
                : 'Showing the wider field.'}
          </p>
          {shownCandidates.map((candidate) => {
            const key = noticingKey(candidate);
            return (
              <div key={key} className="p4r1-theme-candidate p4r1-noticing">
                <div>
                  <div className="p4r1-noticing-title">
                    <b>{candidate.label}</b>
                    {held.has(key) ? <span>kept nearby</span> : null}
                  </div>
                  <p>{candidate.observation}</p>
                </div>
                <div className="p4r1-noticing-actions">
                  <button type="button" disabled={busy} onClick={() => onTalkCandidate(candidate)}>Talk about this</button>
                  <button type="button" disabled={busy || held.has(key)} onClick={() => keepNearby(candidate)}>
                    {held.has(key) ? 'Kept nearby' : 'Keep nearby'}
                  </button>
                  <button type="button" disabled={busy} onClick={() => letRest(candidate)}>Let rest</button>
                  <details>
                    <summary>More</summary>
                    <div>
                      <button type="button" disabled={busy}
                        onClick={() => onMutation({ action: 'accept-candidate', readingId: candidate.readingId, observationId: candidate.observationId })}>Add to Themes</button>
                      <button type="button" disabled={busy}
                        onClick={() => onMutation({ action: 'reject-candidate', readingId: candidate.readingId, observationId: candidate.observationId })}>Dismiss</button>
                    </div>
                  </details>
                </div>
              </div>
            );
          })}
          {pace === 'intimate' && availableCandidates.length > 1 ? (
            <button type="button" className="p4r1-noticing-next"
              onClick={() => setCandidateIndex((safeIndex + 1) % availableCandidates.length)}>
              See another noticing
            </button>
          ) : null}
          {availableCandidates.length === 0 ? (
            <p className="p4r1-empty">Nothing else needs your attention here right now.</p>
          ) : null}
        </section>
      ) : null}

      {selected ? (
        <div className="fr-lower">
          <section className="fr-card">
            <h4>{selected.label} across the Work</h4>
            <p className="fr-sub">
              {selected.projection
                ? `Evidence mapped across ${selected.projection.coverage.read} of ${selected.projection.coverage.total} sections.`
                : selected.sourceState === 'current'
                  ? 'No admitted occurrences are mapped yet.'
                  : 'This theme’s evidence is historical or not currently measured.'}
            </p>
            {selected.projection?.trajectory.length ? (
              <ol className="p4r1-trajectory">
                {selected.projection.trajectory.map((point) => (
                  <li key={point.sectionId}>
                    <span>{point.label}</span><b>{point.occurrenceCount}</b>
                  </li>
                ))}
              </ol>
            ) : null}
          </section>
          <section className="fr-card">
            <h4>Theme authority</h4>
            <p className="fr-sub">{selected.provenance === 'member-declared' ? 'This theme is yours.' : 'This theme came from a frozen MAIA observation you accepted.'}</p>
            <div className="p4r1-theme-govern">
              {selected.standing === 'rejected' ? (
                <button type="button" disabled={busy} onClick={() => onMutation({ action: 'restore-theme', themeId: selected.id })}>Restore</button>
              ) : (
                <button type="button" disabled={busy} onClick={() => onMutation({ action: 'reject-theme', themeId: selected.id })}>Set aside</button>
              )}
            </div>
          </section>
        </div>
      ) : null}
    </>
  );
}

function PreparationNotice({ prep, error, preparing, onPrepare }: {
  prep: DevelopPreparation | null;
  error: string | null;
  preparing: boolean;
  onPrepare: () => void;
}) {
  if (error) return <div className="fr-card p4r1-prep"><p>Whether this Work is ready for Develop could not be established. Nothing has changed.</p></div>;
  if (!prep || prep.kind === 'ready') return null;
  const canPrepare = prep.kind === 'exact' || prep.kind === 'diverged' || prep.kind === 'no_draft';
  return (
    <div className="fr-card p4r1-prep">
      <h4>Prepare this Work for Develop</h4>
      <p>
        {prep.kind === 'no_source' ? 'There is nothing here to read yet.'
          : prep.kind === 'unresolvable' ? 'The draft cannot be divided safely without guessing.'
            : prep.kind === 'indeterminate' ? 'The draft could not be measured just now.'
              : 'This Work needs a section-addressable draft before MAIA can read it developmentally.'}
      </p>
      {canPrepare ? <button type="button" disabled={preparing} onClick={onPrepare}>{preparing ? 'Preparing…' : prep.kind === 'diverged' ? 'Review and confirm' : 'Prepare for Develop'}</button> : null}
    </div>
  );
}

const INTENT_STARTERS: ReadonlyArray<{
  key: DevelopIntentKey;
  label: string;
  detail: string;
  field: Exclude<DevelopField, 'overview'>;
  reflection: string;
  proposal: string;
}> = [
  {
    key: 'exploring',
    label: 'Just exploring',
    detail: 'No goal yet. Wander through this chapter with MAIA and see what stands out.',
    field: 'development',
    reflection: 'You do not need a reason or a question to begin.',
    proposal: 'We can simply explore. Tell me what you notice, or ask what stands out to me, and I will stay with the writing rather than steer it.',
  },
  {
    key: 'maia-thinks',
    label: 'What does MAIA think?',
    detail: 'Ask for her honest read of this chapter: what she notices and what may be worth a closer look.',
    field: 'development',
    reflection: 'You would like to hear how this reads to someone paying close attention.',
    proposal: 'I can start with what I have already read about this part of the Work and show you one concrete place it comes from. It is a reading for you to react to, not a verdict.',
  },
  {
    key: 'feels-off',
    label: 'Something feels off',
    detail: 'Start with what feels different, confusing, flat, rushed, or hard to name.',
    field: 'development',
    reflection: 'You do not have to name the problem yet.',
    proposal: 'I can start with what I have already noticed about how this part of the Work is developing, then we can decide whether I need to read anything more.',
  },
  {
    key: 'shape',
    label: 'Help me see the shape',
    detail: 'See how this chapter or Work is put together and where its movements connect.',
    field: 'structure',
    reflection: 'You want to see the shape before deciding what, if anything, needs changing.',
    proposal: 'I can begin with the structure I have already read and show you one concrete pattern in how the parts are arranged.',
  },
  {
    key: 'thread',
    label: "I'm losing the thread",
    detail: 'Follow an idea, image, question, or line of movement through the Work.',
    field: 'continuity',
    reflection: 'You are trying to follow something that feels as though it may be dropping out or changing.',
    proposal: 'I can begin with continuity evidence I already have and show you where that thread appears, disappears, or returns.',
  },
  {
    key: 'voice',
    label: "This doesn't sound like me",
    detail: 'Look at shifts in voice, cadence, distance, and language.',
    field: 'voice',
    reflection: 'You are hearing a change in the writing and want to understand what changed on the page.',
    proposal: 'I can start with the voice observations I already have and take you to one exact place where the writing shifts.',
  },
  {
    key: 'chapter-role',
    label: "I'm not sure what this chapter is doing",
    detail: 'Stay with the chapter and see how its movement relates to the larger Work.',
    field: 'arc',
    reflection: 'You are wondering what movement this chapter contributes to the larger Work.',
    proposal: 'I can start with what I already read about this part of the arc and show you one place where its direction becomes visible.',
  },
  {
    key: 'recurrence',
    label: 'Show me what keeps appearing',
    detail: 'See recurring images, phrases, places, or themes without forcing a pattern.',
    field: 'themes',
    reflection: 'You want to see recurrence without being told what it has to mean.',
    proposal: 'I can show you what has already been admitted as recurring evidence, and keep candidates separate from themes you have actually chosen.',
  },
  {
    key: 'reader',
    label: 'Where might a reader lose me?',
    detail: 'Look at what a reader may know here and where orientation could become uncertain.',
    field: 'reader',
    reflection: 'You want to check orientation from a possible reader point of view, not receive a verdict about the writing.',
    proposal: 'I can begin with the reader-perspective observations I already have and keep them explicitly hypothetical.',
  },
  {
    key: 'help-look',
    label: "I don't know — help me look",
    detail: 'Begin with one concrete thing MAIA can support with evidence.',
    field: 'development',
    reflection: 'You do not need a diagnosis to begin.',
    proposal: 'I can start with one concrete observation I can support from what I already read, and you can decide whether it is worth following.',
  },
];

function intentStarter(key: DevelopIntentKey | null) {
  return key ? INTENT_STARTERS.find((starter) => starter.key === key) ?? null : null;
}

function readingsForField(
  field: Exclude<DevelopField, 'overview'>,
  summaries: readonly ReadingSummary[],
): ReadingSummary[] {
  return summaries.filter((summary) => summary.commissionedLens === field);
}

function latestForField(
  field: Exclude<DevelopField, 'overview'>,
  summaries: readonly ReadingSummary[],
): ReadingSummary | null {
  return readingsForField(field, summaries)[0] ?? null;
}

function ReadingSummaryButton({
  summary,
  onReading,
  prominent = false,
}: {
  summary: ReadingSummary;
  onReading: (id: string) => void;
  prominent?: boolean;
}) {
  return (
    <button
      type="button"
      className={prominent ? 'p4r1-reading-summary p4r1-reading-summary--prominent' : 'p4r1-reading-summary'}
      onClick={() => onReading(summary.id)}
    >
      <span className="p4r1-reading-summary-date">{new Date(summary.frozenAt).toLocaleDateString()}</span>
      <b>{summary.outcome === 'none' ? 'Complete reading · nothing admissible noticed' : `${summary.observationCount} observation${summary.observationCount === 1 ? '' : 's'}`}</b>
      <span>{prominent ? 'Open this reading' : (LABEL[summary.commissionedLens as Exclude<DevelopField, 'overview'>] ?? summary.commissionedLens)}</span>
    </button>
  );
}

function ReadingHistory({
  field,
  summaries,
  loading,
  onReading,
}: {
  field: DevelopField;
  summaries: readonly ReadingSummary[];
  loading: boolean;
  onReading: (id: string) => void;
}) {
  if (loading) {
    return <p className="p4r1-history-state">Opening saved readings…</p>;
  }
  const matches = field === 'overview'
    ? summaries
    : summaries.filter((summary) => summary.commissionedLens === field);
  if (matches.length === 0) return null;

  return (
    <details className="p4r1-reading-history-disclosure">
      <summary>
        {field === 'overview'
          ? `${matches.length} saved reading${matches.length === 1 ? '' : 's'}`
          : `${matches.length} earlier ${LABEL[field]} reading${matches.length === 1 ? '' : 's'}`}
      </summary>
      <div className="p4r1-reading-history-list">
        {matches.map((summary) => (
          <ReadingSummaryButton key={summary.id} summary={summary} onReading={onReading} />
        ))}
      </div>
    </details>
  );
}

function FieldContinue({
  field,
  summaries,
  loading,
  onReading,
}: {
  field: Exclude<DevelopField, 'overview'>;
  summaries: readonly ReadingSummary[];
  loading: boolean;
  onReading: (id: string) => void;
}) {
  if (loading) {
    return <div className="fr-card p4r1-latest-reading"><p>Opening what MAIA has already read…</p></div>;
  }
  const latest = latestForField(field, summaries);
  if (!latest) {
    return (
      <div className="fr-card p4r1-latest-reading p4r1-latest-reading--empty">
        <span>Not read yet</span>
        <h4>MAIA hasn’t read this Work for {LABEL[field]} yet.</h4>
        <p>You can choose exactly what she reads below.</p>
      </div>
    );
  }
  return (
    <div className="fr-card p4r1-latest-reading">
      <span>Continue from what MAIA already read</span>
      <h4>{new Date(latest.frozenAt).toLocaleDateString()} · {LABEL[field]}</h4>
      <p>
        {latest.outcome === 'none'
          ? `MAIA completed this reading and did not find a ${LABEL[field].toLowerCase()} observation she could support with evidence.`
          : `${latest.observationCount} observation${latest.observationCount === 1 ? '' : 's'} are saved with this frozen reading.`}
      </p>
      <ReadingSummaryButton summary={latest} onReading={onReading} prominent />
    </div>
  );
}

function IntellectualLineagePanel({
  orientation,
  busy,
  error,
  sections,
  manuscriptState,
  developmentalLens,
  chapterBusy,
  onScan,
  onInvestigateChapter,
}: {
  orientation: IntellectualLineageOrientation | null;
  busy: boolean;
  error: string | null;
  sections: readonly RebuildSection[];
  manuscriptState: LivingWork['manuscriptState'];
  developmentalLens: { label: string; questionForWriter: string } | null;
  chapterBusy: boolean;
  onScan: () => void;
  onInvestigateChapter: (chapterRootId: string) => void;
}) {
  const labelBySection = new Map(
    sections.map((section) => [
      section.draftSectionId,
      section.heading?.trim() || 'Chapter',
    ] as const),
  );
  const process = lineageProcessForState(manuscriptState);
  const processLabel = manuscriptState === 'existing-manuscript'
    ? 'Existing-manuscript research'
    : manuscriptState === 'partial-manuscript'
      ? 'Partial-manuscript research'
      : manuscriptState === 'pre-manuscript'
        ? 'Pre-manuscript exploration'
        : 'Research orientation';
  const processSummary = manuscriptState === 'existing-manuscript'
    ? 'Trace the intellectual field across the whole manuscript, then move into chapters and exact claims only when useful.'
    : manuscriptState === 'partial-manuscript'
      ? 'Keep what is already written separate from what is planned. Research may support unwritten areas prospectively without becoming manuscript evidence.'
      : manuscriptState === 'pre-manuscript'
        ? 'Begin with Sources, Ideas, questions, and distinctions. Explore the intellectual field without pretending a manuscript position already exists.'
        : 'First establish what kind of Work this is before making manuscript-wide lineage claims.';
  if (!orientation) {
    return (
      <section className="fr-card p4r1-lineage-panel" data-lineage-panel>
        <span className="p4r1-eyebrow">Sources · research · intellectual lineage</span>
        <h3>What intellectual world is this Work moving through?</h3>
        {developmentalLens ? (
          <div className="p4r1-lineage-developmental-context">
            <span>Carried developmental lens</span>
            <b>{developmentalLens.label}</b>
            <p>{developmentalLens.questionForWriter}</p>
            <button
              type="button"
              onClick={() => document.querySelector('[data-developmental-orientation]')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            >
              Return to larger question
            </button>
          </div>
        ) : null}
        <div className="p4r1-lineage-process">
          <span>{processLabel}</span>
          <p>{processSummary}</p>
          <small>{process.claimBoundary}</small>
        </div>
        {manuscriptState === 'pre-manuscript' ? (
          <button
            type="button"
            onClick={() => {
              if (typeof window !== 'undefined') window.location.assign('/writers-studio/sources');
            }}
          >
            Explore Sources and Ideas
          </button>
        ) : manuscriptState === null ? (
          <p className="p4r1-lineage-process-note">
            Declare whether this is a pre-manuscript, partial manuscript, or existing manuscript before MAIA makes a whole-Work lineage orientation.
          </p>
        ) : (
          <button type="button" disabled={busy} onClick={onScan}>
            {busy
              ? 'Orienting to the intellectual field…'
              : manuscriptState === 'partial-manuscript'
                ? 'Orient to written and planned intellectual fields'
                : 'Orient to the whole intellectual field'}
          </button>
        )}
        {error ? <p className="p4r1-error" role="status">{error}</p> : null}
      </section>
    );
  }

  return (
    <section className="fr-card p4r1-lineage-panel" data-lineage-panel>
      <span className="p4r1-eyebrow">Intellectual lineage · whole-field orientation</span>
      <h3>{orientation.terrains.length} intellectual terrain{orientation.terrains.length === 1 ? '' : 's'} to explore</h3>
      {developmentalLens ? (
        <div className="p4r1-lineage-developmental-context">
          <span>Carried developmental lens</span>
          <b>{developmentalLens.label}</b>
          <p>{developmentalLens.questionForWriter}</p>
          <button
            type="button"
            onClick={() => document.querySelector('[data-developmental-orientation]')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          >
            Return to larger question
          </button>
        </div>
      ) : null}
      <p>
        Oriented from {orientation.readingIds.length} current whole-manuscript readings and {orientation.bibliographyEntries.length} bibliography entries.
        These are directions for investigation, not attribution verdicts.
      </p>
      <div className="p4r1-lineage-candidates">
        {orientation.terrains.map((terrain) => (
          <details key={terrain.id}>
            <summary>
              <b>{terrain.label}</b>
              <span>
                {terrain.chapterSectionIds.length} chapter locus{terrain.chapterSectionIds.length === 1 ? '' : 'es'}
                {' · '}
                {terrain.bibliographyKeys.length} bibliography lead{terrain.bibliographyKeys.length === 1 ? '' : 's'}
              </span>
            </summary>
            <p>{terrain.description}</p>
            {terrain.uncertainty ? <p><b>Uncertainty:</b> {terrain.uncertainty}</p> : null}
            {terrain.chapterSectionIds.length > 0 ? (
              <div className="p4r1-lineage-chapter-choices">
                <span>Choose a chapter to investigate</span>
                <div>
                  {terrain.chapterSectionIds.map((chapterRootId) => (
                    <button
                      key={chapterRootId}
                      type="button"
                      disabled={chapterBusy}
                      onClick={() => onInvestigateChapter(chapterRootId)}
                    >
                      {labelBySection.get(chapterRootId) ?? 'Chapter'}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </details>
        ))}
      </div>
      <div className="p4r1-lineage-questions">
        <b>Questions worth investigating next</b>
        <ul>
          {orientation.questionsToInvestigate.map((question) => <li key={question}>{question}</li>)}
        </ul>
      </div>
    </section>
  );
}

function ChapterLineagePanel({
  scan,
  busy,
  error,
  developmentalLens,
  selectedCandidateId,
  sourceIntakeHref,
  onShowCandidate,
  onDiscussCandidate,
}: {
  scan: ChapterLineageScan | null;
  busy: boolean;
  error: string | null;
  developmentalLens: { label: string; questionForWriter: string } | null;
  selectedCandidateId: string | null;
  sourceIntakeHref: string;
  onShowCandidate: (chapterRootId: string, candidateId: string, sectionId: string) => void;
  onDiscussCandidate: (candidate: ChapterLineageCandidate) => void;
}) {
  if (!scan && !busy && !error) return null;

  if (busy && !scan) {
    return (
      <section className="fr-card p4r1-chapter-lineage" data-chapter-lineage>
        <span className="p4r1-eyebrow">Chapter investigation</span>
        <h3>Reading this chapter in the context of the whole Work…</h3>
        <p>MAIA is examining actual chapter prose, bibliography leads, and the larger intellectual field.</p>
      </section>
    );
  }

  if (!scan) {
    return (
      <section className="fr-card p4r1-chapter-lineage" data-chapter-lineage>
        <span className="p4r1-eyebrow">Chapter investigation</span>
        <p className="p4r1-error">{error}</p>
      </section>
    );
  }

  const lineageGroups: ReadonlyArray<{
    kind: ChapterLineageCandidate['kind'];
    label: string;
    description: string;
  }> = [
    { kind: 'quotation', label: 'Quotations', description: 'Wording presented as borrowed text that needs source/location custody.' },
    { kind: 'source-derived-claim', label: 'Source-derived claims', description: 'Claims that appear to stand in an identifiable intellectual lineage.' },
    { kind: 'writer-synthesis', label: 'Your syntheses', description: 'Places where inherited material appears to be combined into the Work’s own framework.' },
    { kind: 'writer-original', label: 'Writer-original material', description: 'Material the manuscript presents as originating in this Work or your own teaching practice.' },
    { kind: 'paraphrase', label: 'Paraphrases', description: 'Restatements whose relationship to source wording or your own prior formulation deserves clarity.' },
    { kind: 'uncertain-attribution', label: 'Uncertain attribution', description: 'Relationships worth checking before treating them as sourced or original.' },
  ];

  return (
    <section className="fr-card p4r1-chapter-lineage" data-chapter-lineage>
      <div className="p4r1-chapter-lineage-head">
        <div>
          <span className="p4r1-eyebrow">Chapter lineage · actual prose</span>
          <h3>{scan.chapterHeading}</h3>
          <p>
            {scan.candidates.length} candidate relationship{scan.candidates.length === 1 ? '' : 's'}
            {' · '}
            {scan.sectionIds.length} chapter section{scan.sectionIds.length === 1 ? '' : 's'} read.
          </p>
        </div>
        <div className="p4r1-chapter-lineage-return">
          <button
            type="button"
            onClick={() => document.querySelector('[data-lineage-panel]')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          >
            Return to whole intellectual field
          </button>
          {developmentalLens ? (
            <button
              type="button"
              onClick={() => document.querySelector('[data-developmental-orientation]')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            >
              Return to larger question
            </button>
          ) : null}
        </div>
      </div>
      {developmentalLens ? (
        <div className="p4r1-lineage-developmental-context">
          <span>Still carrying</span>
          <b>{developmentalLens.label}</b>
          <p>{developmentalLens.questionForWriter}</p>
        </div>
      ) : null}

      <div className="p4r1-lineage-groups" data-lineage-groups>
        {lineageGroups.map((group) => {
          const candidates = scan.candidates.filter((candidate) => candidate.kind === group.kind);
          if (candidates.length === 0) return null;
          const containsSelected = candidates.some((candidate) => candidate.id === selectedCandidateId);
          return (
            <details
              key={group.kind}
              className="p4r1-lineage-group"
              open={containsSelected || undefined}
              data-lineage-kind={group.kind}
            >
              <summary>
                <div>
                  <b>{group.label}</b>
                  <span>{group.description}</span>
                </div>
                <em>{candidates.length}</em>
              </summary>
              <div className="p4r1-lineage-candidates">
                {candidates.map((candidate) => {
                  const selected = candidate.id === selectedCandidateId;
                  const firstSectionId = candidate.sectionIds[0] ?? null;
                  return (
                    <details
                      key={candidate.id}
                      open={selected || undefined}
                      data-lineage-candidate={candidate.id}
                      data-selected={selected ? 'true' : undefined}
                    >
                      <summary>
                        <b>{candidate.statement}</b>
                        <span>{candidate.kind.replaceAll('-', ' ')}</span>
                      </summary>
                      <p><b>Why MAIA noticed this:</b> {candidate.why}</p>
                      {candidate.uncertainty ? <p><b>Uncertainty:</b> {candidate.uncertainty}</p> : null}
                      <p className="p4r1-lineage-meta">
                        {candidate.sectionIds.length} manuscript locus{candidate.sectionIds.length === 1 ? '' : 'es'}
                        {' · '}
                        {candidate.bibliographyKeys.length} bibliography lead{candidate.bibliographyKeys.length === 1 ? '' : 's'}
                      </p>
                      <div className="p4r1-lineage-candidate-actions">
                        {firstSectionId ? (
                          <button
                            type="button"
                            onClick={() => onShowCandidate(scan.chapterRootId, candidate.id, firstSectionId)}
                          >
                            Show me where
                          </button>
                        ) : null}
                        <button type="button" onClick={() => onDiscussCandidate(candidate)}>
                          Talk this through
                        </button>
                      </div>
                      {selected && candidate.bibliographyKeys.length > 0 ? (
                        <details className="p4r1-source-verification" open>
                          <summary>
                            <span>Source verification</span>
                            <b>{verificationStanding({
                              hasBibliographyLead: true,
                              attachedSourceCount: 0,
                              reviewedSourceAvailable: false,
                              verifiedEvidencePresent: false,
                              externalResearchAvailable: false,
                            }).replaceAll('-', ' ')}</b>
                          </summary>
                          <p>
                            The manuscript and bibliography establish a source lead. They do not yet establish
                            that the source says exactly what this passage attributes to it.
                          </p>
                          <div className="p4r1-source-verification-state">
                            <span>Manuscript attribution <b>present</b></span>
                            <span>Bibliography lead <b>present</b></span>
                            <span>Reviewed source text <b>not connected</b></span>
                            <span>External research <b>not connected yet</b></span>
                          </div>
                          <div className="p4r1-source-verification-options">
                            {sourceVerificationOptions({
                              hasBibliographyLead: true,
                              attachedSourceCount: 0,
                              reviewedSourceAvailable: false,
                              verifiedEvidencePresent: false,
                              externalResearchAvailable: false,
                            }).map((option) => {
                              if (option.id === 'leave-unresolved') {
                                return (
                                  <div key={option.id} className="p4r1-source-verification-option" data-current="true">
                                    <b>{option.label}</b>
                                    <span>{option.description}</span>
                                  </div>
                                );
                              }
                              if (option.id === 'bring-source') {
                                return (
                                  <Link
                                    key={option.id}
                                    href={sourceIntakeHref}
                                    onClick={(event) => {
                                      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                                      if (!requestConversationDeparture()) event.preventDefault();
                                    }}
                                    className="p4r1-source-verification-link"
                                  >
                                    <b>{option.label}</b>
                                    <span>{option.description}</span>
                                  </Link>
                                );
                              }
                              if (option.id === 'talk-through') {
                                return (
                                  <button key={option.id} type="button" onClick={() => onDiscussCandidate(candidate)}>
                                    <b>{option.label}</b>
                                    <span>{option.description}</span>
                                  </button>
                                );
                              }
                              return (
                                <button key={option.id} type="button" disabled={!option.available}>
                                  <b>{option.label}</b>
                                  <span>{option.description}</span>
                                </button>
                              );
                            })}
                          </div>
                        </details>
                      ) : null}
                    </details>
                  );
                })}
              </div>
            </details>
          );
        })}
      </div>

      {scan.questionsToInvestigate.length > 0 ? (
        <div className="p4r1-lineage-questions">
          <b>Questions worth researching or discussing next</b>
          <ul>
            {scan.questionsToInvestigate.map((question) => <li key={question}>{question}</li>)}
          </ul>
        </div>
      ) : null}
      {error ? <p className="p4r1-error" role="status">{error}</p> : null}
    </section>
  );
}

function ChapterReviewPanel({
  map,
  busy,
  needsCheckpoint,
  progress,
  error,
  onRead,
  onCheckpointAndRead,
  onField,
  onWrite,
  onEdit,
  scorecard,
  previousScorecard,
  previousScoreRevision,
  scoreBusy,
  scoreError,
  minimalPath,
  minimalPathBusy,
  minimalPathError,
  bookFit,
  bookFitBusy,
  bookFitError,
  movement,
  movementBusy,
  movementError,
  onBookFit,
  onMovement,
  onScore,
  onMinimalPath,
}: {
  map: WholeManuscriptAttentionMap | null;
  busy: boolean;
  needsCheckpoint: boolean;
  progress: string | null;
  error: string | null;
  onRead: () => void;
  onCheckpointAndRead: () => void;
  onField: (field: DevelopField) => void;
  onWrite: () => void;
  onEdit: (itemId: string, sectionId: string, source: 'chapter-review' | 'minimal-path') => void;
  scorecard: WholeManuscriptAttentionMap | null;
  previousScorecard: WholeManuscriptAttentionMap | null;
  previousScoreRevision: number | null;
  scoreBusy: boolean;
  scoreError: string | null;
  minimalPath: WholeManuscriptAttentionMap | null;
  minimalPathBusy: boolean;
  minimalPathError: string | null;
  bookFit: WholeManuscriptAttentionMap | null;
  bookFitBusy: boolean;
  bookFitError: string | null;
  movement: WholeManuscriptAttentionMap | null;
  movementBusy: boolean;
  movementError: string | null;
  onBookFit: () => void;
  onMovement: () => void;
  onScore: () => void;
  onMinimalPath: () => void;
}) {
  if (!map) {
    return (
      <section className="fr-card p4r1-chapter-review" data-chapter-review="empty">
        <span className="p4r1-eyebrow">Start here</span>
        <h3>Let MAIA read this chapter.</h3>
        <p>
          She’ll tell you what she thinks the chapter is doing, what is already working,
          and where she would focus next. No jargon. Nothing changes.
        </p>
        {needsCheckpoint ? (
          <div className="p4r1-chapter-read-snapshot">
            <p>
              This chapter has changed since the last reading snapshot. Save the current draft so
              MAIA reads exactly what is on the page now. Your words will not change.
            </p>
            <button
              type="button"
              className="p4r1-commission"
              disabled={busy}
              onClick={onCheckpointAndRead}
            >
              {busy ? (progress ?? 'Saving the current draft…') : 'Save current draft & read'}
            </button>
          </div>
        ) : (
          <button type="button" className="p4r1-commission" disabled={busy} onClick={onRead}>
            {busy ? (progress ?? 'MAIA is reading the chapter…') : 'Read this chapter'}
          </button>
        )}
        {error ? <p className="p4r1-error" role="status">{error}</p> : null}
      </section>
    );
  }

  const byBand = (band: string) => map.items.find((item) => item.band === band) ?? null;
  const strength = byBand('begin-here');
  const grasp = byBand('next');
  const friction = byBand('later');
  const start = byBand('watch');

  return (
    <section className="fr-card p4r1-chapter-review" data-chapter-review="ready">
      <span className="p4r1-eyebrow">MAIA read the chapter</span>
      {strength ? (
        <div className="p4r1-chapter-review-lead">
          <h3>{strength.label}</h3>
          <p>{strength.notice}</p>
          <small>{strength.whyItMatters}</small>
        </div>
      ) : null}

      {grasp ? (
        <div className="p4r1-chapter-review-point">
          <b>What I think this chapter is doing</b>
          <p>{grasp.notice}</p>
        </div>
      ) : null}

      {friction ? (
        <div className="p4r1-chapter-review-point">
          <b>What may need attention</b>
          <p>{friction.notice}</p>
        </div>
      ) : null}

      {start ? (
        <div className="p4r1-chapter-review-point">
          <b>Where I’d start</b>
          <p>{start.notice}</p>
        </div>
      ) : null}

      <div className="p4r1-chapter-review-actions">
        <button type="button" disabled={bookFitBusy} onClick={onBookFit}>
          {bookFitBusy ? 'Reading the book around this chapter…' : 'How does this chapter fit the book?'}
        </button>
        <button type="button" disabled={movementBusy} onClick={onMovement}>
          {movementBusy ? 'Looking at the chapter’s movement…' : 'Show me the chapter’s movement'}
        </button>
        <button type="button" disabled={minimalPathBusy} onClick={onMinimalPath}>
          {minimalPathBusy ? 'Finding the highest-leverage changes…' : 'Show me what to strengthen'}
        </button>
        {start?.sectionIds[0] ? (
          <button
            type="button"
            className="p4r1-chapter-review-primary"
            onClick={() => onEdit(start.id, start.sectionIds[0]!, 'chapter-review')}
          >
            Show me an edited version
          </button>
        ) : (
          <button type="button" className="p4r1-chapter-review-primary" onClick={onWrite}>Work on the writing</button>
        )}
        {!scorecard ? (
          <button type="button" disabled={scoreBusy} onClick={onScore}>
            {scoreBusy ? 'Building scorecard…' : 'Chapter scorecard'}
          </button>
        ) : null}
        {scorecard ? (
          <button type="button" disabled={minimalPathBusy} onClick={onMinimalPath}>
            {minimalPathBusy ? 'Finding the smallest high-leverage changes…' : 'Minimal path to 5/5'}
          </button>
        ) : null}
      </div>

      {bookFitError ? <p className="p4r1-error" role="status">{bookFitError}</p> : null}
      {bookFit ? (
        <section className="p4r1-chapter-expansion" data-chapter-book-fit>
          <span className="p4r1-eyebrow">In the book</span>
          {bookFit.items.map((item) => (
            <div key={item.id}>
              <b>{item.label}</b>
              <p>{item.notice}</p>
            </div>
          ))}
          <details><summary>Why MAIA thinks this</summary>{bookFit.items.map((item) => <p key={item.id}>{item.whyItMatters}</p>)}</details>
        </section>
      ) : null}

      {movementError ? <p className="p4r1-error" role="status">{movementError}</p> : null}
      {movement ? (
        <section className="p4r1-chapter-expansion" data-chapter-movement>
          <span className="p4r1-eyebrow">Inside the chapter</span>
          {movement.items.map((item) => (
            <div key={item.id}>
              <b>{item.label}</b>
              <p>{item.notice}</p>
            </div>
          ))}
          <details><summary>Why MAIA thinks this</summary>{movement.items.map((item) => <p key={item.id}>{item.whyItMatters}</p>)}</details>
        </section>
      ) : null}

      {scoreError ? <p className="p4r1-error" role="status">{scoreError}</p> : null}
      {scorecard ? (() => {
        const dimensions = ['Clarity', 'Coherence', 'Reader orientation', 'Voice', 'Momentum'];
        const scored = scorecard.items.filter((item) => dimensions.includes(item.label));
        const extras = scorecard.items.filter((item) => !dimensions.includes(item.label));
        return (
          <div className="p4r1-chapter-scorecard" data-chapter-scorecard>
            <div className="p4r1-chapter-scorecard-head">
              <b>Chapter scorecard</b>
              <span>Optional craft guide · not a grade · fixed to this chapter revision</span>
            </div>
            {scored.map((item) => {
              const score = item.notice.match(/^([1-5]\/5)\b/)?.[1] ?? '—';
              return (
                <details key={item.id}>
                  <summary>
                    <b>{item.label}</b>
                    <span>{score}</span>
                  </summary>
                  <p>{item.notice}</p>
                  <small>{item.whyItMatters}</small>
                </details>
              );
            })}
            {extras.length > 0 ? (
              <details className="p4r1-chapter-scorecard-extra">
                <summary>Other thing MAIA noticed</summary>
                {extras.map((item) => (
                  <div key={item.id}>
                    <b>{item.label}</b>
                    <p>{item.notice}</p>
                    <small>{item.whyItMatters}</small>
                  </div>
                ))}
              </details>
            ) : null}
            {previousScorecard ? (
              <section className="p4r1-score-comparison" data-chapter-score-comparison>
                <div>
                  <b>Since the previous saved chapter revision</b>
                  <span>This is a craft comparison, not a grade{previousScoreRevision !== null ? ` · previous revision ${previousScoreRevision}` : ''}.</span>
                </div>
                {dimensions.map((dimension) => {
                  const currentItem = scorecard.items.find((item) => item.label === dimension);
                  const previousItem = previousScorecard.items.find((item) => item.label === dimension);
                  const currentScore = Number(currentItem?.notice.match(/^([1-5])\/5\b/)?.[1] ?? NaN);
                  const previousScore = Number(previousItem?.notice.match(/^([1-5])\/5\b/)?.[1] ?? NaN);
                  if (!Number.isFinite(currentScore) || !Number.isFinite(previousScore)) return null;
                  const movement = currentScore > previousScore
                    ? 'Moved upward on this rubric.'
                    : currentScore < previousScore
                      ? 'Worth another look; the revision may have traded something here.'
                      : 'Held steady.';
                  return (
                    <article key={dimension}>
                      <b>{dimension}</b>
                      <span>{previousScore}/5 → {currentScore}/5</span>
                      <small>{movement}</small>
                    </article>
                  );
                })}
              </section>
            ) : null}
          </div>
        );
      })() : null}

      {minimalPathError ? <p className="p4r1-error" role="status">{minimalPathError}</p> : null}
      {minimalPath ? (
        <section className="p4r1-chapter-expansion p4r1-minimal-path" data-chapter-minimal-path>
          <span className="p4r1-eyebrow">Minimal path to 5/5</span>
          <h4>Start with the few changes that do the most work.</h4>
          <p>Light and moderate edits first. Major rewriting only if a smaller move cannot solve the problem.</p>
          {minimalPath.items.map((item) => (
            <article key={item.id}>
              <b>{item.label}</b>
              <p>{item.notice}</p>
              <small>{item.whyItMatters}</small>
              {item.sectionIds[0] ? (
                <button
                  type="button"
                  className="p4r1-minimal-path-action"
                  onClick={() => onEdit(item.id, item.sectionIds[0]!, 'minimal-path')}
                >
                  Work on this →
                </button>
              ) : null}
            </article>
          ))}
        </section>
      ) : null}

      <details className="p4r1-chapter-review-details">
        <summary>Why MAIA thinks this</summary>
        {map.items.map((item) => (
          <div key={item.id}>
            <b>{item.label}</b>
            <p>{item.whyItMatters}</p>
          </div>
        ))}
      </details>

      {error ? <p className="p4r1-error" role="status">{error}</p> : null}
    </section>
  );
}

function AttentionMapPanel({
  map,
  busy,
  progress,
  error,
  selectedItemId,
  onCommission,
  onShow,
  onWork,
  onDiscuss,
}: {
  map: WholeManuscriptAttentionMap | null;
  busy: boolean;
  progress: string | null;
  error: string | null;
  selectedItemId: string | null;
  onCommission: () => void;
  onShow: (itemId: string, sectionId: string) => void;
  onWork: (itemId: string, sectionId: string) => void;
  onDiscuss: (item: AttentionItem) => void;
}) {
  const [pace, setPace] = useState<WorkingPace>(DEFAULT_WORKING_STYLE.pace);
  const [cursor, setCursor] = useState(0);

  useEffect(() => {
    const sync = () => setPace(readWorkingStyle().pace);
    sync();
    window.addEventListener('writers-studio-working-style-changed', sync as EventListener);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('writers-studio-working-style-changed', sync as EventListener);
      window.removeEventListener('storage', sync);
    };
  }, []);

  useEffect(() => {
    setCursor(0);
  }, [map?.commissionedAt]);

  if (!map) {
    return (
      <section className="fr-card p4r1-attention-map p4r1-editorial-pass" data-editorial-pass="empty">
        <span className="p4r1-eyebrow">Edit with MAIA</span>
        <h3>Let MAIA go through the manuscript with you.</h3>
        <p>
          MAIA can read the whole current manuscript, find the places where an edit may help,
          and bring them to you in order. She can offer revision directions and alternate wording.
          You decide what, if anything, to use.
        </p>
        <button type="button" className="p4r1-commission p4r1-editorial-pass-start" disabled={busy} onClick={onCommission}>
          {busy ? (progress ?? 'MAIA is reading through the manuscript…') : 'Start an editorial pass'}
        </button>
        <p className="p4r1-editorial-pass-boundary">
          Nothing is changed or applied while she reads. Your Revision latitude still governs how far any proposed edit may go.
        </p>
        {error ? <p className="p4r1-error" role="status">{error}</p> : null}
      </section>
    );
  }

  const items = map.items.filter((item) => item.sectionIds.length > 0);
  const safeCursor = items.length === 0 ? 0 : Math.min(cursor, items.length - 1);
  const windowSize = pace === 'guided' ? 3 : 1;
  const shownItems = pace === 'mapped'
    ? items
    : items.slice(safeCursor, safeCursor + windowSize);
  const canAdvance = pace !== 'mapped' && items.length > windowSize;

  const advance = () => {
    if (items.length === 0) return;
    const step = pace === 'guided' ? 3 : 1;
    setCursor((current) => (current + step) % items.length);
  };

  return (
    <section className="fr-card p4r1-attention-map p4r1-editorial-pass" data-editorial-pass="ready">
      <div className="p4r1-editorial-pass-head">
        <div>
          <span className="p4r1-eyebrow">Editorial pass</span>
          <h3>Work through the manuscript, one edit at a time.</h3>
          <p>
            MAIA has read across the current manuscript. Open any suggestion to see the exact passage
            and ask for edit options. Nothing changes until you explicitly apply a version.
          </p>
        </div>
        <span className="p4r1-editorial-pass-pace">{PACE_COPY[pace].label}</span>
      </div>

      {items.length === 0 ? (
        <p className="p4r1-empty">MAIA did not find an evidenced place to bring forward for editing in this pass.</p>
      ) : (
        <div className="p4r1-editorial-pass-items">
          {shownItems.map((item, shownIndex) => {
            const sectionId = item.sectionIds[0]!;
            const absoluteIndex = pace === 'mapped' ? items.indexOf(item) : safeCursor + shownIndex;
            return (
              <article
                key={item.id}
                id={'attention-' + item.id}
                className="p4r1-editorial-pass-item"
                data-attention-item={item.id}
                data-attention-return={selectedItemId === item.id ? 'true' : undefined}
              >
                <span className="p4r1-eyebrow">Suggestion {absoluteIndex + 1} of {items.length}</span>
                <h4>{item.label}</h4>
                <p>{item.notice}</p>
                <div className="p4r1-editorial-pass-actions">
                  <button type="button" className="p4r1-editorial-pass-primary" onClick={() => onWork(item.id, sectionId)}>
                    Show edit options
                  </button>
                  <button type="button" onClick={() => onDiscuss(item)}>Talk first</button>
                  <button type="button" onClick={() => onShow(item.id, sectionId)}>See in manuscript</button>
                </div>
                <details className="p4r1-attention-evidence">
                  <summary>Why MAIA brought this forward</summary>
                  <div>
                    <p>{item.whyItMatters}</p>
                    {item.uncertainty ? <p><b>What remains uncertain:</b> {item.uncertainty}</p> : null}
                    <details>
                      <summary>Evidence · {item.evidence.length}</summary>
                      <div className="p4r1-attention-evidence-list">
                        {item.evidence.map((ref) => (
                          <blockquote key={`${ref.readingId}:${ref.observationKey}`}>
                            <span>{ref.lens}</span>
                            <p>{ref.observation}</p>
                          </blockquote>
                        ))}
                      </div>
                    </details>
                  </div>
                </details>
              </article>
            );
          })}
        </div>
      )}

      {canAdvance ? (
        <button type="button" className="p4r1-noticing-next p4r1-editorial-pass-next" onClick={advance}>
          {pace === 'intimate' ? 'Next edit suggestion' : 'Next suggestions'}
        </button>
      ) : null}

      <details className="p4r1-editorial-pass-map">
        <summary>See the full editorial map</summary>
        <div>
          {([
            ['begin-here', 'Begin here'],
            ['next', 'Next'],
            ['later', 'Later'],
            ['watch', 'Watch'],
          ] as const).map(([bandId, label]) => {
            const bandItems = items.filter((item) => item.band === bandId);
            if (bandItems.length === 0) return null;
            return (
              <div key={bandId} className="p4r1-attention-band">
                <h4>{label}</h4>
                {bandItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      const index = items.findIndex((candidate) => candidate.id === item.id);
                      setCursor(Math.max(0, index));
                    }}
                  >
                    <b>{item.label}</b>
                    <span>{item.scale.replace('-', ' ')}</span>
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      </details>
    </section>
  );
}

/** The depth an observation button asks for, carried as responseStyle rather than as words (Q2). */
function starterStyle(prompt: string) {
  const key = (Object.keys(OBSERVATION_STARTERS) as ObservationStarter[])
    .find((k) => OBSERVATION_STARTERS[k].words === prompt);
  return key ? OBSERVATION_STARTERS[key].responseStyle : undefined;
}

/**
 * Design 1B: scroll to a Develop control, opening "More ways to explore" for the
 * editorial pass. It never presses anything. Panels may load after a change of
 * field, so it looks a few times and then gives up quietly. Returns a cancel.
 */
function revealStudioPlace(target: string): () => void {
  let tries = 0;
  const timer = window.setInterval(() => {
    tries += 1;
    if (target === 'editorial-pass') {
      const more = document.querySelector<HTMLDetailsElement>('details.p4r1-develop-more');
      if (more) more.open = true;
    }
    const el = document.querySelector(target === 'editorial-pass' ? '[data-editorial-pass]' : '[data-chapter-review]');
    if (el || tries >= 20) {
      window.clearInterval(timer);
      el?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    }
  }, 250);
  return () => window.clearInterval(timer);
}

export default function P4R1DevelopView(props: P4R1DevelopViewProps) {
  /* MAIA's column at rest is her name, one line and one box, as in Write (founder 2026-12-14). The rest is behind •••, per Work. */
  const [maiaMoreWorkId, setMaiaMoreWorkId] = useState<string | null>(null);
  const maiaMoreOpen = maiaMoreWorkId !== null && maiaMoreWorkId === (props.work?.id ?? null);
  const [maiaExpanded, setMaiaExpanded] = useState(false);
  /* MAIA's column is moved and blurred with CSS, which would hold a fixed panel inside it; while larger, the column lets go. */
  useEffect(() => {
    const root = typeof document === 'undefined' ? null : document.querySelector('.fr-root');
    if (!root) return;
    if (maiaExpanded) root.setAttribute('data-maia-expanded', 'true'); else root.removeAttribute('data-maia-expanded');
    const column = root.querySelector<HTMLElement>('.fr-maia');
    if (maiaExpanded && column) {
      for (const p of ['transform', 'backdrop-filter', '-webkit-backdrop-filter', 'filter']) column.style.setProperty(p, 'none', 'important');
    }
    return () => {
      root.removeAttribute('data-maia-expanded');
      if (column) for (const p of ['transform', 'backdrop-filter', '-webkit-backdrop-filter', 'filter']) column.style.removeProperty(p);
    };
  }, [maiaExpanded]);
  const livePathname = usePathname() ?? '/dev/writers-studio-p4r1';
  const liveSearchParams = useSearchParams();
  const liveSearch = liveSearchParams?.toString() ?? '';
  const sourceIntakeHref = '/writers-studio/sources?returnTo=' + encodeURIComponent(
    livePathname + (liveSearch ? '?' + liveSearch : ''),
  );
  const [selectedObservationKey, setSelectedObservationKey] = useState<string | null>(
    props.reading?.observations[0]?.key ?? null,
  );
  const [talking, setTalking] = useState(false);
  const [dialoguePrompt, setDialoguePrompt] = useState('');

  /* Design 1B: arriving from a control MAIA offered (#read-this-chapter or
     #editorial-pass). Only scrolls to the control; it never presses anything. */
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const target = window.location.hash.slice(1);
    if (target !== 'read-this-chapter' && target !== 'editorial-pass') return;
    return revealStudioPlace(target);
  }, []);
  /* Design 1B inside Develop: MAIA's button in this room's Work conversation.
     Back to Overview, then reveal the control; the conversation stays open. */
  const stopReveal = useRef<(() => void) | null>(null);
  useEffect(() => () => stopReveal.current?.(), []);
  const { onField } = props;
  const onStudioPlace = useCallback((place: StudioPlace) => {
    onField('overview');
    stopReveal.current?.();
    stopReveal.current = revealStudioPlace(STUDIO_PLACE_HASH[place]);
  }, [onField]);
  // No speculative Work-level MAIA request just because the room opened.
  // A member's Talk gesture creates the conversation, not navigation.
  const workConversationScope = JSON.stringify([props.work?.id ?? null, props.manuscriptId]);
  const [workConversationState, setWorkConversationState] = useState(() => ({
    scope: workConversationScope, open: false, starter: '',
  }));
  // Scope is checked during render: a new Work must never receive even one
  // frame of the previous Work's starter or open conversation state.
  const workTalking = workConversationState.scope === workConversationScope && workConversationState.open;
  const attentionConversationDraft = workConversationState.scope === workConversationScope ? workConversationState.starter : '';
  const setWorkTalking = (open: boolean) => setWorkConversationState(previous => ({
    scope: workConversationScope, open,
    starter: previous.scope === workConversationScope ? previous.starter : '',
  }));
  const setAttentionConversationDraft = (starter: string) => setWorkConversationState(previous => ({
    scope: workConversationScope,
    open: previous.scope === workConversationScope && previous.open, starter,
  }));
  useEffect(() => {
    setWorkConversationState(previous => previous.scope === workConversationScope
      ? previous : { scope: workConversationScope, open: false, starter: '' });
  }, [workConversationScope]);
  /* what MAIA was handed for the last answer on the Develop stage (ids + headings only); null until the first answer */
  /* the kind the WRITER declared (null = not declared, undefined = could not be read); never inferred */
  const [workKind, setWorkKind] = useState<WorkKind | null | undefined>(null);
  const stageWorkId = props.work?.id ?? null;
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_WS_DEVELOP_STAGE !== '1' || !stageWorkId) return;
    let live = true;
    void getWorkKindClient(stageWorkId).then((k) => { if (live) setWorkKind(k); });
    return () => { live = false; };
  }, [stageWorkId]);
  /* the writer's plan for this manuscript: loaded on return, made only by the writer's gesture */
  const [planView, setPlanView] = useState<PlanView | null>(null);
  const [planBusy, setPlanBusy] = useState(false);
  const [planNote, setPlanNote] = useState<string | null>(null);
  /* the session posture could not be read: offer the writer's own choice in place (SessionPostureChoice), never a guess */
  const [planNeedsPosture, setPlanNeedsPosture] = useState(false);
  const stageManuscriptId = props.manuscriptId;
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_WS_DEVELOP_STAGE !== '1' || !stageManuscriptId) return;
    let live = true;
    void fetchPlan(stageManuscriptId).then((v) => { if (live && v) setPlanView(v); });
    return () => { live = false; };
  }, [stageManuscriptId]);
  const makePlan = async (ask: string): Promise<boolean> => {
    const posture = readCurrentSanctuaryPosture();
    if (!posture.resolved || posture.sanctuary) {
      setPlanNote(posture.resolved ? 'Sanctuary is on, so MAIA is not reading your work and cannot make a plan.' : 'No plan was made yet: choose how MAIA holds this session, then press Make a plan again.');
      setPlanNeedsPosture(!posture.resolved);
      return false;
    }
    setPlanBusy(true); setPlanNote(null);
    const r = await makePlanClient(stageManuscriptId, ask);
    setPlanBusy(false);
    if (r.ok) { setPlanView(r.view); setLastRead(r.read); if (r.dropped > 0) setPlanNote(`${r.dropped} suggested step${r.dropped === 1 ? ' was' : 's were'} left out because ${r.dropped === 1 ? 'it' : 'they'} did not point at wording actually in your chapter.`); return true; }
    setPlanNote(keepRefusalCopy(r.refusal) ?? (r.refusal === 'permission_required' ? 'A plan across chapters needs your permission for MAIA to read your saved work. Choose “Let MAIA read my saved work” under More → What MAIA can read, or ask MAIA, then try again.' : r.detail ?? 'MAIA could not make a plan just now. Nothing was changed.'));
    return false;
  };
  /* Design 1B amendment 2 · the writer clicked one of MAIA's acting offers in the stage conversation. Only that click lands here. */
  const studioAct = async (act: StudioAct): Promise<{ ok: true; text: string } | { ok: false; message: string }> => {
    // Navigation inside Develop: nothing is written, so it is not a Sanctuary question.
    if (act.id === 'show') { setStageOpenAt({ place: act.place, n: Date.now() }); return { ok: true, text: 'Opened under More.' }; }
    if (act.id === 'go-chapter') {
      const sec = props.sections.find((x) => x.draftSectionId === act.sectionId);
      if (!sec) return { ok: false, message: 'That chapter is not in this Work. Nothing was changed.' };
      selectManuscriptLocus(sec.draftSectionId);
      return { ok: true, text: `You are at ${sec.heading?.trim() || 'that chapter'}.` };
    }
    const posture = readCurrentSanctuaryPosture();
    if (!posture.resolved || posture.sanctuary) return { ok: false, message: 'Sanctuary is on, so that is not done here. Nothing was changed.' };
    if (!props.work || !stageManuscriptId) return { ok: false, message: 'This Work is not ready for that yet. Nothing was changed.' };
    if (act.id === 'grant-reading') {
      const r = await setReadScope(stageManuscriptId, { action: 'grant', level: act.level });
      if (r && 'refused' in r) return { ok: false, message: keepRefusalCopy(r.refused) ?? 'That permission could not be given just now. Nothing was changed.' };
      if (!r) return { ok: false, message: 'That permission could not be given just now. Nothing was changed.' };
      return { ok: true, text: `MAIA may now read your saved ${r.level === 'work' ? 'work' : 'chapter'} while you talk. Ask her again. You can stop it any time under More → What MAIA can read.` };
    }
    if (act.id === 'make-plan') {
      return (await makePlan(act.ask))
        ? { ok: true, text: 'Your plan is ready under More. Nothing in your writing changed.' }
        : { ok: false, message: 'No plan was made. Under More you can see why.' };
    }
    if (act.id === 'note-settled') {
      const r = await settleDecisionNote(props.work.id, act.words, { room: 'develop' });
      return r.ok ? { ok: true, text: 'Noted, in your words. You can see or withdraw it under More → What you have settled.' }
        : { ok: false, message: keepRefusalCopy(r.refusal) ?? 'That could not be noted just now. Nothing was recorded.' };
    }
    /* Founder walk 2026-12-15: "Take me there." The words MAIA quoted must occur exactly once in that chapter, or nothing moves and
       the writer is asked; then the whole paragraph around them is held in Write with what she found carried as a draft there.
       Nothing in the book changes until the writer accepts a revision on the page. */
    if (act.id === 'go-passage') {
      const sec = props.sections.find((x) => x.draftSectionId === act.sectionId);
      if (!sec) return { ok: false, message: 'That passage is not in a chapter of this Work. Ask MAIA which chapter she means. Nothing was changed.' };
      const body = sec.body ?? '';
      const at = locateAnchor(body, act.words);
      const where = sec.heading?.trim() || 'that chapter';
      if (!at.ok) return { ok: false, message: at.reason === 'ambiguous'
        ? `Those words appear more than once in ${where}. Ask MAIA for a longer quotation so the right passage is found. Nothing was changed.`
        : `Those exact words were not found in ${where}. Ask MAIA to quote the passage again. Nothing was changed.` };
      const from = Math.max(body.lastIndexOf('\n', at.start - 1) + 1, 0);
      const endNl = body.indexOf('\n', at.end);
      const paragraph = body.slice(from, endNl < 0 ? body.length : endNl).trim();
      const held = paragraph && locateAnchor(body, paragraph).ok ? paragraph : at.text;
      try {
        window.sessionStorage.setItem(PASSAGE_HANDOFF_KEY(stageManuscriptId), encodePassageHandoff({ sectionId: sec.draftSectionId, text: held }));
        if (act.carry.trim()) window.sessionStorage.setItem(STEP_BACK_RETURN_KEY(stageManuscriptId), encodeStepBackReturn({ discovery: act.carry, at: Date.now() }));
        window.sessionStorage.removeItem(STEP_BACK_KEY(stageManuscriptId));
      } catch { return { ok: false, message: 'The passage could not be opened just now. Nothing was changed.' }; }
      try { window.dispatchEvent(new Event(PASSAGE_HANDOFF_EVENT)); } catch { /* a fresh mount reads the key */ }
      setStepBack(null);
      if (props.onReturnToPassage) props.onReturnToPassage({ sectionId: sec.draftSectionId, editorialThread: null, relationship: null });
      else navigateMode('write');
      return { ok: true, text: `Taking you to ${where}.` };
    }
    // open-desk: navigation only. The exact words go to Write, which holds them only if they occur once in the saved chapter.
    const sid = stageSection?.draftSectionId ?? props.currentSectionId;
    if (act.words && sid) {
      try { window.sessionStorage.setItem(PASSAGE_HANDOFF_KEY(stageManuscriptId), encodePassageHandoff({ sectionId: sid, text: act.words })); } catch { /* Write then opens the chapter only */ }
      try { window.dispatchEvent(new Event(PASSAGE_HANDOFF_EVENT)); } catch { /* a fresh mount reads the key */ }
    }
    navigateMode('write');
    return { ok: true, text: act.words ? 'Opening the passage desk in Write.' : 'Opening the chapter in Write; select the passage you want to work on.' };
  };
  const editPlan = async (edits: import('@/lib/writersStudio/developmentPlan').StepEdit[]) => {
    const id = planView?.plan?.id; if (!id) return;
    const plan = await editPlanClient(stageManuscriptId, id, edits);
    if (plan) setPlanView((v) => (v ? { ...v, plan } : v)); else setPlanNote('That could not be saved just now. Your plan is as it was.');
  };
  const deletePlan = async () => {
    const id = planView?.plan?.id; if (!id || !stageManuscriptId) return;
    if (await deletePlanClient(stageManuscriptId, id)) { setPlanView({ plan: null, staleStepIds: [], unverifiedStepIds: [], events: {}, verdict: true, decisionsChanged: false }); setPlanNote('The plan and its earlier versions are deleted. Your manuscript was not touched.'); }
    else setPlanNote('The plan could not be deleted just now. Nothing was changed.');
  };
  /** A plan step -> the passage desk. Leaves an id for Write and goes there. Changes nothing itself: no status, no manuscript. */
  const workOnStep = (stepId: string) => {
    if (!stageManuscriptId) return;
    // Say a known refusal HERE, beside the step, instead of sending the writer somewhere to find nothing. Write re-checks authoritatively.
    if (planView && !planView.verdict) { setPlanNote(HANDOFF_REFUSAL_COPY.no_verdict.replace(' The chapter is open; select the passage you mean.', '')); return; }
    if (planView?.staleStepIds.includes(stepId)) { setPlanNote(HANDOFF_REFUSAL_COPY.changed.replace(' The chapter is open; check it, then', ' Check the chapter, then')); return; }
    if (planView?.decisionsChanged === true) { setPlanNote(HANDOFF_REFUSAL_COPY.decisions_changed); return; }
    if (planView?.unverifiedStepIds.includes(stepId)) { setPlanNote(HANDOFF_REFUSAL_COPY.unverified.replace(' The chapter is open; check it, then', ' Check the chapter, then')); return; }
    setPlanNote(null);
    try { window.sessionStorage.setItem(PLAN_HANDOFF_KEY(stageManuscriptId), stepId); } catch { /* without it Write opens the chapter only */ }
    // ⛔ No status change here: only a hand-off Write actually completes may mark the step 'working'.
    try { window.dispatchEvent(new Event(PLAN_HANDOFF_EVENT)); } catch { /* fresh mount reads the key */ }
    navigateMode('write');
  };
  const [lastRead, setLastRead] = useState<readonly { sectionId: string; label: string | null }[] | null>(null);
  /* The stage conversation has turns on screen: the notices above it go to one line each so MAIA's words have the room (2026-12-03). */
  const [stageTalking, setStageTalking] = useState(false);
  const [stageOpenAt, setStageOpenAt] = useState<{ place: string; n: number } | null>(null);
  /* Complete Develop Experience (founder "Build it", 2026-12-15): the passage MAIA's reply turns on, anywhere in the book. The stage
     opens its chapter and lights it; the writer never has to find it. */
  const [stageLight, setStageLight] = useState<{ sectionId: string; exact: string; n: number } | null>(null);
  const [railSelectionId, setRailSelectionId] = useState<string | null>(null);
  const [stubDismissedFor, setStubDismissedFor] = useState<string | null>(null);

  const navigateMode: P4R1DevelopViewProps['onMode'] = (mode) => {
    if (requestConversationDeparture()) props.onMode(mode);
  };
  const openReading: P4R1DevelopViewProps['onReading'] = (readingId) => {
    if (!requestConversationDeparture()) return;
    setWorkTalking(false);
    props.onReading(readingId);
  };
  const prepareWriting = () => {
    if (props.preparing || !requestConversationDeparture()) return;
    setWorkTalking(false);
    setAttentionConversationDraft('');
    props.onPrepare();
  };

  // Founder-accepted R6: Focused by default; Guided and Full only on request.
  // This changes the density of UI, not reader authority or available evidence.
  const [developView, setDevelopView] = useState<StudioDepth>('focused');
  // Density spec §10 R2-R3: one setting per writer (and per Work while a temporary choice
  // is in effect), read by both Develop render paths.
  const densityWorkId = props.work?.id ?? null;
  useEffect(() => {
    setDevelopView(readStudioPresentation({ workId: densityWorkId }).depth);
    return subscribeStudioPresentation(next => setDevelopView(next.depth), { workId: densityWorkId });
  }, [densityWorkId]);
  /* EA acceptance walk 2026-11-11: with the stage on, "More ways to explore" changed only the depth preference, which the stage never
     consulted — so the writer stayed on the stage and the Develop map (lens tabs, editorial pass) was unreachable. Leaving the stage is its
     own explicit choice: it is NOT inferred from the depth preference, so a writer whose preference is already "Full" still opens on the work. */
  const [leftStage, setLeftStage] = useState(false);
  const [stagePlaced, setStagePlaced] = useState<{ text: string; n: number }>({ text: '', n: 0 });
  const [stageAsked, setStageAsked] = useState<{ n: number; words: string } | null>(null);
  const askOnStage = (words: string) => setStageAsked((p) => ({ n: (p?.n ?? 0) + 1, words }));

  /* ⭐ WRITE ↔ DEVELOP (founder 2026-12-15, lib/writersStudio/stepBack.ts). Arriving from a passage: the Work conversation opens
     with THEIR passage and question as a draft they send. "Back to my passage" returns to the same words and conversation, with
     MAIA's latest kept reply carried as a draft there. ⛔ Nothing is sent, saved or read wider by the crossing itself. */
  const [stepBack, setStepBack] = useState<StepBack | null>(null);
  const latestReplyRef = useRef<string | null>(null);
  const onLatestReply = useCallback((text: string | null) => { latestReplyRef.current = text; }, []);
  useEffect(() => {
    /* Wait for the Work: the conversation's starter is scoped to it, so offering before it loads would be dropped. */
    if (typeof window === 'undefined' || !props.work?.id) return;
    let raw: string | null = null;
    try { raw = window.sessionStorage.getItem(STEP_BACK_KEY(stageManuscriptId)); } catch { /* none */ }
    const sb = decodeStepBack(raw);
    if (!sb) { try { window.sessionStorage.removeItem(STEP_BACK_KEY(stageManuscriptId)); } catch { /* ignore */ } return; }
    setStepBack(sb);
    if (sb.question !== '__placed__') {
      const draft = stepBackDraft(sb.text, sb.question);
      setStagePlaced((p) => ({ text: draft, n: p.n + 1 }));
      setWorkConversationState({ scope: workConversationScope, open: true, starter: draft });
      /* Offer the draft once; a reload keeps the way back but does not offer it again. */
      try { window.sessionStorage.setItem(STEP_BACK_KEY(stageManuscriptId), JSON.stringify({ ...sb, question: '__placed__' })); } catch { /* ignore */ }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stageManuscriptId, props.work?.id]);
  const returnToPassage = () => {
    if (!stepBack || !requestConversationDeparture()) return;
    try {
      window.sessionStorage.setItem(PASSAGE_HANDOFF_KEY(stageManuscriptId), encodePassageHandoff({ sectionId: stepBack.sectionId, text: stepBack.text }));
      const found = latestReplyRef.current;
      if (found && found.trim()) window.sessionStorage.setItem(STEP_BACK_RETURN_KEY(stageManuscriptId), encodeStepBackReturn({ discovery: found, at: Date.now() }));
      window.sessionStorage.removeItem(STEP_BACK_KEY(stageManuscriptId));
    } catch { /* Write then opens the chapter only */ }
    try { window.dispatchEvent(new Event(PASSAGE_HANDOFF_EVENT)); } catch { /* a fresh mount reads the key */ }
    const to = { sectionId: stepBack.sectionId, editorialThread: stepBack.editorialThread, relationship: stepBack.relationship };
    setStepBack(null);
    if (props.onReturnToPassage) props.onReturnToPassage(to); else props.onMode('write');
  };
  const stepBackBar = stepBack ? (
    <div className="ws-step-back-bar" data-step-back-bar role="note">
      <span>You stepped back from <em>“{stepBack.text.length > 60 ? `${stepBack.text.slice(0, 60).replace(/\s+\S*$/, '')}…` : stepBack.text}”</em></span>
      <button type="button" data-step-back-return onClick={returnToPassage}>Back to my passage</button>
    </div>
  ) : null;
  /* MAIA reads the opened chapter by herself — under the writer's standing read permission only (see stageReading below). */
  const autoReadAsked = useRef<Set<string>>(new Set());
  const latestReview = useRef({ review: props.chapterReview, busy: props.chapterReviewBusy, error: props.chapterReviewError });
  latestReview.current = { review: props.chapterReview, busy: props.chapterReviewBusy, error: props.chapterReviewError };
  const stageOn = process.env.NEXT_PUBLIC_WS_DEVELOP_STAGE === '1' && props.field === 'overview' && !leftStage
    && Boolean(props.work) && !props.preparing && props.sections.length > 0;
  const autoReadKey = props.chapterScope ? `${props.manuscriptId}:${props.chapterScope.fromSectionId}` : null;
  const { onReadChapter } = props;
  useEffect(() => {
    /* Off unless NEXT_PUBLIC_WS_AUTO_READ=1: an automatic reading is a paid model job, so it waits for a cost ceiling and owner
       review (review of #2215, 2026-11-11). Until then she reads when the writer asks. */
    if (process.env.NEXT_PUBLIC_WS_AUTO_READ !== '1') return;
    if (!stageOn || !autoReadKey || autoReadAsked.current.has(autoReadKey)) return;
    if (props.chapterReview || props.chapterReviewBusy || props.chapterReviewError) return;
    let cancelled = false;
    const t = window.setTimeout(() => {
      void getReadScope(props.manuscriptId).then((scope) => {
        if (cancelled || !scope) return;                       // no standing permission (or it could not be read): she waits to be asked
        const posture = readCurrentSanctuaryPosture();
        if (!posture.resolved || posture.sanctuary) return;    // never in Sanctuary, never when Sanctuary cannot be read
        const now = latestReview.current;
        if (now.review || now.busy || now.error || autoReadAsked.current.has(autoReadKey)) return; // a saved reading of this draft is reused
        autoReadAsked.current.add(autoReadKey);
        onReadChapter();
      });
    }, 600);
    return () => { cancelled = true; window.clearTimeout(t); };
  }, [stageOn, autoReadKey, props.manuscriptId, props.chapterReview, props.chapterReviewBusy, props.chapterReviewError, onReadChapter]);
  /* Moving through Develop opens more for now and saves nothing; only the View control is a choice (founder 2026-12-14). */
  const chooseDevelopView = (next: StudioDepth) => {
    setDevelopView(next);
    writeStudioPresentation({ depth: next });
  };

  useEffect(() => {
    setSelectedObservationKey(props.reading?.observations[0]?.key ?? null);
    setTalking(false);
    setDialoguePrompt('');
  }, [props.reading?.id]);

  const selectedObservation = props.reading?.observations.find(
    (observation) => observation.key === selectedObservationKey,
  ) ?? null;

  const newReadingRef = useRef<HTMLDetailsElement | null>(null);
  const selectedRailSection = props.sections.find(
    (section) => section.draftSectionId === railSelectionId,
  ) ?? null;
  const selectedRailLabel = selectedRailSection
    ? selectedRailSection.heading?.trim() || `Section ${selectedRailSection.position + 1}`
    : 'Selected place';

  const selectManuscriptLocus = (sectionId: string) => {
    if (!requestConversationDeparture()) return;
    const chapter = chapterSpanFor(props.sections, sectionId);
    const selectsChapterRoot = chapter?.root.draftSectionId === sectionId;

    /* A chapter root is already a complete Develop subject. Let the canonical
       ChapterReviewPanel own it so completed analysis is not covered by the
       generic relational locus overlay. Subsections still use that overlay. */
    setRailSelectionId(selectsChapterRoot ? null : sectionId);
    setTalking(false);
    setDialoguePrompt('');
    setAttentionConversationDraft('');
    /* The rail selection itself should visibly orient Develop. Conversation
       remains one more explicit act; the writer should not have to read a
       generic whole-Work dashboard to discover that the selection mattered. */
    setWorkTalking(false);
    props.onSection(sectionId);
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => {
        document.querySelector<HTMLElement>('[data-region="work"]')?.scrollTo({
          top: 0,
          behavior: 'smooth',
        });
      });
    }
  };

  const activeField = props.field === 'overview'
    ? null
    : props.field as Exclude<DevelopField, 'overview'>;
  const activeIntent = intentStarter(props.intent);

  const observedMaturity = useMemo(
    () => observeTextExtent(props.sections.map((section) => ({
      draftSectionId: section.draftSectionId,
      body: section.body,
    }))),
    [props.sections],
  );
  const declaredState = props.work?.manuscriptState ?? null;
  // No Work declares this writing: the author is offered the way out wherever she is in Develop, not only beside the
  // focused starter. The focused view carries it beside its own Talk button; every other view carries it in the MAIA pane.
  const needsWork = !props.work && props.workContextKind === 'none';
  const focusedAttachShown = needsWork && props.field === 'overview' && developView !== 'full';
  const selectedMovement = props.developmentalOrientation?.movements.find(
    (movement) => movement.id === props.selectedDevelopmentalMovementId,
  ) ?? null;
  const guidedOptions = useMemo(
    () => nextMoveOptions(declaredState, 'whole-work', selectedMovement?.movement ?? null),
    [declaredState, selectedMovement],
  );
  const movementSuggestedMoves = useMemo(
    () => new Set<WriterNextMove>(selectedMovement?.suggestedMoves ?? []),
    [selectedMovement],
  );
  const maturityLabel = declaredState === 'existing-manuscript'
    ? 'Existing manuscript'
    : declaredState === 'partial-manuscript'
      ? 'Partial manuscript'
      : declaredState === 'pre-manuscript'
        ? 'Pre-manuscript'
        : 'Manuscript state not yet declared';
  const extentLabel = observedMaturity.observedExtent === 'substantial'
    ? 'Substantial written material is present'
    : observedMaturity.observedExtent === 'some'
      ? 'Some written material is present'
      : 'No manuscript prose is present yet';

  const beginWholeConversation = (prompt: string) => {
    if (props.preparing) return;
    if (prompt !== attentionConversationDraft && !requestConversationDeparture()) return;
    setAttentionConversationDraft(prompt);
    setTalking(false);
    setWorkTalking(true);
  };

  const handleGuidedMove = (move: WriterNextMove) => {
    switch (move) {
      case 'whole-work-conversation':
        beginWholeConversation(GUIDED_STARTERS['whole-work-conversation']);
        return;
      case 'see-attention-map':
        document.querySelector('.p4r1-attention-map')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      case 'explore-part-or-chapter':
      case 'begin-writing':
        navigateMode('write');
        return;
      case 'trace-source-or-lineage':
        document.querySelector('[data-lineage-panel]')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      case 'explore-ideas-and-sources':
      case 'research-planned-area':
        if (typeof window !== 'undefined') window.location.assign('/writers-studio/sources');
        return;
      case 'develop-existing-text':
        props.onField('development');
        return;
      case 'map-written-and-planned':
        beginWholeConversation(GUIDED_STARTERS['map-written-and-planned']);
        return;
      case 'clarify-central-question':
        beginWholeConversation(GUIDED_STARTERS['clarify-central-question']);
        return;
      case 'sketch-possible-structure':
        beginWholeConversation(GUIDED_STARTERS['sketch-possible-structure']);
        return;
      case 'stay-at-this-scale':
        beginWholeConversation(GUIDED_STARTERS['stay-at-this-scale']);
        return;
      case 'descend-one-scale':
        navigateMode('write');
        return;
      case 'something-else':
        beginWholeConversation('');
        return;
    }
  };

  const discussAttentionItem = (item: AttentionItem) => {
    if (!requestConversationDeparture()) return;
    const lenses = [...new Set(item.evidence.map((evidence) => evidence.lens))];
    setAttentionConversationDraft([
      'I want to talk through this whole-manuscript Attention Map observation:',
      `“${item.label}”`,
      '',
      'What MAIA noticed:',
      item.notice,
      '',
      'Why it may matter:',
      item.whyItMatters,
      ...(item.uncertainty ? ['', 'What remains uncertain:', item.uncertainty] : []),
      '',
      `This synthesis rests on ${item.evidence.length} frozen observation${item.evidence.length === 1 ? '' : 's'} across: ${lenses.join(', ')}.`,
      '',
      'Help me think this through: what the evidence establishes, and what remains interpretive.',
    ].join('\n'));
    props.onDiscussAttentionItem(item);
    setTalking(false);
    setWorkTalking(true);
  };

  const discussLineageCandidate = (candidate: ChapterLineageCandidate) => {
    if (!props.chapterLineage || !requestConversationDeparture()) return;
    const bibliography = new Map(
      props.chapterLineage.bibliographyEntries.map((entry) => [entry.key, entry.raw] as const),
    );
    const sourceLeads = candidate.bibliographyKeys
      .map((key) => bibliography.get(key))
      .filter((value): value is string => Boolean(value));
    setAttentionConversationDraft([
      `I want to talk through this intellectual-lineage question in ${props.chapterLineage.chapterHeading}.`,
      '',
      `Candidate relationship: ${candidate.kind.replaceAll('-', ' ')}`,
      candidate.statement,
      '',
      'Why MAIA noticed it:',
      candidate.why,
      ...(candidate.uncertainty ? ['', 'What remains uncertain:', candidate.uncertainty] : []),
      ...(sourceLeads.length ? ['', 'Source leads currently filed with this chapter:', ...sourceLeads.map((source) => `- ${source}`)] : []),
      ...(selectedMovement ? [
        '',
        `Larger developmental question still in view: ${selectedMovement.label}`,
        selectedMovement.questionForWriter,
      ] : []),
      '',
      'Help me distinguish what the manuscript establishes, what the bibliography only suggests, and what would need source verification.',
    ].join('\n'));
    props.onSelectLineageCandidate(props.chapterLineage.chapterRootId, candidate.id);
    setTalking(false);
    setWorkTalking(true);
  };

  const hasExplicitPlace = Boolean(
    (railSelectionId && selectedRailSection)
      || props.scope.kind === 'section'
      || props.scope.kind === 'chapter',
  );
  const contextLabel = railSelectionId && selectedRailSection
    ? selectedRailLabel
    : props.scope.kind === 'section' || props.scope.kind === 'chapter'
      ? props.scope.label
      : props.workTitle || 'your Work';
  // Asked, never assumed: a short section sharing its name with a much longer one is probably that chapter's notes.
  const stubSibling = hasExplicitPlace && railSelectionId ? findLongerSibling(props.sections, railSelectionId) : null;
  // Equally warm invitations first; the problem-framed starters wait one step further in (developStarterSets.ts).
  const focusedQuestions: readonly DevelopIntentKey[] = FOCUSED_INTENTS;
  const guidedQuestions: readonly DevelopIntentKey[] = guidedIntents(hasExplicitPlace);
  const title = props.field === 'overview'
    ? developView === 'full' ? 'See more of your Work' : 'Explore your Work'
    : LABEL[props.field];
  const subtitle = props.field === 'overview'
    ? developView === 'full' ? 'What are you trying to understand?' : `With ${contextLabel}, one thing at a time.`
    : QUESTION[props.field];

  const center = (
    <div className="fr-dev">
      {leftStage && process.env.NEXT_PUBLIC_WS_DEVELOP_STAGE === '1' ? (
        <button type="button" className="p4r1-develop-back" data-develop-back-to-stage="true" onClick={() => { setLeftStage(false); setDevelopView(readStudioPresentation({ workId: densityWorkId }).depth); }}>
          ← Back to the reading
        </button>
      ) : null}
      <div className="fr-dev-head">
        <DevelopMark />
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>

      <div className="p4r1-develop-density-control">
        <label htmlFor="p4r1-develop-depth">View</label>
        <select
          id="p4r1-develop-depth"
          aria-label="How much of Develop to show"
          value={developView}
          onChange={(event) => chooseDevelopView(event.target.value as StudioDepth)}
        >
          {STUDIO_DEPTHS.map(d => <option key={d} value={d}>{STUDIO_DEPTH_LABEL[d]}</option>)}
        </select>
        <button type="button" className="p4r1-develop-prefs-link"
          aria-label="Open writing preferences"
          onClick={(event) => {
            const preferences = event.currentTarget.closest('.fr-shell')
              ?.querySelector<HTMLDetailsElement>('[data-writer-preferences]');
            if (!preferences) return;
            preferences.open = true;
            preferences.querySelector<HTMLInputElement>('#writer-presentation-request')?.focus();
          }}>
          Preferences
        </button>
        {props.field !== 'overview' && developView !== 'full' ? (
          <button type="button" className="p4r1-develop-back" onClick={() => props.onField('overview')}>
            Back to your questions
          </button>
        ) : null}
      </div>

      {developView === 'full' ? (
        <div className="fr-tabs p4r1-develop-fields-nav" role="tablist" aria-label="Ways to explore the Work">
          {DEVELOP_FIELDS.map((field) => (
            <button
              key={field}
              type="button"
              role="tab"
              aria-selected={props.field === field}
              onClick={() => props.onField(field)}
            >
              {NAV_LABEL[field]}
            </button>
          ))}
        </div>
      ) : null}

      {props.field === 'overview' ? (
        developView !== 'full' ? (
          <section className="p4r1-develop-focused" data-develop-progressive-view={developView}>
            <span className="p4r1-eyebrow">
              {hasExplicitPlace ? 'This place in your manuscript' : 'Begin with your own question'}
            </span>
            <h2>{hasExplicitPlace
              ? `Stay with ${contextLabel}`
              : 'What would you like to explore?'}
            </h2>
            <p>
              {hasExplicitPlace
                ? 'We can stay with these pages. No need to choose an editorial method first.'
                : 'You can start with a feeling or a question. You do not need to know the writing terminology.'}
            </p>
            {stubSibling && stubDismissedFor !== stubSibling.selected.id ? (
              <PlaceStubNotice
                found={stubSibling}
                onOpenLonger={() => selectManuscriptLocus(stubSibling.longer.id)}
                onStay={() => setStubDismissedFor(stubSibling.selected.id)}
              />
            ) : null}
            <div className="p4r1-develop-one-action">
              <button
                type="button"
                className="p4r1-talk p4r1-develop-primary"
                onClick={() => beginWholeConversation(placeStarter(hasExplicitPlace ? contextLabel : null))}
                disabled={!props.work}
              >
                Talk with MAIA about this
              </button>
              {needsWork ? (
                <DevelopAddToWork
                  works={props.allWorks}
                  busy={props.declaring}
                  error={props.declareError}
                  onAddToWork={props.onAddToWork}
                  onMakeWork={props.onMakeWork}
                />
              ) : !props.work ? <p>A Work connection for this manuscript could not be confirmed. Your writing remains available in Write.</p> : null}
            </div>
            <div className="p4r1-develop-three-questions" aria-label="Three ways to begin">
              {focusedQuestions.map((key) => {
                const starter = INTENT_STARTERS.find((item) => item.key === key);
                return starter ? (
                  <button
                    key={key}
                    type="button"
                    onClick={() => { if (!requestConversationDeparture()) return; setWorkTalking(false); props.onIntent(starter.key, starter.field); }}
                  >
                    <b>{starter.label}</b>
                    <span>{starter.detail}</span>
                  </button>
                ) : null;
              })}
            </div>
            {hasExplicitPlace ? (
              <button type="button" className="p4r1-develop-secondary"
                onClick={() => navigateMode('write')}>Open this chapter in Write</button>
            ) : null}
            {developView === 'guided' ? (
              <details className="p4r1-develop-guided-additions">
                <summary>Other ways to explore, if useful</summary>
                <div className="p4r1-develop-three-questions">
                  {guidedQuestions.map((key) => {
                    const starter = INTENT_STARTERS.find((item) => item.key === key);
                    return starter ? (
                      <button key={key} type="button"
                        onClick={() => { if (!requestConversationDeparture()) return; setWorkTalking(false); props.onIntent(starter.key, starter.field); }}>
                        <b>{starter.label}</b>
                        <span>{starter.detail}</span>
                      </button>
                    ) : null;
                  })}
                </div>
                {props.summaries.length > 0 ? (
                  <p>Your saved readings are still here in the All tools view. Nothing has been discarded.</p>
                ) : null}
              </details>
            ) : null}
            <button type="button" className="p4r1-develop-secondary"
              onClick={() => setDevelopView(developView === 'focused' ? 'guided' : 'full')}>
              {developView === 'focused' ? 'Show more ways to explore' : 'Show the whole Develop map'}
            </button>
            <p className="p4r1-develop-trust">Nothing is read or changed until you choose it.</p>
          </section>
        ) : railSelectionId && selectedRailSection ? (
          <div className="p4r1-locus-arrival" data-develop-locus={selectedRailSection.draftSectionId}>
            <section className="fr-card p4r1-locus-primary">
              <span className="p4r1-eyebrow">
                {props.scope.kind === 'chapter' ? 'Chapter selected' : 'Section selected'}
              </span>
              <h3>{selectedRailLabel}</h3>
              <p>
                I’m with you here. We can begin by talking about what this chapter or section is trying to become,
                or you can ask me to look through one particular lens. You do not need to translate your question into editorial language first.
              </p>
              <div className="p4r1-locus-actions">
                <button
                  type="button"
                  className="p4r1-talk"
                  onClick={() => beginWholeConversation(placeStarter(selectedRailLabel))}
                >
                  Talk with MAIA
                </button>
                <button type="button" onClick={() => navigateMode('write')}>Open in Write</button>
              </div>
            </section>

            <section className="p4r1-locus-lenses" aria-label="Ways to examine the selected place">
              <span className="p4r1-eyebrow">Look at this place through</span>
              <div className="p4r1-locus-lens-grid">
                {([
                  ['structure', 'How is this shaped?', 'See how the parts fit, repeat, or may be carrying too much.'],
                  ['arc', 'Where is this going?', 'Follow the movement of the chapter and what changes as it unfolds.'],
                  ['themes', 'What keeps returning?', 'Notice recurring ideas, images, questions, or gestures.'],
                  ['voice', 'How does it sound?', 'Listen for where the voice holds, shifts, or changes distance.'],
                  ['coherence', 'Does it hold together?', 'Look for places where meaning strengthens, drifts, or contradicts itself.'],
                  ['continuity', 'What carries through?', 'Notice what is picked up, dropped, promised, or already happened.'],
                  ['reader', 'How might a reader meet this?', 'Look at orientation, timing, and what the reader knows at each point.'],
                ] as const).map(([field, label, detail]) => (
                  <button key={field} type="button" onClick={() => props.onField(field)}>
                    <b>{label}</b>
                    <span>{detail}</span>
                  </button>
                ))}
              </div>
            </section>

            <button
              type="button"
              className="p4r1-locus-whole"
              onClick={() => {
                setRailSelectionId(null);
                props.onScope({ kind: 'whole' });
              }}
            >
              Return to the whole Work
            </button>
          </div>
        ) : (
        <div className="p4r1-intent-arrival">
          <ChapterReviewPanel
            map={props.chapterReview}
            busy={props.chapterReviewBusy}
            needsCheckpoint={props.chapterNeedsCheckpoint}
            progress={props.chapterReviewProgress}
            error={props.chapterReviewError}
            onRead={props.onReadChapter}
            onCheckpointAndRead={props.onCheckpointAndReadChapter}
            onField={props.onField}
            onWrite={() => props.onMode('write')}
            onEdit={props.onWorkWithAttentionItem}
            scorecard={props.chapterScorecard}
            previousScorecard={props.previousChapterScorecard}
            previousScoreRevision={props.previousChapterScoreRevision}
            scoreBusy={props.chapterScoreBusy}
            scoreError={props.chapterScoreError}
            minimalPath={props.chapterMinimalPath}
            minimalPathBusy={props.chapterMinimalPathBusy}
            minimalPathError={props.chapterMinimalPathError}
            bookFit={props.chapterBookFit}
            bookFitBusy={props.chapterBookFitBusy}
            bookFitError={props.chapterBookFitError}
            movement={props.chapterMovement}
            movementBusy={props.chapterMovementBusy}
            movementError={props.chapterMovementError}
            onBookFit={props.onReadChapterInBook}
            onMovement={props.onReadChapterMovement}
            onScore={props.onScoreChapter}
            onMinimalPath={props.onMinimalPathChapter}
          />

          <details className="p4r1-develop-more">
            <summary>More ways to explore</summary>
            <div className="p4r1-develop-more-body">
          <AttentionMapPanel
            map={props.attentionMap}
            busy={props.attentionBusy}
            progress={props.attentionProgress}
            error={props.attentionError}
            selectedItemId={props.selectedAttentionItemId}
            onCommission={props.onCommissionAttentionMap}
            onShow={(...args) => { if (requestConversationDeparture()) props.onShowAttentionItem(...args); }}
            onWork={(itemId, sectionId) => { if (requestConversationDeparture()) props.onWorkWithAttentionItem(itemId, sectionId, 'attention-map'); }}
            onDiscuss={discussAttentionItem}
          />

          <section className="fr-card p4r1-developmental-orientation" data-developmental-orientation>
            <div className="p4r1-developmental-head">
              <span className="p4r1-eyebrow">The Work in process</span>
              <h3>Begin with the whole. Choose how you want to move.</h3>
              <p>
                MAIA can guide from the broadest meaningful view into chapters, sections,
                passages, and language. Nothing moves closer until you choose it.
              </p>
            </div>
            <div className="p4r1-developmental-state">
              <div>
                <span>Writer-declared state</span>
                <b>{maturityLabel}</b>
              </div>
              <div>
                <span>What is actually here</span>
                <b>{extentLabel}</b>
              </div>
            </div>
            <p className="p4r1-developmental-process-note">
              Development is not a staircase. Different parts of a Work can be emerging,
              organizing, deepening, integrating, or refining at the same time. MAIA can
              help you notice that process without deciding it for you.
            </p>

            {props.developmentalOrientation ? (
              <div className="p4r1-developmental-reflections" data-developmental-reflections>
                <div className="p4r1-developmental-reflections-head">
                  <div>
                    <span className="p4r1-eyebrow">MAIA’s whole-Work reflection</span>
                    <h4>What may be moving in the Work right now</h4>
                  </div>
                  {selectedMovement ? (
                    <button type="button" onClick={() => props.onDevelopmentalMovement(null)}>
                      Clear lens
                    </button>
                  ) : null}
                </div>
                <p className="p4r1-developmental-reflections-boundary">
                  These are evidence-bound possibilities, not stages or verdicts. Choose one
                  only if it helps you see the Work more clearly.
                </p>
                <div className="p4r1-developmental-movements">
                  {props.developmentalOrientation.movements.map((movement) => {
                    const selected = movement.id === props.selectedDevelopmentalMovementId;
                    return (
                      <article
                        key={movement.id}
                        className="p4r1-developmental-movement"
                        data-selected={selected ? 'true' : undefined}
                      >
                        <button
                          type="button"
                          className="p4r1-developmental-movement-choice"
                          aria-pressed={selected}
                          onClick={() => props.onDevelopmentalMovement(selected ? null : movement.id)}
                        >
                          <span>{movement.movement}</span>
                          <b>{movement.label}</b>
                          <p>{movement.reflection}</p>
                          <em>{selected ? 'Using this lens' : 'Explore this movement'}</em>
                        </button>
                        {selected ? (
                          <div className="p4r1-developmental-movement-detail">
                            <p><b>Why it may matter:</b> {movement.whyItMayMatter}</p>
                            {movement.uncertainty ? (
                              <p><b>What remains open:</b> {movement.uncertainty}</p>
                            ) : null}
                            <blockquote>{movement.questionForWriter}</blockquote>
                            <div className="p4r1-developmental-movement-actions">
                              <button
                                type="button"
                                onClick={() => beginWholeConversation([
                                  `I want to stay with this possible developmental movement: “${movement.label}”.`,
                                  '',
                                  movement.reflection,
                                  '',
                                  `Why it may matter: ${movement.whyItMayMatter}`,
                                  ...(movement.uncertainty ? ['', `What remains open: ${movement.uncertainty}`] : []),
                                  '',
                                  `Question to hold: ${movement.questionForWriter}`,
                                  '',
                                  'Help me think about this at the whole-Work scale.',
                                ].join('\n'))}
                              >
                                Talk this through
                              </button>
                              <details>
                                <summary>See the evidence · {movement.evidence.length}</summary>
                                <div>
                                  {movement.evidence.map((evidence) => (
                                    <blockquote key={`${evidence.readingId}:${evidence.observationKey}`}>
                                      <span>{evidence.lens}</span>
                                      <p>{evidence.observation}</p>
                                    </blockquote>
                                  ))}
                                </div>
                              </details>
                            </div>
                          </div>
                        ) : null}
                      </article>
                    );
                  })}
                </div>
              </div>
            ) : observedMaturity.observedExtent !== 'none' && declaredState !== 'pre-manuscript' ? (
              <div className="p4r1-developmental-reflect-action">
                <button
                  type="button"
                  disabled={props.developmentalOrientationBusy}
                  onClick={props.onReflectDevelopmentalProcess}
                >
                  {props.developmentalOrientationBusy
                    ? 'MAIA is reflecting on the whole Work…'
                    : 'Ask MAIA what seems to be developing'}
                </button>
                <span>Uses the current whole-manuscript readings. Nothing is edited or commissioned beyond this reflection.</span>
              </div>
            ) : null}

            {props.developmentalOrientationError ? (
              <p className="p4r1-error" role="status">{props.developmentalOrientationError}</p>
            ) : null}

            <div className="p4r1-developmental-options-head">
              <span className="p4r1-eyebrow">
                {selectedMovement ? 'Given this lens' : 'Ways forward'}
              </span>
              <h4>{selectedMovement ? 'How would you like to follow this?' : 'How would you like to proceed?'}</h4>
              <p>These are suggestions, not a workflow. You can stay here, choose another path, or tell MAIA something else.</p>
            </div>
            <div className="p4r1-developmental-options" aria-label="Ways to continue with this Work">
              {guidedOptions.map((option) => {
                const suggestedHere = selectedMovement
                  ? movementSuggestedMoves.has(option.id)
                  : false;
                return (
                  <button
                    key={option.id}
                    type="button"
                    data-suggested={suggestedHere ? 'true' : undefined}
                    onClick={() => handleGuidedMove(option.id)}
                  >
                    {suggestedHere ? <small>Fits this lens</small> : null}
                    <b>{option.label}</b>
                    <span>{option.description}</span>
                    <em aria-hidden="true">›</em>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="p4r1-intent-primary">
            <span className="p4r1-eyebrow">Or begin with what you are wondering</span>
            <h3>What are you trying to understand?</h3>
            <p>
              Start with the thing you can feel, see, or cannot quite name yet.
              MAIA can help you find the editorial language later.
            </p>
            <div className="p4r1-intent-grid">
              {INTENT_STARTERS.map((starter) => (
                <button
                  key={starter.label}
                  type="button"
                  className="p4r1-intent-card"
                  onClick={() => {
                    if (!requestConversationDeparture()) return;
                    setWorkTalking(true);
                    props.onIntent(starter.key, starter.field);
                  }}
                >
                  <b>{starter.label}</b>
                  <span>{starter.detail}</span>
                  <em aria-hidden="true">›</em>
                </button>
              ))}
            </div>
          </section>

          {props.writerUnderstanding ? (
            <P4R1WriterUnderstanding
              value={props.writerUnderstanding}
              busy={props.writerUnderstandingBusy}
              error={props.writerUnderstandingError}
              onSave={props.onSaveWriterUnderstanding}
            />
          ) : props.writerUnderstandingError ? (
            <section className="fr-card p4r1-writer-understanding">
              <span className="p4r1-eyebrow">Author-declared context</span>
              <h3>MAIA’s understanding of your writing</h3>
              <p className="p4r1-error">{props.writerUnderstandingError}</p>
            </section>
          ) : null}

          <IntellectualLineagePanel
            orientation={props.lineageOrientation}
            busy={props.lineageBusy}
            error={props.lineageError}
            sections={props.sections}
            manuscriptState={props.work?.manuscriptState ?? null}
            developmentalLens={selectedMovement ? {
              label: selectedMovement.label,
              questionForWriter: selectedMovement.questionForWriter,
            } : null}
            chapterBusy={props.chapterLineageBusy}
            onScan={props.onScanLineage}
            onInvestigateChapter={props.onInvestigateChapterLineage}
          />

          <ChapterLineagePanel
            scan={props.chapterLineage}
            busy={props.chapterLineageBusy}
            error={props.chapterLineageError}
            developmentalLens={selectedMovement ? {
              label: selectedMovement.label,
              questionForWriter: selectedMovement.questionForWriter,
            } : null}
            selectedCandidateId={props.selectedLineageCandidateId}
            sourceIntakeHref={sourceIntakeHref}
            onShowCandidate={(...args) => { if (requestConversationDeparture()) props.onShowLineageCandidate(...args); }}
            onDiscussCandidate={discussLineageCandidate}
          />

          <section className="p4r1-existing-evidence">
            <div>
              <span className="p4r1-eyebrow">What is already here</span>
              {props.summariesLoading ? (
                <p>Opening what MAIA has already read…</p>
              ) : props.summaries.length > 0 ? (
                <p>
                  {props.summaries.length} frozen reading{props.summaries.length === 1 ? '' : 's'} remain available.
                  Start with your question; you do not need to browse the archive first.
                </p>
              ) : (
                <p>MAIA has not made a developmental reading of this Work yet.</p>
              )}
            </div>
            <ReadingHistory
              field="overview"
              summaries={props.summaries}
              loading={props.summariesLoading}
              onReading={openReading}
            />
          </section>
            </div>
          </details>
        </div>
        )
      ) : (
        <>
          {activeIntent && activeField ? (
            <section className="p4r1-intent-bridge">
              <span className="p4r1-eyebrow">You came here asking</span>
              <h3>“{activeIntent.label}”</h3>
              <p>{activeIntent.reflection}</p>
              <div className="p4r1-intent-maia">
                <span>MAIA</span>
                <p>{activeIntent.proposal}</p>
              </div>
              {!props.summariesLoading && latestForField(activeField, props.summaries) ? (
                <button
                  type="button"
                  className="p4r1-intent-next"
                  onClick={() => openReading(latestForField(activeField, props.summaries)!.id)}
                >
                  Show me what you already noticed
                </button>
              ) : !props.summariesLoading ? (
                /* Design pass (founder go-ahead 2026-11-05): MAIA asks once, with the button.
                   Saving a changed draft stays the writer's own press (see the controller). */
                <div className="p4r1-intent-ask" data-develop-read-ask>
                  {props.commissionNeedsCheckpoint ? (
                    <>
                      <p>You’ve changed this since I last saw it. Shall I save what’s on the page and read that? Your words won’t change.</p>
                      <button type="button" className="p4r1-intent-next" data-develop-save-and-read
                        disabled={props.commissioning} onClick={props.onCheckpointAndCommission}>
                        {props.commissioning ? 'MAIA is reading…' : 'Save and read'}
                      </button>
                    </>
                  ) : (
                    <>
                      <p>I haven’t read {scopeName(props.scope)} yet. Shall I read it now? Your writing won’t change.</p>
                      <button type="button" className="p4r1-intent-next" data-develop-read-now
                        disabled={props.commissioning || props.prep?.kind !== 'ready'} onClick={props.onCommission}>
                        {props.commissioning ? 'MAIA is reading…' : `Read ${scopeName(props.scope)} now`}
                      </button>
                    </>
                  )}
                  <button type="button" className="p4r1-intent-other" data-develop-choose-scope
                    onClick={() => { const d = newReadingRef.current; if (d) { d.open = true; d.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } }}>
                    Choose what she reads
                  </button>
                  {props.commissionError ? <p className="p4r1-error" role="status">{props.commissionError}</p> : null}
                </div>
              ) : null}
            </section>
          ) : null}

          {activeField === 'structure' && props.scope.kind === 'chapter' ? (
            <ChapterShape manuscriptId={props.manuscriptId} sections={props.sections} scope={props.scope} />
          ) : null}

          {railSelectionId && selectedRailSection && activeField ? (
            <section className="fr-card p4r1-selected-place">
              <span className="p4r1-eyebrow">You’re here</span>
              <h3>{selectedRailLabel}</h3>
              <p>
                We can stay with this {props.scope.kind === 'chapter' ? 'chapter' : 'section'} as a whole.
                Choosing it did not trigger a new reading. If you want MAIA to read it for {LABEL[activeField].toLowerCase()}, ask directly here.
              </p>
              <div className="p4r1-selected-place-actions">
                <button type="button" onClick={() => beginWholeConversation(placeStarter(selectedRailLabel))}>Talk with MAIA first</button>
                <button
                  type="button"
                  className="p4r1-commission"
                  disabled={props.commissioning || props.prep?.kind !== 'ready'}
                  onClick={props.onCommission}
                >
                  {props.commissioning
                    ? 'MAIA is reading…'
                    : `Read this ${props.scope.kind === 'chapter' ? 'chapter' : 'section'} for ${LABEL[activeField]}`}
                </button>
                <button type="button" onClick={() => navigateMode('write')}>Open the text</button>
              </div>
              <p className="fr-also">You can change the lens at any time. Nothing is edited by reading.</p>
            </section>
          ) : null}

          <PreparationNotice
            prep={props.prep}
            error={props.prepError}
            preparing={props.preparing}
            onPrepare={prepareWriting}
          />

          {props.field === 'themes' ? (
            <ThemeField
              payload={props.themes}
              busy={props.themeBusy}
              error={props.themeError}
              onMutation={props.onThemeMutation}
              onTalkCandidate={(candidate) => {
                if (!requestConversationDeparture()) return;
                setWorkTalking(false);
                setSelectedObservationKey(candidate.observationKey);
                setDialoguePrompt('');
                setTalking(true);
                if (props.reading?.id !== candidate.readingId) props.onReading(candidate.readingId);
              }}
            />
          ) : null}

          {props.readingLoading ? <p className="p4r1-empty">Opening the saved reading…</p> : null}
          {props.readingError ? <p className="p4r1-error">{props.readingError}</p> : null}

          {props.reading ? (
            <ReadingField
              reading={props.reading}
              field={props.field}
              selectedObservationKey={selectedObservationKey}
              onSelectObservation={(key) => {
                if (!requestConversationDeparture()) return;
                setWorkTalking(false);
                setSelectedObservationKey(key);
                setTalking(false);
              }}
              onTalkObservation={(key) => {
                if (!requestConversationDeparture()) return;
                setWorkTalking(false);
                setSelectedObservationKey(key);
                setDialoguePrompt('');
                setTalking(true);
              }}
              onTeachObservation={(key) => {
                if (!requestConversationDeparture()) return;
                setWorkTalking(false);
                setSelectedObservationKey(key);
                setDialoguePrompt(teachingQuestion('observation'));
                setTalking(true);
              }}
              onDeepObservation={(key) => {
                if (!requestConversationDeparture()) return;
                setWorkTalking(false);
                setSelectedObservationKey(key);
                setDialoguePrompt(OBSERVATION_STARTERS.deeper.words);
                setTalking(true);
              }}
              onGoToObservation={(...args) => { if (requestConversationDeparture()) props.onGoToObservation(...args); }}
              onWorkWithObservation={(...args) => { if (requestConversationDeparture()) props.onWorkWithObservation(...args); }}
              targets={props.observationTargets}
              workTargets={props.observationWorkTargets}
            />
          ) : activeField && !(activeIntent && !props.summariesLoading && !latestForField(activeField, props.summaries)) ? (
            /* When MAIA is already asking to read (above), a second "not read yet" card is noise. */
            <FieldContinue
              field={activeField}
              summaries={props.summaries}
              loading={props.summariesLoading}
              onReading={openReading}
            />
          ) : null}

          <details className="p4r1-new-reading" ref={newReadingRef}>
            <summary>
              {/* Design pass 2026-11-05: MAIA's own question above is the way in; this is the
                  quieter "somewhere else" for a different scope. */}
              Read somewhere else
            </summary>
            <div className="p4r1-new-reading-body">
              <p>Choose what MAIA reads.</p>
              <div className="p4r1-develop-command">
                <ScopeChooser
                  scope={props.scope}
                  sections={props.sections}
                  sectionScope={props.sectionScope}
                  chapterScope={props.chapterScope}
                  onScope={props.onScope}
                />
                <button
                  type="button"
                  className="p4r1-commission"
                  disabled={props.commissioning || props.prep?.kind !== 'ready'}
                  onClick={props.onCommission}
                >
                  {props.commissioning
                    ? 'MAIA is reading…'
                    : `Read for ${activeField ? LABEL[activeField] : 'this question'}`}
                </button>
              </div>
              {props.commissionNeedsCheckpoint ? (
                <div className="p4r1-chapter-read-snapshot" role="status">
                  <p>You’ve changed this since I last saw it. Shall I save what’s on the page and read that? Your words won’t change.</p>
                  <button
                    type="button"
                    className="p4r1-commission"
                    disabled={props.commissioning}
                    onClick={props.onCheckpointAndCommission}
                  >
                    {props.commissioning ? 'MAIA is reading…' : 'Save and read'}
                  </button>
                </div>
              ) : null}
              {props.commissionError ? <p className="p4r1-error" role="status">{props.commissionError}</p> : null}
            </div>
          </details>

          <ReadingHistory
            field={props.field}
            summaries={props.summaries}
            loading={props.summariesLoading}
            onReading={openReading}
          />
        </>
      )}
    </div>
  );

  const maia = (
    <div className="fr-maia-inner">
      <div className="fr-maia-head">
        <div className="fr-orb" aria-hidden="true" />
        <div className="fr-maia-name">
          <h2>MAIA</h2>
          {selectedObservation ? <span>With this observation</span> : null}
        </div>
        {props.work && !selectedObservation ? (
        <button type="button" className="fr-dots p4r1-maia-more-button" data-maia-more-toggle="true"
          aria-label={maiaMoreOpen ? 'Close more with MAIA' : 'More with MAIA'} aria-expanded={maiaMoreOpen}
          onClick={() => setMaiaMoreWorkId(maiaMoreOpen ? null : props.work?.id ?? null)}>
          {maiaMoreOpen ? '✕' : '•••'}
        </button>
        ) : null}
      </div>
      <div className="fr-mbody p4r1-develop-maia">
        {needsWork && !focusedAttachShown ? (
          <DevelopAddToWork
            works={props.allWorks}
            busy={props.declaring}
            error={props.declareError}
            onAddToWork={props.onAddToWork}
            onMakeWork={props.onMakeWork}
          />
        ) : null}
        {props.preparing ? (
          <section className="p4r1-develop-maia-quiet" role="status" aria-live="polite">
            <h3>Preparing your writing for Develop…</h3>
            <p>You can begin another conversation when preparation finishes.</p>
          </section>
        ) : !workTalking && selectedObservation && props.reading && talking ? (
          <>
            <div className="p4r1-observation-conversation-anchor">
              <span className="p4r1-eyebrow">We’re talking about</span>
              <p>{selectedObservation.observation}</p>
              <details>
                <summary>See the evidence and limits</summary>
                <div className="p4r1-maia-evidence">
                  <b>What this rests on</b>
                  {selectedObservation.evidence.map((evidence) => <p key={evidence}>{evidence}</p>)}
                </div>
                <div className="p4r1-maia-limits">
                  <b>What this does not establish</b>
                  {selectedObservation.limits.map((limit) => <p key={limit.name}>{limit.name} — {limit.meaning}</p>)}
                </div>
              </details>
            </div>
            <ObservationDialogue
              key={`${selectedObservation.key}:${dialoguePrompt}`}
              manuscriptId={props.manuscriptId}
              readingId={props.reading.id}
              observationKey={selectedObservation.key}
              about={selectedObservation.observation}
              showAbout={false}
              superseded={selectedObservation.state === 'superseded'}
              initialQuestion={dialoguePrompt}
              autoSendInitialQuestion={Boolean(dialoguePrompt)}
              initialResponseStyle={starterStyle(dialoguePrompt)}
              {...(dialoguePrompt === teachingQuestion('observation') ? { teachingAnchor: 'observation' as const } : {})}
              onClose={() => {
                setTalking(false);
                setDialoguePrompt('');
              }}
            />
          </>
        ) : !workTalking && selectedObservation && props.reading ? (
          <div className="p4r1-observation-maia-ready">
            <span className="p4r1-eyebrow">I’m here with this</span>
            {/* Design pass 2026-11-05: her observation is in the middle already; here she
                simply offers to talk, once. */}
            <p>Shall we talk about what I noticed? Pick a way in, or say it in your own words.</p>
            <div className="p4r1-observation-ready-actions">
              <button type="button" onClick={() => {
                setDialoguePrompt(OBSERVATION_STARTERS.plain.words);
                setTalking(true);
              }}>Explain it plainly</button>
              <button type="button" onClick={() => {
                setDialoguePrompt(OBSERVATION_STARTERS.talk.words);
                setTalking(true);
              }}>Talk with me about it</button>
              <button type="button" onClick={() => {
                setDialoguePrompt(teachingQuestion('observation'));
                setTalking(true);
              }}>Teach me what is happening</button>
            </div>
          </div>
        ) : props.work ? (
          <div className="p4r1-work-conversation" data-write-conversation-beside="true">
            {stepBackBar}
            <WorkConversation
              onLatestReply={onLatestReply}
              room="develop"
              /* Always on screen, so the key carries the Work: unsent words and starters never reach another Work. */
              key={`${props.work.id}:${workTalking ? attentionConversationDraft : ''}`}
              work={props.work}
              manuscriptId={props.manuscriptId}
              sectionId={props.currentSectionId}
              initialDraft={workTalking ? attentionConversationDraft : ''}
              companion
              more={maiaMoreOpen}
              onStudioPlace={onStudioPlace}
              onClose={() => {
                setAttentionConversationDraft('');
                setWorkTalking(false);
              }}
            />
          </div>
        ) : null}
      </div>
    </div>
  );

  /* ⭐ THE DEVELOP STAGE. The whole chapter is the centre; MAIA's conversation sits beside it in the right column, with what she read
     always visible; everything else is behind the stage's one "More" control (design: docs/research/writers-studio/MENTOR_PRESENCE_UX_RESEARCH_2026-11-09.md). Used for the plain overview with a Work declared. Observations, the Full view, themes and the
     other fields keep their existing rooms. */
  /* Behind a flag until the draft-protection guards are re-expressed for the stage and the founder has accepted it (design doc §6, M1). */
  /* Founder walk 2026-11-09: "I want to see my work. I want it to be center, not 50 buttons and options." A remembered "Full" depth
     silently hid the whole stage, so the stage no longer depends on it: Develop opens on the work itself; lens tools stay one choice away. */
  const useStage = process.env.NEXT_PUBLIC_WS_DEVELOP_STAGE === '1' && props.field === 'overview' && !selectedObservation
    && Boolean(props.work) && !props.preparing && !needsWork && props.sections.length > 0 && !leftStage;
  const stageSection = props.sections.find((x) => x.draftSectionId === props.currentSectionId) ?? props.sections[0];
  const stageLabel = stageSection?.heading?.trim() || 'this chapter';
  /* What comes AFTER this chapter (EA walk 2026-11-11: "How does Chapter 4 lead into My Morning Ritual?" named the chapter's own
     sub-section). With a chapter span, the next section after its end; otherwise the next section. */
  const stageNextIndex = props.chapterScope
    ? props.sections.findIndex((x) => x.draftSectionId === props.chapterScope!.toSectionId) + 1
    : props.sections.findIndex((x) => x.draftSectionId === stageSection?.draftSectionId) + 1;
  const stageNext = stageNextIndex > 0 ? props.sections[stageNextIndex] : undefined;
  const stageStarters = startersFor(workKind ?? null, props.chapterScope?.label ?? stageLabel, stageNext ? (stageNext.heading?.trim() || 'what comes next') : null);
  /* Founder 2026-11-11: "MAIA should automatically read manuscripts that are opened. Why be forced to ask her to read something we sent her
     already." She reads the chapter the writer is on by herself ONLY under the writer's own standing permission (the read scope the writer
     granted: "MAIA may read your saved work"), never in Sanctuary or when that setting cannot be read, once per chapter per visit, and a
     saved reading of the same draft is reused rather than read again. The writer's place, focus, selection and conversation are untouched. */
  /* One conversation on the stage, never re-created: starters and selected words are placed into its composer (P0 direction 2026-11-11). */
  const placeInStageConversation = (words: string) => setStagePlaced((p) => ({ text: words, n: p.n + 1 }));

  const stageChapterLabel = props.chapterScope?.label ?? stageLabel;
  const stageChapterWords = chapterWordCount(props.sections, props.chapterScope?.fromSectionId ?? null, props.chapterScope?.toSectionId ?? null);
  const stageReading: StageReading = {
    status: props.chapterReviewBusy ? 'reading' : props.chapterReview ? 'ready' : (props.chapterReviewError || props.chapterNeedsCheckpoint) ? 'error' : 'idle',
    progress: props.chapterReviewProgress,
    error: props.chapterNeedsCheckpoint
      ? 'Your latest changes need saving as a checkpoint before MAIA can read this chapter. Choose “Read this chapter with MAIA” to save it and read.'
      : props.chapterReviewError,
    chapterLabel: stageChapterLabel,
    chapterWords: stageChapterWords,
    items: props.chapterReview?.items ?? [],
  };
  const stagePass: StageEditorialPass = {
    status: props.attentionBusy ? 'running' : props.attentionMap ? 'ready' : props.attentionError ? 'error' : 'none',
    progress: props.attentionProgress,
    error: props.attentionError,
  };
  const stageCenter = useStage && props.work ? (
    <DevelopStage
      cameFrom={stepBack ? { sectionId: stepBack.sectionId, text: stepBack.text } : null}
      workTitle={props.workTitle || null}
      sections={props.sections}
      currentId={stageSection?.draftSectionId ?? null}
      chapterRange={props.chapterScope ? { fromSectionId: props.chapterScope.fromSectionId, toSectionId: props.chapterScope.toSectionId } : null}
      onSelect={selectManuscriptLocus}
      starters={stageStarters}
      onStarter={placeInStageConversation}
      onOpenWrite={() => navigateMode('write')}
      onMoreWays={() => { setLeftStage(true); setDevelopView('full'); }}
      lastRead={lastRead}
      plan={planView}
      planBusy={planBusy}
      planNote={planNote}
      planPostureChoice={planNeedsPosture ? <SessionPostureChoice compact onChosen={() => { setPlanNeedsPosture(false); setPlanNote(null); }} /> : null}
      onMakePlan={makePlan}
      onEditPlan={editPlan}
      onWorkOnStep={workOnStep}
      onDeletePlan={deletePlan}
      onAskAbout={(words) => placeInStageConversation(`About “${words}”: `)}
      openAt={stageOpenAt}
      light={stageLight}
      view={developView}
      onView={chooseDevelopView}
      ways={[...DEVELOP_FIELDS.filter((f) => f !== 'overview').map((f) => ({ key: f as string, label: NAV_LABEL[f] })), { key: 'quotations', label: 'Quotations' }]}
      onWay={(key) => askOnStage(key === 'quotations' ? QUOTATIONS_QUESTION : (WAY_QUESTION[key as DevelopField] ?? NAV_LABEL[key as DevelopField]))}
      editorialPass={stagePass}
      onEditorialPass={props.onCommissionAttentionMap}
      onOpenEditorialPass={() => { setLeftStage(true); revealStudioPlace('editorial-pass'); }}
      reading={stageReading}
      onReadChapter={props.chapterNeedsCheckpoint ? props.onCheckpointAndReadChapter : props.onReadChapter}
      holdings={<DevelopHoldings manuscriptId={props.manuscriptId} workId={props.work.id} kind={workKind} onKind={setWorkKind} />}
    />
  ) : null;
  /* ONE SURFACE (relational architecture step 3; founder P0 direction 2026-11-11: "a lens page that removes the manuscript does not
     satisfy the manuscript-centred requirement"). With the stage on, a lens (arc, voice, structure …) opens BESIDE the chapter: the
     chapter stays in the centre, and the lens's reading sits in MAIA's column above her conversation. Themes keeps its own room. */
  const lensBeside = process.env.NEXT_PUBLIC_WS_DEVELOP_STAGE === '1' && props.field !== 'overview' && props.field !== 'themes'
    && Boolean(props.work) && !props.preparing && !needsWork && props.sections.length > 0;
  const lensChapter = lensBeside && stageSection ? (
    <ChapterReadingPane
      section={stageSection}
      sections={props.sections}
      chapterRange={props.chapterScope ? { fromSectionId: props.chapterScope.fromSectionId, toSectionId: props.chapterScope.toSectionId } : null}
      lensLabel={NAV_LABEL[props.field]}
      onBackToReading={() => props.onField('overview')}
    />
  ) : null;
  const lensColumn = lensBeside ? (
    <div data-lens-beside={props.field} style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <div data-lens-reading="true" style={{ flex: '1 1 55%', minHeight: 0, overflowY: 'auto' }}>{center}</div>
      <div style={{ flex: '1 1 45%', minHeight: 0, display: 'flex', flexDirection: 'column', borderTop: '1px solid color-mix(in srgb, currentColor 14%, transparent)' }}>{maia}</div>
    </div>
  ) : null;
  /* MAIA beside the work, not beneath it: the writer never scrolls away from the words to speak with her. */
  const stageCompanion = useStage && props.work ? (
    /* Founder walk 2026-12-15 ("I'll need to be able to expand/contract this. It is still too confining"): one press opens
       the conversation over most of the window; the same press, or Escape, returns it to its column. */
    <div className="fr-maia-inner" data-maia-expanded={maiaExpanded ? 'true' : 'false'}
      onKeyDown={(e) => { if (e.key === 'Escape' && maiaExpanded) { e.stopPropagation(); setMaiaExpanded(false); } }}
      style={maiaExpanded ? { position: 'fixed', inset: '4vh 5vw', height: 'auto', maxHeight: 'none', width: 'auto', zIndex: 60, display: 'flex', flexDirection: 'column', minHeight: 0,
        background: 'var(--fr-panel, rgb(23,23,30))', borderRadius: 16, padding: '14px 18px', boxShadow: '0 24px 80px rgba(0,0,0,.55)' } : undefined}>
      <div className="fr-maia-head">
        <div className="fr-orb" aria-hidden="true" />
        <div className="fr-maia-name"><h2>MAIA</h2></div>
        {/* Founder walk 2026-12-15: the first cut was a 9px glyph nobody could find; now a plain, labelled button. */}
        <button type="button" data-maia-expand-toggle="true"
          aria-label={maiaExpanded ? 'Make the conversation smaller' : 'Make the conversation larger'} aria-pressed={maiaExpanded}
          onClick={() => setMaiaExpanded((v) => !v)}
          style={{ marginLeft: 'auto', marginRight: 8, flex: '0 0 auto', whiteSpace: 'nowrap', fontSize: 13, lineHeight: 1.2, padding: '5px 12px',
            borderRadius: 999, border: '1px solid rgba(200,205,225,.35)', background: 'transparent', color: 'rgb(214,219,235)', cursor: 'pointer' }}>
          {maiaExpanded ? '⤡ Smaller' : '⤢ Larger'}
        </button>
        <button type="button" className="fr-dots p4r1-maia-more-button" data-maia-more-toggle="true"
          aria-label={maiaMoreOpen ? 'Close more with MAIA' : 'More with MAIA'} aria-expanded={maiaMoreOpen}
          onClick={() => setMaiaMoreWorkId(maiaMoreOpen ? null : props.work?.id ?? null)}>
          {maiaMoreOpen ? '✕' : '•••'}
        </button>
      </div>
      <div className="fr-mbody" style={{ display: 'flex', flexDirection: 'column', minHeight: 0, ...(maiaExpanded ? { flex: 1 } : {}) }}>
        <DevelopCompanion
          lastRead={lastRead}
          brief={stageTalking}
          more={maiaMoreOpen}
          coverage={<CoverageLine manuscriptId={props.manuscriptId}
            refreshKey={`${props.chapterReview?.commissionedAt ?? ''}:${props.attentionMap?.commissionedAt ?? ''}`}
            labelOf={(id) => { const sec = props.sections.find((x) => x.draftSectionId === id); return sec ? (sec.heading?.trim() || `Section ${sec.position + 1}`) : 'a section'; }} />}
          /* Founder walk 2026-12-15 ("this space is far too small to read any of this"): once the writer is talking, her chapter
             reading steps behind ••• so the conversation has the room; at rest, and with ••• open, it is shown as before. */
          reading={stageReading.status === 'ready' && stageTalking && !maiaMoreOpen ? null : stageReading.status === 'ready' ? (
            <StageReadingCard key={stageReading.chapterLabel} reading={stageReading}
              onWorkTowardRevision={() => makePlan(`Help me work toward a revision of ${stageChapterLabel}, starting from what you noticed when you read it.`)} />
          ) : stageReading.status === 'idle' && !maiaMoreOpen ? null : (
            <StageReadingInvitation key={`${stageReading.status}:${stageReading.chapterLabel}`} reading={stageReading}
              needsCheckpoint={props.chapterNeedsCheckpoint} brief={stageTalking}
              onRead={props.onReadChapter} onCheckpointAndRead={props.onCheckpointAndReadChapter} />
          )}
          conversation={(<>
            {stepBackBar}
            <WorkConversation
              onLatestReply={onLatestReply}
              room="develop"
              key={`develop-stage-conversation:${props.work.id}`}
              placeDraft={stagePlaced}
              asked={stageAsked}
              work={props.work}
              manuscriptId={props.manuscriptId}
              sectionId={props.currentSectionId}
              initialDraft={attentionConversationDraft}
              onStudioPlace={onStudioPlace}
              companion
              quiet
              more={maiaMoreOpen}
              onRead={setLastRead}
              onHasTurns={setStageTalking}
              onReadChapter={props.onCommissionChapterReading}
              onStudioAct={studioAct}
              onEditorialAct={(act) => {
                if (act.kind !== 'focus') return;
                if (act.sectionId !== props.currentSectionId) selectManuscriptLocus(act.sectionId);
                setStageLight((was) => ({ sectionId: act.sectionId, exact: act.exact, n: (was?.n ?? 0) + 1 }));
              }}
              chapterLabel={(id) => { const sec = props.sections.find((x) => x.draftSectionId === id); return sec ? (sec.heading?.trim() || `Section ${sec.position + 1}`) : null; }}
              onClose={() => setAttentionConversationDraft('')}
            />
          </>)}
        />
      </div>
    </div>
  ) : null;

  return (
    <Shell
      mode="develop"
      appearance={props.appearance}
      geometry={useStage
        ? { ...STATE_GEOMETRY['develop-manuscript'], maiaWidth: 440, maiaFloor: 320, bottom: 52 }   /* founder 2026-11-09: chapters on the left again, in the collapsible rail */   /* a strip below the panels for Report a bug / Beta journey, so they cover nothing (founder 2026-11-09) */
        : lensBeside ? { ...STATE_GEOMETRY['develop-manuscript'], maiaWidth: 520, maiaFloor: 360, bottom: 52 }
        : props.field === 'themes' ? STATE_GEOMETRY['develop-themes'] : STATE_GEOMETRY['develop-manuscript']}
      workTitle={props.workTitle || undefined}
      memberInitial=""
      onSelectMode={props.onMode}
      manuscript={<ManuscriptRail sections={props.sections} currentSectionId={props.currentSectionId} onSection={selectManuscriptLocus} />}
      work={stageCenter ?? lensChapter ?? center}
      maia={stageCompanion ?? lensColumn ?? maia}
    />
  );
}
