/**
 * Soullab Strategic Marketing Roadmap, December 2026 – November 2027.
 *
 * STANDING: PROPOSAL FOR REVIEW — not ratified. Launch order, dates, bundles and
 * ownership assignments are recommendations. Nothing here authorizes a campaign,
 * an entitlement, a price, a deployment or a public claim
 * (docs/canon/MARKETING_CLAIM_DISCIPLINE.md governs internal planning too).
 *
 * Served ONLY through the admin-guarded route `app/api/admin/marketing-roadmap`.
 * Do not import this module from a client component: internal strategy must not
 * ship in a public JavaScript bundle.
 *
 * Provenance: December tasks and all other sections are transcribed from the
 * founder-supplied roadmap text. January and February tasks are DRAFTS derived
 * from the launch waves (§5) and launch cycle (§6), marked `draft: true`, for the
 * Marketing Director to confirm.
 */

/** docs/canon/MARKETING_CLAIM_DISCIPLINE.md — Live / Designed / Vision. */
export type ClaimLayer = 'Live' | 'Designed' | 'Vision';

/**
 * A roadmap task. `id` is permanent: shared progress is stored against it, so it must
 * never be reused for a different task. Reword `text` freely; to replace a task, give
 * the new one a new id.
 */
export type PlanTask = { id: string; text: string };

export type PlanMonth = {
  id: 'dec' | 'jan' | 'feb';
  label: string;
  title: string;
  draft: boolean;
  note?: string;
  weeks: { title: string; tasks: PlanTask[] }[];
};

/**
 * A Studio on the portfolio board. `id` is permanent (see PlanTask). `ownerIssue` is the
 * Soullab/Sovereign issue that owns the Studio's release, per SOULLAB-MARKETING-01 (#2422);
 * null where no owner lane exists yet (those Studios appear in vision storytelling only).
 */
export type PortfolioStudio = { id: string; name: string; ownerIssue: number | null };

/** Marketing planning statuses. A planning note only: never a release state. */
export const PLANNING_STATUSES = ['unassessed', 'preparing', 'ready', 'active', 'held'] as const;
export type PlanningStatus = (typeof PLANNING_STATUSES)[number];

export const ROADMAP_STANDING = {
  status: 'proposal' as const,
  ratified: false,
  notice:
    'Proposal for review, not ratified. Launch order, dates, bundles and ownership are recommendations. ' +
    'No campaigns or deployments have been initiated. Checkmarks and Studio statuses on this page are ' +
    'shared planning notes, recorded with who changed them and when. They do not authorize or activate ' +
    "anything: each Studio's release is decided in its own owner issue.",
};

