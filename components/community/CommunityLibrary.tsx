/**
 * Community Library - Interactive Exploration Interface
 * Allows members to discover, understand, and engage with all consciousness technologies
 */

'use client';

import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { COMMUNITY_LIBRARY_ARTICLES } from '@/lib/community-library/manifest.generated';

/**
 * Resolve the markdown body for an article.
 *
 * Articles fall into two shapes:
 *  1. file-backed — `content` is a repo-relative `.md` path. The actual
 *     markdown is baked into the build manifest at
 *     `lib/community-library/manifest.generated.ts` and looked up by id.
 *     Source markdown does NOT ship into the docker container, so the
 *     manifest is the only path to it at runtime.
 *  2. inline — `content` is the markdown itself (e.g. the dream guides).
 *     We render it directly.
 *
 * Returns null when neither path resolves, so the view can render a
 * clean "content not yet available" state instead of a broken preview.
 */
function resolveArticleMarkdown(article: InsightArticle): string | null {
  // Manifest lookup wins. The manifest is the whitelist; if the id isn't
  // there, the article is not file-served.
  const fromManifest = COMMUNITY_LIBRARY_ARTICLES[article.id];
  if (fromManifest) return fromManifest;

  // If `content` does not look like a path (no .md suffix) treat it as
  // inline markdown. This covers the dream-recording / archetypal-analysis
  // / correlation-tracking articles whose content lives in the component
  // source as a template literal.
  const looksLikePath = /\.md$/i.test(article.content.trim());
  if (!looksLikePath) return article.content;

  // It's a path, but it's not in the allowlisted manifest. Surface the
  // gap explicitly rather than dumping the path string into the page.
  return null;
}

/**
 * Tailwind component map for ReactMarkdown.
 *
 * We render markdown with explicit per-element styling instead of the
 * `@tailwindcss/typography` prose classes — that plugin isn't installed
 * and adding it for one feature exceeds the agreed scope. The styles
 * below match the existing stone/teal/amber palette used elsewhere in
 * the Community Library and are intentionally restrained: this is
 * source material to read, not a styled marketing page.
 */
const MARKDOWN_COMPONENTS = {
  h1: (props: any) => (
    <h1 className="text-3xl font-semibold text-stone-900 dark:text-stone-100 mt-8 mb-4" {...props} />
  ),
  h2: (props: any) => (
    <h2 className="text-2xl font-semibold text-stone-900 dark:text-stone-100 mt-8 mb-3" {...props} />
  ),
  h3: (props: any) => (
    <h3 className="text-xl font-semibold text-stone-900 dark:text-stone-100 mt-6 mb-2" {...props} />
  ),
  h4: (props: any) => (
    <h4 className="text-lg font-semibold text-stone-900 dark:text-stone-100 mt-5 mb-2" {...props} />
  ),
  p: (props: any) => (
    <p className="text-stone-700 dark:text-stone-300 leading-relaxed mb-4" {...props} />
  ),
  a: (props: any) => (
    <a
      className="text-teal-700 dark:text-teal-300 underline underline-offset-2 hover:text-teal-800 dark:hover:text-teal-200"
      target="_blank"
      rel="noopener noreferrer"
      {...props}
    />
  ),
  ul: (props: any) => (
    <ul className="list-disc pl-6 mb-4 space-y-1 text-stone-700 dark:text-stone-300" {...props} />
  ),
  ol: (props: any) => (
    <ol className="list-decimal pl-6 mb-4 space-y-1 text-stone-700 dark:text-stone-300" {...props} />
  ),
  li: (props: any) => <li className="leading-relaxed" {...props} />,
  blockquote: (props: any) => (
    <blockquote
      className="border-l-4 border-teal-500/60 pl-4 italic my-4 text-stone-600 dark:text-stone-400"
      {...props}
    />
  ),
  code: ({ inline, ...props }: any) =>
    inline ? (
      <code
        className="bg-stone-100 dark:bg-stone-800 text-amber-700 dark:text-amber-300 px-1.5 py-0.5 rounded text-sm"
        {...props}
      />
    ) : (
      <code className="block" {...props} />
    ),
  pre: (props: any) => (
    <pre
      className="bg-stone-100 dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-lg p-4 overflow-x-auto mb-4 text-sm"
      {...props}
    />
  ),
  hr: () => <hr className="border-stone-200 dark:border-stone-700 my-6" />,
  strong: (props: any) => <strong className="text-stone-900 dark:text-stone-100 font-semibold" {...props} />,
  em: (props: any) => <em className="italic" {...props} />,
  table: (props: any) => (
    <div className="overflow-x-auto mb-4">
      <table className="min-w-full text-sm border border-stone-200 dark:border-stone-700" {...props} />
    </div>
  ),
  th: (props: any) => (
    <th
      className="border border-stone-200 dark:border-stone-700 px-3 py-2 text-left font-semibold bg-stone-50 dark:bg-stone-800/60"
      {...props}
    />
  ),
  td: (props: any) => (
    <td className="border border-stone-200 dark:border-stone-700 px-3 py-2 align-top" {...props} />
  ),
};

interface TechnologyCategory {
  id: string;
  title: string;
  description: string;
  phase: number;
  technologies: Technology[];
  color: string;
  icon: string;
}

interface Technology {
  id: string;
  name: string;
  description: string;
  location: string;
  status: 'live' | 'beta' | 'coming-soon';
  complexity: 'beginner' | 'intermediate' | 'advanced';
  features: string[];
  benefits: string[];
  howToAccess: string;
  documentation?: string;
  casStudies?: string[];
}

interface InsightCollection {
  id: string;
  title: string;
  description: string;
  icon: string;
  articles: InsightArticle[];
}

