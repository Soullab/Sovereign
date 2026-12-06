/**
 * The Unfolding Story — shapes only, no copy.
 *
 * Client components import from here. The story's words live in the server-only
 * `writersStudio.ts` and reach the browser only through the role-checked
 * `/api/admin/creative-field?preview=unfolding-story` (founder ruling D1, #2422).
 */

/** 'none' = emotional or literary copy that makes no capability claim. */
export type ClaimClass = 'none' | 'designed' | 'vision';

export type StoryImage = {
  src: string;
  alt: string;
  /** Where the asset came from, so reviewers can trace it. */
  provenance: string;
};

export type Exchange = { writer: string; maia: string };

export type EncounterPrompt = { id: string; label: string; exchange: Exchange };

export type Atmosphere = 'dawn' | 'dusk' | 'night' | 'paper' | 'ember' | 'tide' | 'aether' | 'dawnReturn';

export type Chapter = {
  id: string;
  numeral: string;
  title: string;
  /** The emotional movement the chapter is meant to carry (internal note). */
  movement: string;
  headline: string;
  body: string[];
  coda?: string;
  claim: ClaimClass;
  /** Shown to the reader whenever claim is not 'none'. */
  label?: string;
  atmosphere: Atmosphere;
  image?: StoryImage;
  /** A short manuscript excerpt rendered as a conceptual Studio page. */
  manuscript?: { chapterLabel: string; title: string; excerpt: string; maiaNote: string };
  encounter?: { question: string; prompts: EncounterPrompt[] };
};

export type StoryMeta = {
  title: string;
  studio: string;
  stage: string;
  disclaimer: string;
  principle: string;
};

export type StoryExit = { href: string; label: string };

/** The private-preview payload served by the Creative Field route. */
export type StoryPreview = {
  id: 'unfolding-story';
  meta: StoryMeta;
  chapters: Chapter[];
  exit: StoryExit;
};

/** Preview ids the Creative Field knows. Anything else is a 404. */
export const STORY_PREVIEW_IDS = ['unfolding-story'] as const;
export type StoryPreviewId = (typeof STORY_PREVIEW_IDS)[number];
