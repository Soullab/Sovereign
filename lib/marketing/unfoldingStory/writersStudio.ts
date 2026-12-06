/**
 * The Unfolding Story — Writer's Studio experiential prototype (INTERNAL).
 *
 * Structured content for an internal creative review with the Dream Team
 * (SOULLAB-MARKETING-01, #2422). This is ordinary source, not a CMS: edit the
 * copy here.
 *
 * Boundaries (enforced by the test beside this file):
 * - Every block carries a claim class from docs/canon/MARKETING_CLAIM_DISCIPLINE.md.
 *   Writer's Studio is a "Development preview" under release HOLD (#1938), so
 *   nothing about the Studio may be classed 'live'.
 * - Every image names its provenance and is served from /public (no third-party hosts).
 * - Demonstrations are prewritten and labelled. No model call, no input field,
 *   no storage, no analytics, no enrolment or purchase.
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
  atmosphere: 'dawn' | 'dusk' | 'night' | 'paper' | 'ember' | 'tide' | 'aether' | 'dawnReturn';
  image?: StoryImage;
  /** A short manuscript excerpt rendered as a conceptual Studio page. */
  manuscript?: { chapterLabel: string; title: string; excerpt: string; maiaNote: string };
  encounter?: { question: string; prompts: EncounterPrompt[] };
};

export const UNFOLDING_STORY_META = {
  title: 'The Unfolding Story',
  studio: "Writer's Studio",
  stage: 'Internal creative preview',
  disclaimer:
    'An internal model for creative review. Studio scenes are illustrations and every MAIA exchange is prewritten. Nothing here calls an AI, collects information or opens access.',
  principle: 'A simple experience with complex support.',
} as const;

export const UNFOLDING_STORY_CHAPTERS: Chapter[] = [
  {
    id: 'the-call',
    numeral: 'I',
    title: 'The Call',
    movement: 'Recognition',
    headline: 'There is something in you that wants to be written.',
    body: [
      'Perhaps it has been waiting for years.',
      'Perhaps it is only beginning to emerge.',
    ],
    coda: 'Give it somewhere to begin.',
    claim: 'none',
    atmosphere: 'dawn',
    image: {
      src: '/dream/dream-field.svg',
      alt: '',
      provenance: 'Soullab repository: public/dream/dream-field.svg',
    },
  },
  {
    id: 'the-writing-life',
    numeral: 'II',
    title: 'The Writing Life',
    movement: 'Identification',
    headline: 'Writing is a journey into the unknown.',
    body: [
      'There are mornings when the sentence arrives whole, and months when it will not come at all.',
      'Writing asks us to listen, to discover, to question what we thought we meant, and to begin again.',
    ],
    claim: 'none',
    atmosphere: 'paper',
  },
  {
    id: 'the-arrival',
    numeral: 'III',
    title: 'The Arrival',
    movement: 'Possibility',
    headline: 'A place for your work to unfold.',
    body: [
      'A quiet room built around the manuscript: the work in front of you, its shape within reach, and a companion who waits to be asked.',
    ],
    claim: 'designed',
    label: 'Conceptual Studio illustration, not a product screenshot.',
    atmosphere: 'ember',
    image: {
      src: '/writers-studio-hero.jpg',
      alt: 'A warm, lamplit writing room.',
      provenance: "Soullab repository: public/writers-studio-hero.jpg (Writer's Studio Home, 6cc03d77c)",
    },
    manuscript: {
      chapterLabel: 'Chapter One',
      title: 'The things we carry',
      excerpt:
        'I had forgotten the way the morning light entered the kitchen, until that afternoon when I found myself standing in the doorway again…',
      maiaNote:
        'There is something evocative about that doorway. Would you like to explore what makes this memory significant, or stay with the writing itself?',
    },
  },
  {
    id: 'the-encounter',
    numeral: 'IV',
    title: 'The Encounter',
    movement: 'Curiosity',
    headline: 'What is alive in your writing?',
    body: [
      'MAIA does not write for you. It asks the kind of question a thoughtful reader might ask, and then it steps back.',
    ],
    claim: 'designed',
    label: 'Prewritten demonstration of the intended approach. No AI call; nothing you choose is recorded.',
    atmosphere: 'tide',
    encounter: {
      question: 'Choose where you are:',
      prompts: [
        {
          id: 'voice',
          label: 'Find my voice',
          exchange: {
            writer: 'Everything I write sounds like someone else.',
            maia: 'When have you written something that felt unmistakably yours? Perhaps we can explore what was different about that moment.',
          },
        },
        {
          id: 'idea',
          label: 'Explore an idea',
          exchange: {
            writer: 'I keep circling a story about my grandmother’s garden, but I don’t know what it is about.',
            maia: 'What do you see first when you return to that garden? We could stay with the image a while before deciding what it means.',
          },
        },
        {
          id: 'passage',
          label: 'Develop a passage',
          exchange: {
            writer: 'This paragraph works, but it feels flat.',
            maia: 'Which sentence do you trust most? We could look at what it is doing that the others are not, and leave every change to you.',
          },
        },
        {
          id: 'return',
          label: 'Return to my work',
          exchange: {
            writer: 'I haven’t opened this draft in three months.',
            maia: 'Welcome back. Would you like to reread where you left off, or begin with whatever feels alive today?',
          },
        },
      ],
    },
  },
  {
    id: 'the-discovery',
    numeral: 'V',
    title: 'The Discovery',
    movement: 'Imagination',
    headline: 'Sometimes the work knows before we do.',
    body: [
      'A question opens a door you had walked past for years. The image you nearly cut turns out to be the centre of the piece.',
      'The insight is yours. The Studio is simply a place where it has room to arrive.',
    ],
    claim: 'designed',
    label: 'Illustrative moment, not a recorded session.',
    atmosphere: 'aether',
  },
  {
    id: 'the-continuity',
    numeral: 'VI',
    title: 'The Continuity',
    movement: 'Trust',
    headline: 'Return, and find the thread where you left it.',
    body: [
      'Writing happens across seasons. The Studio is being designed so that a work can wait for you, and so that what is kept is always yours to decide.',
    ],
    claim: 'designed',
    label: 'In design and testing; not yet released.',
    atmosphere: 'dusk',
  },
  {
    id: 'the-emergence',
    numeral: 'VII',
    title: 'The Emergence',
    movement: 'Fulfilment',
    headline: 'From fragment to manuscript, from manuscript to book.',
    body: [
      'Pages become chapters. Chapters find their order. One day the work stands on its own, in the world, in your name.',
    ],
    claim: 'vision',
    label: 'Our direction for the Studio, not a present capability.',
    atmosphere: 'night',
  },
  {
    id: 'the-invitation',
    numeral: 'VIII',
    title: 'The Invitation',
    movement: 'Participation',
    headline: 'Your story is still unfolding.',
    body: ['Become the writer you are becoming.'],
    coda: 'Begin with what’s alive.',
    claim: 'none',
    atmosphere: 'dawnReturn',
    image: {
      src: '/holoflower-studio-transparent.png',
      alt: '',
      provenance: 'Soullab repository: public/holoflower-studio-transparent.png (HomeThreshold mark)',
    },
  },
];

/** The only outward link: the existing, already-public Doorway. */
export const UNFOLDING_STORY_EXIT = {
  href: '/explore/writers-studio',
  label: "Read about Writer's Studio",
} as const;