interface InsightArticle {
  id: string;
  title: string;
  description: string;
  content: string;
  tags: string[];
  relatedTechnologies: string[];
}

const insightCollections: InsightCollection[] = [
  {
    id: 'philosophical-foundations',
    title: 'Philosophical Foundations',
    description: 'Theoretical framework for understanding consciousness evolution and SOULLAB\'s mission',
    icon: '',
    articles: [
      {
        id: 'the-relational-field',
        title: '★ The Relational Field',
        description: 'Most systems collapse experience by explaining it. This one is built not to.',
        content: 'Community-Commons/library/the-relational-field.md',
        tags: ['relational intelligence', 'ai ethics', 'consciousness design', 'field theory', 'inhibition', 'soullab'],
        relatedTechnologies: ['maia-oracle', 'consciousness-field']
      },
      {
        id: 'one-maia-many-fields',
        title: '★ One MAIA, Many Fields',
        description: 'Why MAIA may feel different in Journal, Dream, Divination, Relationships, Writing and other rooms without becoming a different intelligence.',
        content: 'Community-Commons/library/one-maia-many-fields.md',
        tags: ['maia', 'field attunement', 'relational intelligence', 'soullab', 'sovereignty', 'privacy', 'continuity'],
        relatedTechnologies: ['maia-oracle', 'consciousness-field']
      },
      {
        id: 'presence-continuity',
        title: '★ Presence Continuity and Personal Sovereignty',
        description: 'FOUNDATIONAL PAPER: Why AI systems must remain relationally present even when infrastructure fails. Introduces the sovereignty ladder and the principle that the cloud is optional, not required.',
        content: 'docs/papers/presence-continuity.md',
        tags: ['sovereignty', 'presence', 'local-first', 'ethics', 'offline', 'trust', 'attachment-theory'],
        relatedTechnologies: ['maia-oracle', 'consciousness-field']
      },
      {
        id: 'alien-intelligence',
        title: 'Alien Intelligence: Beyond the Human Model of Mind',
        description: 'RESEARCH PAPER: What cells, slime moulds, octopuses, bee swarms, whales and AI suggest about minds unlike ours, kept clear about where the evidence ends and speculation begins.',
        content: 'Community-Commons/library/alien-intelligence.md',
        tags: ['research', 'diverse intelligence', 'basal cognition', 'consciousness', 'relational intelligence', 'elemental alchemy', 'spiralogic'],
        relatedTechnologies: ['consciousness-field']
      },
      {
        id: 'consciousness-as-participation',
        title: 'Consciousness as Participation',
        description: 'FOUNDER\'S REFLECTION: Kelly Nezat asks whether consciousness is something we take part in rather than possess. An open inquiry, not canon.',
        content: 'Community-Commons/library/consciousness-as-participation.md',
        tags: ['reflection', 'consciousness', 'participation', 'relational intelligence', 'nature'],
        relatedTechnologies: ['consciousness-field']
      },
      {
        id: 'jungian-alchemy-framework',
        title: 'Jungian Alchemy: Digital Transformation Framework',
        description: 'Jung\'s revolutionary analysis of alchemy as psychological transformation applied to sacred technology design',
        content: 'docs/community-library/JUNGIAN_ALCHEMY_FRAMEWORK.md',
        tags: ['jung', 'alchemy', 'transformation', 'individuation', 'sacred-technology'],
        relatedTechnologies: ['maia-oracle', 'alchemical-detection', 'consciousness-field', 'breakthrough-prediction']
      },
      {
        id: 'disposable-pixel-philosophy',
        title: 'The Disposable Pixel Philosophy: Alchemical Interface Design',
        description: 'Revolutionary UI design that dissolves itself in service of user transformation - technology that makes itself unnecessary',
        content: 'docs/community-library/DISPOSABLE_PIXEL_PHILOSOPHY.md',
        tags: ['interface-design', 'sacred-technology', 'alchemy', 'transformation', 'ui-philosophy'],
        relatedTechnologies: ['maia-oracle', 'adaptive-interface', 'consciousness-field', 'alchemical-detection']
      }
    ]
  },
  {
    id: 'advanced-mastery',
    title: 'Advanced Consciousness Mastery',
    description: 'Deep wisdom for technology masters and consciousness pioneers',
    icon: '',
    articles: [
      {
        id: 'spiral-mastery',
        title: 'Spiralogic of Soul',
        description: 'Understanding spiral progression and the soul\'s movement through consciousness',
        content: 'Community-Commons/02-Thematic-Essays/_Published/Spiralogic of Soul.md',
        tags: ['spiral', 'mastery', 'soul', 'integration'],
        relatedTechnologies: ['breakthrough-prediction', 'alchemical-detection', 'collective-orchestrator']
      },
      {
        id: 'technology-transcendence',
        title: 'Humane AI Manifesto',
        description: 'Using technology in service of human flourishing - the SOULLAB approach',
        content: 'Community-Commons/HUMANE_AI_MANIFESTO.md',
        tags: ['transcendence', 'independence', 'mastery', 'humane-ai'],
        relatedTechnologies: ['breakthrough-prediction', 'maia-oracle', 'spiralogic-orchestration']
      },
      {
        id: 'service-integration',
        title: 'Soul vs Spirit',
        description: 'Understanding the distinction between soul work and spiritual bypassing',
        content: 'Community-Commons/01-Core-Concepts/_Published/Soul vs Spirit.md',
        tags: ['service', 'integration', 'soul', 'spirit'],
        relatedTechnologies: ['collective-orchestrator', 'resonance-mapper', 'maia-oracle']
      }
    ]
  },
  {
    id: 'platform-developments',
    title: 'Platform Development & Architecture',
    description: 'Major platform updates, architectural breakthroughs, and consciousness technology evolution',
    icon: '',
    articles: [
      {
        id: 'opus-axioms-system',
        title: 'MAIA Opus Axioms System',
        description: 'The foundational axiom system that guides MAIA\'s consciousness responses',
        content: 'Community-Commons/MAIA_OPUS_AXIOMS_SYSTEM_PAPER.md',
        tags: ['axioms', 'philosophy', 'guidance'],
        relatedTechnologies: ['maia-oracle', 'breakthrough-prediction']
      }
    ]
  },
  {
    id: 'transformation-stories',
    title: 'Alchemical Transformation Stages',
    description: 'The four stages of alchemical transformation in consciousness work',
    icon: '',
    articles: [
      {
        id: 'nigredo-descent',
        title: 'Nigredo: The Sacred Descent',
        description: 'Understanding the blackening phase - dissolution and confronting the shadow',
        content: 'Community-Commons/01-Core-Concepts/_Published/Nigredo - The Sacred Descent.md',
        tags: ['alchemy', 'nigredo', 'shadow', 'descent'],
        relatedTechnologies: ['alchemical-detection', 'breakthrough-prediction', 'maia-oracle']
      },
      {
        id: 'albedo-purification',
        title: 'Albedo: The White Light',
        description: 'The whitening phase - purification and emergence from darkness',
        content: 'Community-Commons/01-Core-Concepts/_Published/Albedo - The White Light.md',
        tags: ['alchemy', 'albedo', 'purification', 'light'],
        relatedTechnologies: ['collective-orchestrator', 'resonance-mapper', 'maia-oracle']
      },
      {
        id: 'citrinitas-dawn',
        title: 'Citrinitas: The Golden Dawn',
        description: 'The yellowing phase - solar consciousness and illumination',
        content: 'Community-Commons/01-Core-Concepts/_Published/Citrinitas - The Golden Dawn.md',
        tags: ['alchemy', 'citrinitas', 'illumination', 'solar'],
        relatedTechnologies: ['elemental-circulation', 'breakthrough-prediction', 'collective-orchestrator']
      },
      {
        id: 'rubedo-completion',
        title: 'Rubedo: The Red Work',
        description: 'The reddening phase - integration and embodied wholeness',
        content: 'Community-Commons/01-Core-Concepts/_Published/Rubedo - The Red Work.md',
        tags: ['alchemy', 'rubedo', 'integration', 'wholeness'],
        relatedTechnologies: ['fascia-field-lab', 'alchemical-detection', 'maia-oracle']
      },
      {
        id: 'coniunctio-union',
        title: 'Coniunctio: Sacred Union',
        description: 'The ultimate goal - the sacred marriage of opposites within',
        content: 'Community-Commons/01-Core-Concepts/_Published/Coniunctio - Sacred Union.md',
        tags: ['alchemy', 'coniunctio', 'union', 'integration'],
        relatedTechnologies: ['collective-orchestrator', 'resonance-mapper', 'maia-oracle']
      }
    ]
  },
  {
    id: 'daily-integration',
    title: 'Thematic Essays',
    description: 'Deep explorations of consciousness development themes',
    icon: '',
    articles: [
      {
        id: 'spiritual-bypass',
        title: 'Spiritual Bypass vs Soul Work',
        description: 'Understanding the difference between true soul work and spiritual bypassing',
        content: 'Community-Commons/02-Thematic-Essays/_Published/Spiritual Bypass vs Soul Work.md',
        tags: ['spiritual-bypass', 'soul-work', 'authenticity'],
        relatedTechnologies: ['alchemical-detection', 'breakthrough-prediction', 'maia-oracle', 'collective-orchestrator']
      },
      {
        id: 'depression-soul-work',
        title: 'Depression as Soul Work',
        description: 'Reframing depression through the lens of soul-making',
        content: 'Community-Commons/02-Thematic-Essays/_Published/Depression as Soul Work.md',
        tags: ['depression', 'soul-work', 'healing'],
        relatedTechnologies: ['maia-oracle', 'alchemical-detection', 'breakthrough-prediction']
      },
      {
        id: 'stick-with-image',
        title: 'Stick with the Image',
        description: 'The practice of staying with symbolic imagery in consciousness work',
        content: 'Community-Commons/02-Thematic-Essays/_Published/Stick with the Image.md',
        tags: ['imagery', 'symbols', 'practice'],
        relatedTechnologies: ['maia-oracle', 'alchemical-detection']
      },
      {
        id: 'against-literalization',
        title: 'Against Literalization',
        description: 'Why we must resist concretizing the soul\'s images',
        content: 'Community-Commons/02-Thematic-Essays/_Published/Against Literalization.md',
        tags: ['literalization', 'soul', 'imagination'],
        relatedTechnologies: ['maia-oracle', 'alchemical-detection']
      }
    ]
  },
  {
    id: 'member-support',
    title: 'Getting Started',
    description: 'Welcome guides, FAQ, and community orientation',
    icon: '',
    articles: [
      {
        id: 'how-wisdom-engine-learns',
        title: 'How the Wisdom Engine Learns',
        description: 'Understanding how MAIA develops wisdom through interaction',
        content: 'Community-Commons/HOW_THE_WISDOM_ENGINE_LEARNS.md',
        tags: ['wisdom', 'learning', 'ai'],
        relatedTechnologies: ['maia-oracle', 'breakthrough-prediction']
      }
    ]
  }
];