export const ROADMAP = {
  title: 'Strategic Marketing Roadmap',
  owner: 'Heather Hampton · Marketing Director',
  period: 'December 2026 – November 2027',
  tagline: 'For the life you live. For the world we make.',
  strategy:
    'Doorway-led growth. Each Studio becomes an independently marketable offering, while every Studio ' +
    'contributes to the larger Soullab brand and environment. We need a repeatable process through which ' +
    'each Studio can enter the marketplace when ready, not a simultaneous launch of everything.',

  phases: [
    { id: 'I', name: 'Foundation', period: 'Dec–Feb', objective: 'Establish brand, Doorways and marketing operations' },
    { id: 'II', name: 'Activation', period: 'Mar–May', objective: 'Launch selected Studios and establish acquisition' },
    { id: 'III', name: 'Expansion', period: 'Jun–Aug', objective: 'Grow participation, partnerships and revenue' },
    { id: 'IV', name: 'Ecosystem', period: 'Sep–Nov', objective: 'Connect the offerings into a mature commercial environment' },
  ],

  workstreams: [
    { n: '01', name: 'Brand & Culture', scope: 'Master identity, positioning, visual language and public presence.', owners: 'Heather + Founder' },
    { n: '02', name: 'Studio Doorways', scope: 'Audience strategies, landing experiences and à la carte offerings for each Studio.', owners: 'Heather + Product' },
    { n: '03', name: 'Content & Creative', scope: 'Original teachings, storytelling, films, newsletters and campaigns.', owners: 'Heather + Creative + MAIA' },
    { n: '04', name: 'Commercial Development', scope: 'Pricing, membership, bundles, partnerships and revenue.', owners: 'Heather + Founder' },
    { n: '05', name: 'Marketing Intelligence', scope: 'AI discoverability, analytics, audience understanding and campaign tools.', owners: 'Heather + JARVIS + Engineering' },
    { n: '06', name: 'Community & Relationships', scope: 'Practitioners, ambassadors, events, academies and member participation.', owners: 'Heather + Community Leads' },
  ],

  plan: [
    {
      id: 'dec', label: 'December', title: 'Establish the foundation', draft: false,
      weeks: [
        {
          title: 'Strategic alignment',
          tasks: [
            { id: 'dec-w1-founder-and-heather-strategy', text: 'Founder and Heather strategy session' },
            { id: 'dec-w1-confirm-master-brand-positioning', text: 'Confirm master brand positioning' },
            { id: 'dec-w1-inventory-existing-offerings-and', text: 'Inventory existing offerings and assets' },
            { id: 'dec-w1-establish-responsibilities-and-approval', text: 'Establish responsibilities and approval boundaries' },
          ],
        },
        {
          title: 'Audience and Doorway mapping',
          tasks: [
            { id: 'dec-w2-identify-audiences-for-each', text: 'Identify audiences for each Studio' },
            { id: 'dec-w2-audit-existing-public-doorways', text: 'Audit existing public Doorways' },
            { id: 'dec-w2-map-a-la-carte', text: 'Map à la carte offerings' },
            { id: 'dec-w2-establish-studio-readiness-matrix', text: 'Establish Studio readiness matrix' },
          ],
        },
        {
          title: 'Creative identity',
          tasks: [
            { id: 'dec-w3-develop-shared-visual-language', text: 'Develop shared visual language' },
            { id: 'dec-w3-establish-studio-campaign-identities', text: 'Establish Studio campaign identities' },
            { id: 'dec-w3-build-approved-messaging-library', text: 'Build approved messaging library' },
            { id: 'dec-w3-inventory-original-founder-content', text: 'Inventory original founder content' },
          ],
        },
        {
          title: 'Marketing operations',
          tasks: [
            { id: 'dec-w4-establish-publishing-calendar', text: 'Establish publishing calendar' },
            { id: 'dec-w4-set-up-privacy-preserving', text: 'Set up privacy-preserving measurement' },
            { id: 'dec-w4-create-campaign-templates', text: 'Create campaign templates' },
            { id: 'dec-w4-prepare-january-creative-assets', text: 'Prepare January creative assets' },
          ],
        },
      ],
    },
    {
      id: 'jan', label: 'January', title: "Prepare Wave 1: Writer's Studio and MAIA", draft: true,
      note: 'Draft for Heather to confirm, derived from the launch waves and launch cycle. The source plan listed only December.',
      weeks: [
        {
          title: 'Readiness and positioning',
          tasks: [
            { id: 'jan-w1-confirm-writers-studio-and', text: "Confirm Writer's Studio and MAIA readiness gate status" },
            { id: 'jan-w1-finalize-wave-1-positioning', text: 'Finalize Wave 1 positioning and audiences' },
            { id: 'jan-w1-confirm-wave-1-commercial', text: 'Confirm Wave 1 commercial offering with founder' },
            { id: 'jan-w1-hold-first-weekly-product', text: 'Hold first weekly Product & Marketing Council' },
          ],
        },
        {
          title: 'Doorway build',
          tasks: [
            { id: 'jan-w2-draft-writers-studio-doorway', text: "Draft Writer's Studio Doorway" },
            { id: 'jan-w2-draft-maia-doorway', text: 'Draft MAIA Doorway' },
            { id: 'jan-w2-prepare-demonstrations-of-verified', text: 'Prepare demonstrations of verified capabilities only' },
            { id: 'jan-w2-produce-wave-1-campaign', text: 'Produce Wave 1 campaign assets' },
          ],
        },
        {
          title: 'Introduce',
          tasks: [
            { id: 'jan-w3-publish-educational-content-and', text: 'Publish educational content and previews' },
            { id: 'jan-w3-brief-writing-teacher-and', text: 'Brief writing-teacher and author partners' },
            { id: 'jan-w3-launch-newsletter-series', text: 'Launch newsletter series' },
            { id: 'jan-w3-check-every-claim-against', text: 'Check every claim against the Readiness Register' },
          ],
        },
        {
          title: 'Invite',
          tasks: [
            { id: 'jan-w4-open-approved-early-access', text: 'Open approved early access list' },
            { id: 'jan-w4-send-launch-communication-for', text: 'Send launch communication for approval' },
            { id: 'jan-w4-confirm-measurement-is-live', text: 'Confirm measurement is live before launch' },
            { id: 'jan-w4-monthly-strategy-review', text: 'Monthly strategy review' },
          ],
        },
      ],
    },
    {
      id: 'feb', label: 'February', title: 'Open Wave 1 and prepare Wave 2', draft: true,
      note: 'Draft for Heather to confirm. Launch proceeds only if the Wave 1 readiness gate is satisfied.',
      weeks: [
        {
          title: 'Open the Doorway',
          tasks: [
            { id: 'feb-w1-launch-wave-1-if', text: 'Launch Wave 1 if the gate is satisfied' },
            { id: 'feb-w1-run-organic-campaigns', text: 'Run organic campaigns' },
            { id: 'feb-w1-monitor-introductory-experience-and', text: 'Monitor introductory experience and purchase' },
            { id: 'feb-w1-log-support-questions-and', text: 'Log support questions and member feedback' },
          ],
        },
        {
          title: 'Understand',
          tasks: [
            { id: 'feb-w2-t-2-activation-and', text: 'T+2 activation and conversion review' },
            { id: 'feb-w2-collect-member-experience-in', text: 'Collect member experience in their own words' },
            { id: 'feb-w2-report-findings-to-the', text: 'Report findings to the Council' },
            { id: 'feb-w2-adjust-wave-1-messaging', text: 'Adjust Wave 1 messaging' },
          ],
        },
        {
          title: 'Wave 2 preparation',
          tasks: [
            { id: 'feb-w3-research-astrology-and-divination', text: 'Research Astrology and Divination audiences' },
            { id: 'feb-w3-confirm-wave-2-readiness', text: 'Confirm Wave 2 readiness with Product' },
            { id: 'feb-w3-draft-wave-2-positioning', text: 'Draft Wave 2 positioning' },
            { id: 'feb-w3-identify-astrologer-partners', text: 'Identify astrologer partners' },
          ],
        },
        {
          title: 'Develop and review',
          tasks: [
            { id: 'feb-w4-t-4-retention-review', text: 'T+4 retention review for Wave 1' },
            { id: 'feb-w4-decide-whether-paid-growth', text: 'Decide whether paid growth is worth testing' },
            { id: 'feb-w4-record-first-performance-baseline', text: 'Record first performance baseline' },
            { id: 'feb-w4-phase-i-retrospective-and', text: 'Phase I retrospective and Phase II plan' },
          ],
        },
      ],
    },
  ] as PlanMonth[],

  decemberDeliverables: [
    ['Soullab Brand Guide', 'Consistency across all communications', 'Heather'],
    ['Studio Portfolio', 'Inventory of all marketable offerings', 'Heather + Product'],
    ['Doorway Blueprint', 'Repeatable public landing experience', 'Heather + Design'],
    ['Commercial Matrix', 'À la carte, membership and Pro options', 'Founder + Heather'],
    ['Content Library', 'Approved knowledge and creative assets', 'Heather + Founder'],
    ['Audience Profiles', 'Clear initial communities', 'Heather'],
    ['Readiness Register', 'Prevent premature campaigns', 'Product + Engineering'],
    ['Marketing Calendar', 'Coordinate publishing and launches', 'Heather'],
    ['Measurement Framework', 'Establish evidence-based growth', 'Heather + Engineering'],
  ],

  waves: [
    { n: 1, when: 'Jan – Feb', studios: ["Writer's Studio", 'MAIA'], aim: 'Establish the creative and relational proposition.' },
    { n: 2, when: 'Mar – Apr', studios: ['Astrology Studio', 'Divination Studio'], aim: 'Reach established communities of symbolic and developmental exploration.' },
    { n: 3, when: 'Apr – May', studios: ['Sound Studio', 'Practices'], aim: 'Introduce experiential, embodied and creative offerings.' },
    { n: 4, when: 'Jun – Aug', studios: ['Relationship Studio', 'Community', 'Academies'], aim: 'Expand into relational, educational and collective participation.' },
  ],
  wavesNote:
    "An initial sequencing recommendation. It must be adjusted to actual product maturity and Heather's audience research. " +
    'Wave 1 falls inside Phase I (Foundation) while activation is planned from March; this overlap is unresolved.',

  /**
   * Story candidates: product stories marketing may PREPARE, each carrying its claim layer
   * (docs/canon/MARKETING_CLAIM_DISCIPLINE.md). Only a `Live` story may be promoted publicly;
   * `Designed` stories may be planned and drafted but not published. Re-tag when standing changes.
   */
  stories: [
    {
      name: 'Reflections · the Web',
      wave: 1,
      studio: 'MAIA',
      layer: 'Designed' as ClaimLayer,
      story:
        'A second way to look at what you kept: your Reflections on a river of time, in the colours you know, ' +
        'with threads only where you carried something into your life — a Change, a Decision, your Daily Anchor.',
      centerOfGravity: 'The member sees their own kept moments over time. MAIA draws nothing and names nothing.',
      standing:
        'Built on a branch, not merged (Life Web step 1, Soullab/Sovereign#2424, 2026-11-26); ' +
        'not deployed and not witnessed by a member. ' +
        'Threads drawn by the member, named gatherings and MAIA offers are later steps and not built.',
      gate: 'Becomes Live only after a member/device witness on the deployed build is recorded in the Reflections contract.',
      source: 'docs/programme/REFLECTIONS_LIFE_WEB_DESIGN_2026-11-25.md · docs/design/contracts/reflections-room.md',
      /** Where the member/device witness is recorded. Required before `layer` may be Live. */
      witness: null as string | null,
    },
  ],
  storiesNote:
    'Stories may be prepared ahead of readiness. Only stories marked Live may appear in public promotion; ' +
    'never describe a Designed story as available.',

  launchCycle: [
    ['T−4 wk', 'Prepare', 'Positioning, audiences, commercial offering and readiness'],
    ['T−3 wk', 'Build', 'Doorway, demonstrations, content and campaign assets'],
    ['T−2 wk', 'Introduce', 'Educational content, previews and partner introductions'],
    ['T−1 wk', 'Invite', 'Approved early access, newsletter and launch communication'],
    ['Launch', 'Open the Doorway', 'Organic campaigns, introductory experience and purchase'],
    ['T+2 wk', 'Understand', 'Activation, feedback, support and conversion review'],
    ['T+4 wk', 'Develop', 'Refine campaign, establish retention and evaluate paid growth'],
  ],
  launchGate:
    'The launch clock only proceeds when the relevant readiness gate is satisfied. Marketing preparation can happen earlier, ' +
    'but public promotion of unavailable functionality cannot.',

  commerceRequirements: ['Shared identity', 'Consistent commerce', 'Studio-specific entitlements', 'Transparent pricing', 'Preserved member work', 'Permission-controlled continuity'],

  bundles: [
    { name: 'The Creative Life', kind: 'Proposed bundle', parts: 'Writing + Sound + MAIA' },
    { name: 'The Symbolic Life', kind: 'Proposed bundle', parts: 'Astrology + Divination + MAIA' },
    { name: 'The Relational Life', kind: 'Proposed bundle', parts: 'Relationships + Practices + MAIA' },
    { name: 'The Soullab Life', kind: 'Proposed membership', parts: 'Multiple Studios + Community' },
  ],
  bundlesNote: 'Conceptual packages to explore, not decisions to implement new entitlements.',

  partnerships: [
    ['Authors and writing teachers', "Workshops, creative salons and Writer's Academy"],
    ['Astrologers', 'Professional demonstrations and education'],
    ['Therapists and coaches', 'Reflective and professional tools within appropriate boundaries'],
    ['Musicians and sound artists', 'Sound experiences and creative collaborations'],
    ['Embodiment practitioners', 'Elemental practices and educational events'],
    ['Retreat centers', 'Hybrid physical and digital experiences'],
    ['Researchers', 'Papers, case studies and public conversations'],
  ],

  ecosystem: [
    ['Broader Soullab membership', 'Participation across multiple Studios'],
    ['Academies', 'Education and deeper engagement'],
    ['Practitioner network', 'Distributed expertise and community growth'],
    ['Marketing intelligence', 'Increasingly integrated creative and analytical capabilities'],
    ['Public knowledge catalog', 'Accurate discovery through external AI agents'],
    ['Soullab cultural programming', 'Salons, interviews, publications and experiences'],
    ['AIN OS positioning', 'A coordinated but distinct professional and developer narrative'],
  ],

  alignment:
    'A Shared Product & Marketing Council (Founder · Heather · Product · Engineering) meets weekly for 30 minutes, with a monthly ' +
    'strategy review. Heather brings market evidence into product development; JARVIS and Engineering bring verified product ' +
    'capabilities into marketing; the founder holds the larger vision and commercial direction.',

  dependencies: [
    ['Canonical Studio inventory', 'P0', 'Accurate marketing portfolio'],
    ['Individual public Doorways', 'P0', 'Independent acquisition'],
    ['Shared identity and onboarding', 'P0', 'Frictionless entry'],
    ['Studio-specific entitlements', 'P0', 'À la carte commerce'],
    ['Approved pricing and billing', 'P0', 'Sustainable revenue'],
    ['Privacy-preserving analytics', 'P0', 'Campaign measurement'],
    ['Public knowledge catalog', 'P1', 'Search and AI discoverability'],
    ['Creative asset library', 'P1', 'Consistent brand production'],
    ['Campaign attribution', 'P1', 'Understand acquisition performance'],
    ['Consent-controlled continuity', 'P1', 'Interconnected member experience'],
    ['Marketing intelligence workspace', 'P2', 'Integrated marketing operations'],
    ['Agent interoperability', 'P2', 'External AI-mediated discovery'],
  ],
  dependenciesNote: 'Requirements to evaluate against the existing architecture first, not instructions to create another application.',

  /**
   * MKT-CC-03 plain-language guide, for a founder working with marketers rather than being one.
   * `openQuestions` are POINTERS to decisions recorded on their owner issues, transcribed from
   * #2422 on 2026-11-29. They are not a decision record: rulings are made and kept on the issue.
   */
  guide: {
    glossary: [
      { term: 'Doorway', meaning: 'The public entrance for one Studio: the page and first experience a newcomer meets before they know anything else about Soullab.' },
      { term: 'Doorway-led growth', meaning: 'Grow by opening one Studio at a time to the people it suits, instead of launching all of Soullab at once.' },
      { term: 'Wave', meaning: 'A group of Studios launched together. Four waves are proposed across the year.' },
      { term: 'Launch cycle', meaning: 'The same eight-week routine for every Studio. T is launch day; T−4 means four weeks before it and T+2 two weeks after.' },
      { term: 'Readiness gate', meaning: 'The check that the product really works before anyone promotes it. Marketing can prepare early but cannot announce what is not ready.' },
      { term: 'Readiness Register', meaning: 'The shared list of what each Studio can actually do today, kept by Product and Engineering.' },
      { term: 'Acquisition', meaning: 'How new people find Soullab and arrive.' },
      { term: 'Activation', meaning: 'Whether a newcomer reaches a first moment of real value, not just signs up.' },
      { term: 'Conversion', meaning: 'The share of visitors who take the step you hoped for, such as starting a trial or paying.' },
      { term: 'Retention', meaning: 'Whether people keep coming back in the weeks that follow.' },
      { term: 'À la carte', meaning: 'Buying one Studio on its own instead of a whole membership.' },
      { term: 'Bundle', meaning: 'A few Studios offered together. Here they are ideas to test, not products to build.' },
      { term: 'Entitlement', meaning: "The system's record of what a member has access to. Changing it is engineering work, never a marketing setting." },
      { term: 'Attribution', meaning: 'Knowing which campaign or channel brought someone in.' },
      { term: 'Organic and paid', meaning: 'Organic is reach you earn through content, newsletters and partners. Paid is advertising, which is held until separately ruled.' },
      { term: 'Baseline', meaning: 'The first real measurements. Targets are set only after there is one, so goals come from evidence, not hope.' },
      { term: 'Messaging library', meaning: 'Approved wording about what each Studio is and does, so everyone describes it the same way and accurately.' },
      { term: 'Claim layer', meaning: 'Whether a story is Live (working and witnessed), Designed (built or planned, not yet witnessed) or Vision. Only Live stories may be promoted publicly.' },
    ],
    openQuestions: [
      { id: 'writers-price', question: "What will Writer's Studio cost?", where: 'STUDIO-A-LA-CARTE-01 R1, via #2422', issue: 2422 },
      { id: 'writers-scope', question: "What exactly is in the Writer's Studio release?", where: "Writer's Studio owner record", issue: 1938 },
      { id: 'revenue-unit', question: 'Should we build a way to record revenue? It needs its own approval because it changes the database.', where: '#2422', issue: 2422 },
      { id: 'paid-spend', question: 'Will we spend money on advertising, and when?', where: 'MKT-D2, on #2422', issue: 2422 },
      { id: 'deletion-claims', question: 'When may marketing promise that members can export or delete their work?', where: "MKT-D3, after Writer's Studio Gate 2 (#1938)", issue: 2422 },
      { id: 'continuity-wording', question: "How may we describe MAIA's relational continuity in public? The proposed wording is not cleared yet.", where: 'Ruling 4, on #2422', issue: 2422 },
    ],
    openQuestionsAsOf: '2026-11-29',
    studioWave: { maia: 1, writers: 1, astrology: 2, divination: 2, sound: 3, practices: 3, relationships: 4, community: 4, academies: 4 } as Record<string, number>,
    studioNext: {
      unassessed: 'Assess readiness with Product and Engineering and add it to the Readiness Register.',
      preparing: 'Work through Prepare, Build, Introduce and Invite. Public promotion waits for the readiness gate.',
      ready: 'Take it to the Product & Marketing Council for the readiness gate. Launch is decided on its owner issue.',
      active: 'Run the two-week Understand and four-week Develop reviews.',
      held: 'Held. It resumes only when someone records a new status.',
    } as Record<PlanningStatus, string>,
  },

  studios: [
    { id: 'maia', name: 'MAIA', ownerIssue: 1819 },
    { id: 'writers', name: "Writer's Studio", ownerIssue: 1938 },
    { id: 'astrology', name: 'Astrology', ownerIssue: 1893 },
    { id: 'divination', name: 'Divination', ownerIssue: 1895 },
    { id: 'sound', name: 'Sound', ownerIssue: 1979 },
    { id: 'relationships', name: 'Relationships', ownerIssue: null },
    { id: 'practices', name: 'Practices', ownerIssue: null },
    { id: 'community', name: 'Community', ownerIssue: null },
    { id: 'academies', name: 'Academies', ownerIssue: null },
  ] as PortfolioStudio[],

  evaluation: [
    ['Brand', 'Soullab has a recognizable identity and clear positioning'],
    ['Doorways', 'Each released Studio has an effective independent entrance'],
    ['Commerce', 'Members can participate à la carte without unnecessary friction'],
    ['Audience', 'We understand who values each Studio and why'],
    ['Revenue', 'We establish sustainable acquisition and recurring participation'],
    ['Content', 'Original Soullab knowledge drives a consistent publishing ecosystem'],
    ['Discovery', 'Search engines and AI agents accurately represent our offerings'],
    ['Community', 'Practitioners and members contribute meaningfully'],
    ['Intelligence', 'Heather has useful, integrated marketing capabilities'],
    ['Trust', 'Member sovereignty and privacy remain intact'],
  ],
  evaluationNote:
    'No arbitrary revenue, follower or conversion targets until a first reliable performance baseline exists. ' +
    'After that, Heather develops evidence-based quarterly targets for each Studio.',

  northStar: {
    headline: 'Many Doorways. One House.',
    subline: 'A living environment for human creativity, connection and development.',
    lines: [
      "Heather's mandate is to make Soullab visible, accessible, understood and commercially sustainable without diminishing the depth of what we are creating.",
      'The individual Studios provide the immediate reasons to enter. The larger Soullab environment provides the reasons to belong. MAIA provides the possibility of continuity. AIN OS provides the foundation for intelligence in relationship.',
    ],
    bridge: 'Marketing becomes the bridge between the life people are already living and the possibilities Soullab opens for them.',
  },
};

