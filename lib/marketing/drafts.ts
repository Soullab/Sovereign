/**
 * MKT-CC-04 · creative drafts in the marketing workspace (SOULLAB-MARKETING-01 #2422).
 *
 * One coherent creative workflow on /admin/marketing-roadmap: a draft is attributed, versioned,
 * commented on, tied to a roadmap priority, and carries its sources and brand notes.
 *
 * Standing runs concept → drafting → in review → approved (as drafted). Publication is not a
 * standing: "authorized to publish" is a separate founder-only record (who, when, channel),
 * cleared whenever the text or details change. Nothing in Soullab sends or posts a draft.
 *
 * Safe to import from client components (no server dependencies). The repository is public.
 */

export const DRAFT_KINDS = ['concept', 'essay', 'story', 'newsletter', 'invitation', 'campaign_asset'] as const;
export type DraftKind = (typeof DRAFT_KINDS)[number];

export const DRAFT_KIND_LABEL: Record<DraftKind, string> = {
  concept: 'Concept',
  essay: 'Essay',
  story: 'Story',
  newsletter: 'Newsletter',
  invitation: 'Invitation',
  campaign_asset: 'Campaign asset',
};

export const DRAFT_STATUSES = ['concept', 'drafting', 'in_review', 'approved'] as const;
export type DraftStatus = (typeof DRAFT_STATUSES)[number];

export const DRAFT_STATUS_LABEL: Record<DraftStatus, string> = {
  concept: 'Concept',
  drafting: 'Drafting',
  in_review: 'In review',
  approved: 'Approved as drafted',
};

export const DRAFT_LIMITS = {
  title: 200,
  body: 50000,
  note: 500,
  sources: 4000,
  comment: 4000,
  channel: 200,
  roadmapTaskId: 120,
} as const;

export const DRAFTS_STANDING = {
  notice:
    'Drafts are internal preparation. "Approved as drafted" ends creative review; it is not permission to publish. ' +
    'Only the founder can authorize publication, for one channel, and any change to the text clears it. Nothing here sends or posts.',
};

/** Brand voice reminders, from docs/BRAND_VOICE.md. */
export const BRAND_VOICE_NOTES: readonly string[] = [
  'Warm, grounded, patient, honest, humble.',
  'Invitation and recognition, never persuasion.',
  'Never manufacture lack, never rush: no urgency, no countdowns, no "act now".',
  'The writer’s authorship stays central. MAIA accompanies; it never authors.',
  'Tell today’s story as today’s: say what is live, not what is planned.',
];

export function isDraftKind(v: unknown): v is DraftKind {
  return typeof v === 'string' && (DRAFT_KINDS as readonly string[]).includes(v);
}

export function isDraftStatus(v: unknown): v is DraftStatus {
  return typeof v === 'string' && (DRAFT_STATUSES as readonly string[]).includes(v);
}

/** A string within a limit. `min` 0 allows empty. */
export function isText(v: unknown, max: number, min = 0): v is string {
  return typeof v === 'string' && v.length >= min && v.length <= max;
}

export type DraftSummary = {
  id: string;
  title: string;
  kind: DraftKind;
  status: DraftStatus;
  roadmapTaskId: string | null;
  currentVersion: number;
  createdByName: string | null;
  updatedAt: string;
  commentCount: number;
  authorization: { byName: string | null; at: string; channel: string } | null;
};

export type DraftVersion = { version: number; body: string; note: string; authorName: string | null; createdAt: string };
export type DraftComment = { version: number; body: string; authorName: string | null; createdAt: string };
export type DraftEvent = { action: string; actorName: string | null; actorRole: string; detail: Record<string, unknown>; createdAt: string };

export type DraftDetail = DraftSummary & {
  sources: string;
  versions: DraftVersion[];
  comments: DraftComment[];
  events: DraftEvent[];
  /** True when the caller wrote the current version (they cannot approve it themselves). */
  currentVersionIsMine: boolean;
};