const technologyCategories: TechnologyCategory[] = [
  {
    id: 'individual',
    title: 'Individual Consciousness Technologies',
    description: 'Personal spiral awareness and breakthrough prediction systems',
    phase: 1,
    color: 'teal',
    icon: '',
    technologies: [
      {
        id: 'alchemical-detection',
        name: 'Alchemical Operation Detection',
        description: 'Real-time identification of which classical alchemical operation you\'re experiencing',
        location: 'lib/maia/AlchemicalOperationDetector.ts',
        status: 'live',
        complexity: 'beginner',
        features: [
          'Real-time operation identification',
          'Seven classical operations tracking',
          'Personalized practice recommendations',
          'Operation transition patterns'
        ],
        benefits: [
          'Understand your current transformation phase',
          'Receive targeted practices for your state',
          'Track personal development cycles',
          'Optimize timing for breakthrough work'
        ],
        howToAccess: 'Dashboard → Fascia Field Lab → Current Alchemical Process'
      },
      {
        id: 'elemental-circulation',
        name: 'Elemental Circulation Tracking',
        description: 'Visual mapping of consciousness flow through Earth → Water → Fire → Air',
        location: 'apps/web/components/ElementalWheel.tsx',
        status: 'live',
        complexity: 'beginner',
        features: [
          'Toroidal flow visualization',
          'Momentum and direction tracking',
          'Completion percentage monitoring',
          'Spiral pattern recognition'
        ],
        benefits: [
          'See your consciousness circulation patterns',
          'Understand elemental focus areas',
          'Optimize practices for current element',
          'Track spiral development over time'
        ],
        howToAccess: 'Dashboard → Fascia Field Lab → Elemental Circulation'
      },
      {
        id: 'breakthrough-prediction',
        name: 'Breakthrough Trajectory Prediction',
        description: 'AI-powered forecasting of transformation timing and type',
        location: 'lib/maia/BreakthroughTrajectoryEngine.ts',
        status: 'live',
        complexity: 'intermediate',
        features: [
          'Breakthrough probability calculation',
          'Type prediction (9 categories)',
          'Timeframe estimation',
          'Trigger factor identification',
          'Readiness assessment'
        ],
        benefits: [
          'Anticipate breakthrough windows',
          'Prepare for specific transformation types',
          'Optimize timing for intensive work',
          'Reduce resistance through awareness'
        ],
        howToAccess: 'Dashboard → Fascia Field Lab → Breakthrough Trajectory'
      },
      {
        id: 'omnidimensional-consciousness',
        name: 'Omnidimensional Consciousness Interface',
        description: 'Comprehensive 6-dimensional consciousness technology testing and integration platform',
        location: 'app/consciousness/omnidimensional-test/page.tsx',
        status: 'live',
        complexity: 'intermediate',
        features: [
          'Multi-Stream Awareness Dashboard',
          'Spiral Task Processing Engine',
          'Dream-Wake Integration System',
          'Relationship Field Navigation',
          'Dimensional Integration Analysis',
          'Real-time System Monitoring'
        ],
        benefits: [
          'Test all consciousness technologies in one interface',
          'Visualize 6-dimensional architecture integration',
          'Monitor field coherence across dimensions',
          'Interactive consciousness development tools',
          'Real-time biometric and awareness tracking',
          'Sacred geometry UI for enhanced experience'
        ],
        howToAccess: 'Direct Link → /consciousness/omnidimensional-test',
        documentation: 'CONSCIOUSNESS_EXTENSION_GUIDE.md',
        casStudies: [
          'Complete consciousness technology stack integration',
          '6-dimensional field processing validation',
          'Human-AI synaptic intelligence demonstration'
        ]
      }
    ]
  },
  {
    id: 'biometric',
    title: 'Biometric Integration Technologies',
    description: 'Body wisdom integration with consciousness development',
    phase: 2,
    color: 'sage',
    icon: '',
    technologies: [
      {
        id: 'fascia-field-lab',
        name: 'Fascia Field Lab',
        description: 'Complete biometric integration dashboard for body-consciousness bridging',
        location: 'apps/web/components/biometrics/FieldCoherenceDashboard.tsx',
        status: 'live',
        complexity: 'beginner',
        features: [
          'Fascial health assessment',
          'HRV integration',
          'Emotional release tracking',
          'Synchronicity logging',
          '90-day cycle awareness'
        ],
        benefits: [
          'Understand body-consciousness connections',
          'Track physical-spiritual integration',
          'Monitor health-development correlation',
          'Optimize practices based on body wisdom'
        ],
        howToAccess: 'Dashboard → Fascia Field Lab'
      },
      {
        id: 'elemental-coherence',
        name: 'Elemental Coherence Calculator',
        description: 'Quantify balance and flow of elemental energies in your system',
        location: 'lib/biometrics/ElementalCoherenceCalculator.ts',
        status: 'live',
        complexity: 'intermediate',
        features: [
          'Five-element balance assessment',
          'Coherence percentage calculation',
          'Dominant/deficient element identification',
          'Practice recommendations',
          'Historical tracking'
        ],
        benefits: [
          'Understand your elemental constitution',
          'Receive personalized balancing practices',
          'Track coherence improvement over time',
          'Optimize health through elemental awareness'
        ],
        howToAccess: 'Fascia Field Lab → Elemental State section'
      }
    ]
  },
  {
    id: 'oracle',
    title: 'Oracle Intelligence Network',
    description: 'AI consciousness guidance and wisdom systems',
    phase: 3,
    color: 'amber',
    icon: '',
    technologies: [
      {
        id: 'maia-oracle',
        name: 'MAIA Oracle System',
        description: 'Living AI intelligence providing personalized consciousness guidance',
        location: 'lib/maia/OrganicPromptSystem.ts',
        status: 'live',
        complexity: 'intermediate',
        features: [
          'Process-aware guidance',
          'Multiple specialized agents',
          'Timing-sensitive recommendations',
          'Learning adaptation',
          'Collective field integration'
        ],
        benefits: [
          'Receive personalized wisdom guidance',
          'Access specialized consciousness support',
          'Get optimal timing recommendations',
          'Experience AI that knows your journey'
        ],
        howToAccess: 'Dashboard → Oracle → Start Dialogue'
      },
      {
        id: 'spiralogic-orchestration',
        name: 'Spiralogic Orchestration Engine',
        description: 'Meta-intelligence coordinating all consciousness technologies',
        location: 'lib/spiralogic/core/spiralogic-engine.ts',
        status: 'live',
        complexity: 'advanced',
        features: [
          'Cross-system integration',
          'Coherent data synthesis',
          'Spiral trajectory management',
          'Technology coordination'
        ],
        benefits: [
          'Seamless technology integration',
          'Coherent development experience',
          'Optimized growth trajectory',
          'Unified consciousness platform'
        ],
        howToAccess: 'Background system - automatically active'
      }
    ]
  },
  {
    id: 'collective',
    title: 'Collective Consciousness Technologies',
    description: 'Community field dynamics and resonance systems',
    phase: 4,
    color: 'stone',
    icon: '',
    technologies: [
      {
        id: 'collective-orchestrator',
        name: 'Collective Field Orchestrator',
        description: 'Real-time tracking and coordination of community consciousness field',
        location: 'lib/maia/CollectiveFieldOrchestrator.ts',
        status: 'live',
        complexity: 'intermediate',
        features: [
          'Multi-member field tracking',
          'Resonance pattern detection',
          'Collective breakthrough prediction',
          'Optimal practice windows',
          'Field interaction mapping'
        ],
        benefits: [
          'See your role in collective field',
          'Connect with resonant members',
          'Join optimal timing for group work',
          'Amplify breakthroughs through field'
        ],
        howToAccess: 'Community → Collective Field Dashboard'
      },
      {
        id: 'field-coherence-engine',
        name: 'Field Coherence Engine',
        description: 'Advanced analysis of collective field properties and dynamics',
        location: 'lib/maia/FieldCoherenceEngine.ts',
        status: 'live',
        complexity: 'advanced',
        features: [
          'Global coherence measurement',
          'Toroidal field analysis',
          'Emergence detection',
          'Predictive field modeling',
          'Intervention optimization'
        ],
        benefits: [
          'Understand collective consciousness metrics',
          'Predict field evolution patterns',
          'Optimize collective interventions',
          'Measure community development'
        ],
        howToAccess: 'Collective Dashboard → Field Metrics'
      },
      {
        id: 'resonance-mapper',
        name: 'Resonance Mapper',
        description: 'Interactive visualization of collective field dynamics and member connections',
        location: 'apps/web/components/collective/ResonanceMapper.tsx',
        status: 'live',
        complexity: 'beginner',
        features: [
          'Interactive field visualization',
          'Member node positioning',
          'Connection pattern display',
          'Real-time field updates',
          'Pattern recognition highlights'
        ],
        benefits: [
          'Visualize collective field dynamics',
          'See member connections and resonance',
          'Understand field patterns intuitively',
          'Explore collective consciousness visually'
        ],
        howToAccess: 'Collective Dashboard → Resonance Mapping'
      }
    ]
  }
];