export type StrategicRoadmap = typeof ROADMAP;

/** Every task id, in plan order. */
export function roadmapTaskIds(): string[] {
  return ROADMAP.plan.flatMap((m) => m.weeks.flatMap((w) => w.tasks.map((t) => t.id)));
}

export function findRoadmapTask(id: string): PlanTask | undefined {
  for (const m of ROADMAP.plan) for (const w of m.weeks) for (const t of w.tasks) if (t.id === id) return t;
  return undefined;
}

export function findRoadmapStudio(id: string): PortfolioStudio | undefined {
  return ROADMAP.studios.find((s) => s.id === id);
}

/**
 * Before progress was shared, the page kept checkmarks in the browser under positional keys
 * (`dec-0-2` = December, week 1, task 3) and Studio statuses under Studio names. These map
 * those keys onto today's stable ids, for the one-time, person-confirmed import only.
 */
export function legacyTaskKeyToId(key: string): string | undefined {
  const m = /^(dec|jan|feb)-(\d+)-(\d+)$/.exec(key);
  if (!m) return undefined;
  return ROADMAP.plan.find((p) => p.id === m[1])?.weeks[Number(m[2])]?.tasks[Number(m[3])]?.id;
}

export function legacyStudioNameToId(name: string): string | undefined {
  return ROADMAP.studios.find((s) => s.name === name)?.id;
}