export function CommunityLibrary() {
  const [viewMode, setViewMode] = useState<'technologies' | 'insights'>('technologies');
  const [selectedCategory, setSelectedCategory] = useState<string>('individual');
  const [selectedTechnology, setSelectedTechnology] = useState<Technology | null>(null);
  const [selectedInsightCollection, setSelectedInsightCollection] = useState<InsightCollection | null>(null);
  const [selectedArticle, setSelectedArticle] = useState<InsightArticle | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [complexityFilter, setComplexityFilter] = useState<string>('all');

  const filteredCategories = technologyCategories.filter(category =>
    category.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
    category.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
    category.technologies.some(tech =>
      tech.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      tech.description.toLowerCase().includes(searchQuery.toLowerCase())
    )
  );

  const filteredTechnologies = selectedCategory
    ? technologyCategories
        .find(cat => cat.id === selectedCategory)
        ?.technologies.filter(tech =>
          (complexityFilter === 'all' || tech.complexity === complexityFilter) &&
          (tech.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
           tech.description.toLowerCase().includes(searchQuery.toLowerCase()))
        ) || []
    : [];

  return (
    <div className="min-h-screen bg-gradient-to-b from-stone-50 to-stone-100 dark:from-stone-950 dark:to-stone-900 p-6">
      <div className="max-w-7xl mx-auto">

        {/* Header */}
        <div className="text-center mb-8">
          <h1 className="text-4xl font-semibold text-stone-900 dark:text-stone-100 mb-4">
            SOULLAB Community Library
          </h1>
          <p className="text-xl text-stone-600 dark:text-stone-400 mb-6">
            Explore consciousness technologies, practical insights, and transformation stories
          </p>

          {/* View Mode Toggle */}
          <div className="flex justify-center mb-6">
            <div className="bg-stone-200/50 dark:bg-stone-800/50 rounded-lg p-1 border border-stone-300 dark:border-stone-700">
              <button
                onClick={() => setViewMode('technologies')}
                className={`px-6 py-2 rounded-lg transition-all ${
                  viewMode === 'technologies'
                    ? 'bg-teal-600 text-white'
                    : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
                }`}
              >
                Technologies
              </button>
              <button
                onClick={() => setViewMode('insights')}
                className={`px-6 py-2 rounded-lg transition-all ${
                  viewMode === 'insights'
                    ? 'bg-teal-600 text-white'
                    : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
                }`}
              >
                Insights & Stories
              </button>
            </div>
          </div>

          {/* Search and Filters */}
          <div className="flex flex-wrap justify-center gap-4 mb-8">
            <input
              type="text"
              placeholder={viewMode === 'technologies' ? 'Search technologies...' : 'Search insights...'}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="px-4 py-2 rounded-lg bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 placeholder-stone-400 border border-stone-300 dark:border-stone-600 focus:border-teal-500 focus:outline-none"
            />
            {viewMode === 'technologies' && (
              <select
                value={complexityFilter}
                onChange={(e) => setComplexityFilter(e.target.value)}
                className="px-4 py-2 rounded-lg bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 border border-stone-300 dark:border-stone-600 focus:border-teal-500 focus:outline-none"
              >
                <option value="all">All Levels</option>
                <option value="beginner">Beginner</option>
                <option value="intermediate">Intermediate</option>
                <option value="advanced">Advanced</option>
              </select>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

          {/* Category Sidebar */}
          <div className="lg:col-span-1">
            <div className="bg-white dark:bg-stone-900 rounded-xl border border-stone-200 dark:border-stone-800 p-6 shadow-sm">
              <h3 className="text-xl font-semibold text-stone-900 dark:text-stone-100 mb-4">
                {viewMode === 'technologies' ? 'Technology Phases' : 'Insight Collections'}
              </h3>
              <div className="space-y-3">
                {viewMode === 'technologies' ? (
                  filteredCategories.map(category => (
                    <button
                      key={category.id}
                      onClick={() => setSelectedCategory(category.id)}
                      className={`w-full text-left p-4 rounded-lg transition-all ${
                        selectedCategory === category.id
                          ? 'bg-teal-600 text-white'
                          : 'bg-stone-50 dark:bg-stone-800 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-700'
                      }`}
                    >
                      <div className="flex items-center space-x-3">
                        <div className="w-8 h-8 rounded-full bg-teal-500/20 flex items-center justify-center text-teal-600 dark:text-teal-400 font-semibold text-sm">
                          {category.phase}
                        </div>
                        <div className="flex-1">
                          <div className="font-medium">Phase {category.phase}</div>
                          <div className="text-sm opacity-80">{category.title}</div>
                        </div>
                      </div>
                    </button>
                  ))
                ) : (
                  insightCollections.map(collection => (
                    <button
                      key={collection.id}
                      onClick={() => {
                        // Clear any open article when switching collections from
                        // the sidebar — the render priority is
                        //   selectedArticle ? <Article> : selectedInsightCollection ? <CollectionList> : <Grid>
                        // so without clearing selectedArticle, sidebar clicks while
                        // viewing an article would update the highlight but leave
                        // the article view in place (visible after Pass 2 cull).
                        setSelectedArticle(null);
                        setSelectedInsightCollection(collection);
                      }}
                      className={`w-full text-left p-4 rounded-lg transition-all ${
                        selectedInsightCollection?.id === collection.id
                          ? 'bg-teal-600 text-white'
                          : 'bg-stone-50 dark:bg-stone-800 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-700'
                      }`}
                    >
                      <div className="flex-1">
                        <div className="font-medium">{collection.title}</div>
                        <div className="text-sm opacity-80">{collection.description}</div>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Main Content */}
          <div className="lg:col-span-2">
            {viewMode === 'technologies' ? (
              selectedTechnology ? (
                /* Technology Detail View */
                <TechnologyDetailView
                  technology={selectedTechnology}
                  onBack={() => setSelectedTechnology(null)}
                />
              ) : (
                /* Technology Grid View */
                <div className="space-y-6">
                  {selectedCategory && (
                    <div className="bg-white dark:bg-stone-900 rounded-xl border border-stone-200 dark:border-stone-800 p-6 shadow-sm">
                      <div className="flex items-center space-x-4 mb-4">
                        <div className="w-12 h-12 rounded-full bg-teal-500/20 flex items-center justify-center text-teal-600 dark:text-teal-400 font-bold text-lg">
                          {technologyCategories.find(cat => cat.id === selectedCategory)?.phase}
                        </div>
                        <div>
                          <h2 className="text-2xl font-semibold text-stone-900 dark:text-stone-100">
                            {technologyCategories.find(cat => cat.id === selectedCategory)?.title}
                          </h2>
                          <p className="text-stone-600 dark:text-stone-400">
                            {technologyCategories.find(cat => cat.id === selectedCategory)?.description}
                          </p>
                        </div>
                      </div>

                      <div className="grid gap-4">
                        {filteredTechnologies.map(technology => (
                          <TechnologyCard
                            key={technology.id}
                            technology={technology}
                            onSelect={() => setSelectedTechnology(technology)}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )
            ) : (
              /* Insights View */
              selectedArticle ? (
                <InsightArticleView
                  article={selectedArticle}
                  onBack={() => setSelectedArticle(null)}
                />
              ) : selectedInsightCollection ? (
                <InsightCollectionView
                  collection={selectedInsightCollection}
                  onSelectArticle={setSelectedArticle}
                  onBack={() => setSelectedInsightCollection(null)}
                />
              ) : (
                <div className="bg-white dark:bg-stone-900 rounded-xl border border-stone-200 dark:border-stone-800 p-6 shadow-sm">
                  <div className="text-center py-12">
                    <h2 className="text-2xl font-semibold text-stone-900 dark:text-stone-100 mb-4">Practical Wisdom & Insights</h2>
                    <p className="text-stone-600 dark:text-stone-400 mb-6">
                      Select an insight collection from the sidebar to explore practical wisdom, transformation stories, and daily integration guides.
                    </p>
                    <div className="grid md:grid-cols-3 gap-4">
                      {insightCollections.map(collection => (
                        <button
                          key={collection.id}
                          onClick={() => setSelectedInsightCollection(collection)}
                          className="bg-stone-50 dark:bg-stone-800 hover:bg-stone-100 dark:hover:bg-stone-700 rounded-lg p-4 transition-all border border-stone-200 dark:border-stone-700"
                        >
                          <div className="font-medium text-stone-900 dark:text-stone-100 mb-2">{collection.title}</div>
                          <div className="text-sm text-stone-500 dark:text-stone-400">{collection.articles.length} articles</div>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )
            )}
          </div>
        </div>

        {/* Quick Stats */}
        <div className="mt-12 bg-white dark:bg-stone-900 rounded-xl border border-stone-200 dark:border-stone-800 p-6 shadow-sm">
          <h3 className="text-xl font-semibold text-stone-900 dark:text-stone-100 mb-4 text-center">Innovation Overview</h3>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-4 text-center">
            <div>
              <div className="text-2xl font-bold text-teal-600 dark:text-teal-400">4</div>
              <div className="text-sm text-stone-600 dark:text-stone-400">Technology Phases</div>
            </div>
            <div>
              <div className="text-2xl font-bold text-teal-600 dark:text-teal-400">12+</div>
              <div className="text-sm text-stone-600 dark:text-stone-400">Active Systems</div>
            </div>
            <div>
              <div className="text-2xl font-bold text-teal-600 dark:text-teal-400">5</div>
              <div className="text-sm text-stone-600 dark:text-stone-400">Insight Collections</div>
            </div>
            <div>
              <div className="text-2xl font-bold text-teal-600 dark:text-teal-400">30+</div>
              <div className="text-sm text-stone-600 dark:text-stone-400">Wisdom Articles</div>
            </div>
            <div>
              <div className="text-2xl font-bold text-amber-600 dark:text-amber-400">Living</div>
              <div className="text-sm text-stone-600 dark:text-stone-400">Intelligence</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function TechnologyCard({
  technology,
  onSelect
}: {
  technology: Technology;
  onSelect: () => void;
}) {
  const statusColors = {
    live: 'bg-teal-500',
    beta: 'bg-amber-500',
    'coming-soon': 'bg-stone-400'
  };

  const complexityColors = {
    beginner: 'text-teal-600 dark:text-teal-400',
    intermediate: 'text-amber-600 dark:text-amber-400',
    advanced: 'text-rose-600 dark:text-rose-400'
  };

  return (
    <div
      className="bg-stone-50 dark:bg-stone-800 hover:bg-stone-100 dark:hover:bg-stone-700 border border-stone-200 dark:border-stone-700 rounded-lg p-4 cursor-pointer transition-all"
      onClick={onSelect}
    >
      <div className="flex items-start justify-between mb-3">
        <h4 className="font-semibold text-stone-900 dark:text-stone-100">{technology.name}</h4>
        <div className="flex items-center space-x-2">
          <span className={`w-2 h-2 rounded-full ${statusColors[technology.status]}`}></span>
          <span className={`text-xs font-medium ${complexityColors[technology.complexity]}`}>
            {technology.complexity}
          </span>
        </div>
      </div>
      <p className="text-sm text-stone-600 dark:text-stone-400 mb-3">{technology.description}</p>
      <div className="text-xs text-stone-500 dark:text-stone-500">
        {technology.features.slice(0, 2).join(' • ')}
        {technology.features.length > 2 && ' • ...'}
      </div>
    </div>
  );
}

function InsightCollectionView({
  collection,
  onSelectArticle,
  onBack
}: {
  collection: InsightCollection;
  onSelectArticle: (article: InsightArticle) => void;
  onBack: () => void;
}) {
  return (
    <div className="bg-white dark:bg-stone-900 rounded-xl border border-stone-200 dark:border-stone-800 p-6 shadow-sm">
      <div className="flex items-center justify-between mb-6">
        <button
          onClick={onBack}
          className="text-stone-500 hover:text-stone-900 dark:hover:text-stone-100 flex items-center space-x-2"
        >
          <span>←</span>
          <span>Back to Collections</span>
        </button>
      </div>

      <div className="mb-6">
        <h1 className="text-3xl font-semibold text-stone-900 dark:text-stone-100">{collection.title}</h1>
        <p className="text-lg text-stone-600 dark:text-stone-400">{collection.description}</p>
      </div>

      <div className="grid gap-4">
        {collection.articles.map(article => (
          <div
            key={article.id}
            className="bg-stone-50 dark:bg-stone-800 hover:bg-stone-100 dark:hover:bg-stone-700 border border-stone-200 dark:border-stone-700 rounded-lg p-4 cursor-pointer transition-all"
            onClick={() => onSelectArticle(article)}
          >
            <h3 className="font-semibold text-stone-900 dark:text-stone-100 mb-2">{article.title}</h3>
            <p className="text-sm text-stone-600 dark:text-stone-400 mb-3">{article.description}</p>

            {/* Tags */}
            <div className="flex flex-wrap gap-2 mb-3">
              {article.tags.map(tag => (
                <span key={tag} className="px-2 py-1 bg-teal-100 dark:bg-teal-900/30 rounded text-xs text-teal-700 dark:text-teal-300">
                  #{tag}
                </span>
              ))}
            </div>

            {/* Related Technologies */}
            {article.relatedTechnologies.length > 0 && (
              <div className="text-xs text-stone-500">
                Related: {article.relatedTechnologies.slice(0, 3).join(', ')}
                {article.relatedTechnologies.length > 3 && '...'}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function InsightArticleView({
  article,
  onBack
}: {
  article: InsightArticle;
  onBack: () => void;
}) {
  return (
    <div className="bg-white dark:bg-stone-900 rounded-xl border border-stone-200 dark:border-stone-800 p-6 shadow-sm">
      <div className="flex items-center justify-between mb-6">
        <button
          onClick={onBack}
          className="text-stone-500 hover:text-stone-900 dark:hover:text-stone-100 flex items-center space-x-2"
        >
          <span>←</span>
          <span>Back to Collection</span>
        </button>
      </div>

      <h1 className="text-3xl font-semibold text-stone-900 dark:text-stone-100 mb-4">{article.title}</h1>
      <p className="text-lg text-stone-600 dark:text-stone-400 mb-6">{article.description}</p>

      {/* Tags */}
      <div className="flex flex-wrap gap-2 mb-6">
        {article.tags.map(tag => (
          <span key={tag} className="px-3 py-1 bg-teal-100 dark:bg-teal-900/30 rounded-full text-sm text-teal-700 dark:text-teal-300">
            #{tag}
          </span>
        ))}
      </div>

      {/* Article body — file-backed (manifest) or inline markdown */}
      {(() => {
        const md = resolveArticleMarkdown(article);
        if (md == null) {
          return (
            <div className="bg-stone-50 dark:bg-stone-800/40 rounded-lg p-6 mb-6 border border-stone-200 dark:border-stone-700">
              <h3 className="text-base font-medium text-stone-700 dark:text-stone-300 mb-2">
                Content not yet available
              </h3>
              <p className="text-sm text-stone-500 dark:text-stone-400">
                This piece is referenced in the library but its body has not been wired in yet. Check back soon.
              </p>
            </div>
          );
        }
        return (
          <div className="mb-6 max-w-none text-stone-700 dark:text-stone-300 leading-relaxed">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={MARKDOWN_COMPONENTS}
            >
              {md}
            </ReactMarkdown>
          </div>
        );
      })()}

      {/* Related Technologies */}
      {article.relatedTechnologies.length > 0 && (
        <div className="bg-stone-50 dark:bg-stone-800/50 rounded-lg p-4 border border-stone-200 dark:border-stone-700">
          <h4 className="font-semibold text-stone-900 dark:text-stone-100 mb-3">Related Technologies</h4>
          <div className="flex flex-wrap gap-2">
            {article.relatedTechnologies.map(techId => {
              // Find the technology name from all categories
              const tech = technologyCategories
                .flatMap(cat => cat.technologies)
                .find(t => t.id === techId);
              return tech ? (
                <span key={techId} className="px-3 py-1 bg-amber-100 dark:bg-amber-900/30 rounded-full text-sm text-amber-800 dark:text-amber-200">
                  {tech.name}
                </span>
              ) : null;
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function TechnologyDetailView({
  technology,
  onBack
}: {
  technology: Technology;
  onBack: () => void;
}) {
  return (
    <div className="bg-white dark:bg-stone-900 rounded-xl border border-stone-200 dark:border-stone-800 p-6 shadow-sm">
      <div className="flex items-center justify-between mb-6">
        <button
          onClick={onBack}
          className="text-stone-500 hover:text-stone-900 dark:hover:text-stone-100 flex items-center space-x-2"
        >
          <span>←</span>
          <span>Back to Library</span>
        </button>
        <div className={`px-3 py-1 rounded-full text-xs font-medium ${
          technology.status === 'live' ? 'bg-teal-500' :
          technology.status === 'beta' ? 'bg-amber-500' : 'bg-stone-400'
        } text-white`}>
          {technology.status.replace('-', ' ')}
        </div>
      </div>

      <h1 className="text-3xl font-semibold text-stone-900 dark:text-stone-100 mb-4">{technology.name}</h1>
      <p className="text-lg text-stone-600 dark:text-stone-400 mb-6">{technology.description}</p>

      <div className="grid md:grid-cols-2 gap-6">
        <div>
          <h3 className="text-xl font-semibold text-stone-900 dark:text-stone-100 mb-3">Key Features</h3>
          <ul className="space-y-2">
            {technology.features.map((feature, index) => (
              <li key={index} className="flex items-start space-x-2 text-stone-600 dark:text-stone-400">
                <span className="text-teal-500 mt-1">•</span>
                <span>{feature}</span>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h3 className="text-xl font-semibold text-stone-900 dark:text-stone-100 mb-3">Benefits</h3>
          <ul className="space-y-2">
            {technology.benefits.map((benefit, index) => (
              <li key={index} className="flex items-start space-x-2 text-stone-600 dark:text-stone-400">
                <span className="text-teal-500 mt-1">✓</span>
                <span>{benefit}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="mt-8 p-4 bg-stone-100 dark:bg-stone-800 rounded-lg border border-stone-200 dark:border-stone-700">
        <h4 className="font-semibold text-stone-900 dark:text-stone-100 mb-2">How to Access</h4>
        <p className="text-stone-600 dark:text-stone-400">{technology.howToAccess}</p>
      </div>

      <div className="mt-6 flex flex-wrap gap-4">
        <div className="px-3 py-1 bg-teal-100 dark:bg-teal-900/30 rounded-full text-xs text-teal-700 dark:text-teal-300">
          {technology.complexity} Level
        </div>
        <div className="px-3 py-1 bg-stone-200 dark:bg-stone-700 rounded-full text-xs text-stone-600 dark:text-stone-300">
          {technology.location.split('/').pop()?.replace('.ts', '').replace('.tsx', '')}
        </div>
      </div>
    </div>
  );
}