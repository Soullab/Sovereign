/**
 * The founder's morning view on /founder/today: four parts, composed only from records the
 * marketing workspace already keeps (#2422, workspace review Q3, ruled 2026-12-07).
 *
 *   1. What is unfolding     — "Where we are", roadmap progress, drafts by stage
 *   2. What needs you        — unanswered questions, drafts in review, overdue founder tasks
 *   3. What the team is doing — invitations in motion, drafts being written
 *   4. What comes next       — the next unchecked step of the roadmap plan
 *
 * Read-only. It adds no store, no notification and no new authority: every item links back to the
 * page that owns it. Each source is read on its own, so one unavailable source leaves the others
 * standing and is named in `unavailable` rather than hidden.
 */
import { readOrientation, type OrientationState } from '@/lib/marketing/teamOrientationState';
import { listDrafts } from '@/lib/marketing/draftsState';
import { readRoadmapState, type RoadmapState } from '@/lib/marketing/roadmapState';
import { ROADMAP, type PlanMonth } from '@/lib/marketing/strategicRoadmap2027';
import { DRAFT_STATUSES, type DraftStatus, type DraftSummary } from '@/lib/marketing/drafts';
import type { InvitationResponse } from '@/lib/marketing/teamOrientation';

export const MORNING_LIST_LIMIT = 5;
export const MORNING_TEXT_CHARS = 160;
export const WORKSPACE_HREF = '/admin/marketing-roadmap';

export type MorningSource = 'orientation' | 'drafts' | 'roadmap';

export type MorningView = {
  unfolding: {
    where: string[] | null;
    whereChangedAt: string | null;
    roadmapDone: number;
    roadmapTotal: number;
    drafts: Record<DraftStatus, number>;
  };
  needsYou: {
    questions: { id: string; text: string; askedByName: string | null; askedAt: string }[];
    questionsTotal: number;
    draftsInReview: { id: string; title: string; createdByName: string | null }[];
    draftsInReviewTotal: number;
    overdueTasks: number;
  };
  team: {
    invitations: { id: string; title: string; addressedToName: string | null; response: InvitationResponse; changedAt: string }[];
    invitationsTotal: number;
    drafting: { id: string; title: string; createdByName: string | null }[];
    draftingTotal: number;
  };
  next: { month: string; week: string; text: string; draft: boolean } | null;
  href: string;
  unavailable: MorningSource[];
};

export type MorningInputs = {
  orientation: OrientationState;
  drafts: DraftSummary[];
  roadmap: RoadmapState;
  plan: readonly PlanMonth[];
  overdueTasks: number;
  unavailable?: MorningSource[];
};

function clip(text: string): string {
  const t = text.trim().replace(/\s+/g, ' ');
  return t.length > MORNING_TEXT_CHARS ? `${t.slice(0, MORNING_TEXT_CHARS - 1)}…` : t;
}

/** Pure: compose the four parts from records already read. */
export function composeMorningView(input: MorningInputs): MorningView {
  const { orientation, drafts, roadmap, plan } = input;

  const planTasks = plan.flatMap((m) => m.weeks.flatMap((w) => w.tasks));
  const roadmapDone = planTasks.filter((t) => roadmap.tasks[t.id]?.done).length;

  const draftCounts = Object.fromEntries(DRAFT_STATUSES.map((s) => [s, 0])) as Record<DraftStatus, number>;
  for (const d of drafts) draftCounts[d.status] += 1;

  const unanswered = orientation.questions.filter((q) => q.answer === null);
  const inReview = drafts.filter((d) => d.status === 'in_review');
  const inMotion = orientation.invitations
    .filter((i) => i.response !== 'done')
    .sort((a, b) => b.changedAt.localeCompare(a.changedAt));
  const beingWritten = drafts.filter((d) => d.status === 'concept' || d.status === 'drafting');

  let next: MorningView['next'] = null;
  search: for (const month of plan) {
    for (const week of month.weeks) {
      for (const task of week.tasks) {
        if (!roadmap.tasks[task.id]?.done) {
          next = { month: month.label, week: week.title, text: task.text, draft: month.draft };
          break search;
        }
      }
    }
  }

  return {
    unfolding: {
      where: orientation.where?.lines ?? null,
      whereChangedAt: orientation.where?.changedAt ?? null,
      roadmapDone,
      roadmapTotal: planTasks.length,
      drafts: draftCounts,
    },
    needsYou: {
      questions: unanswered.slice(0, MORNING_LIST_LIMIT).map((q) => ({
        id: q.id,
        text: clip(q.text),
        askedByName: q.askedByName ?? null,
        askedAt: q.askedAt,
      })),
      questionsTotal: unanswered.length,
      draftsInReview: inReview.slice(0, MORNING_LIST_LIMIT).map((d) => ({ id: d.id, title: clip(d.title), createdByName: d.createdByName })),
      draftsInReviewTotal: inReview.length,
      overdueTasks: input.overdueTasks,
    },
    team: {
      invitations: inMotion.slice(0, MORNING_LIST_LIMIT).map((i) => ({
        id: i.id,
        title: clip(i.title),
        addressedToName: i.addressedToName ?? null,
        response: i.response,
        changedAt: i.changedAt,
      })),
      invitationsTotal: inMotion.length,
      drafting: beingWritten.slice(0, MORNING_LIST_LIMIT).map((d) => ({ id: d.id, title: clip(d.title), createdByName: d.createdByName })),
      draftingTotal: beingWritten.length,
    },
    next,
    href: WORKSPACE_HREF,
    unavailable: input.unavailable ?? [],
  };
}

/**
 * Read and compose. Call only after the founder check has passed: it reads the workspace as the
 * founder, who sees the whole question queue and every invitation.
 */
export async function readMorningView(founderMemberId: string, overdueTasks: number): Promise<MorningView> {
  const [o, d, r] = await Promise.allSettled([
    readOrientation({ memberId: founderMemberId, role: 'founder' }),
    listDrafts(),
    readRoadmapState(),
  ]);
  const unavailable: MorningSource[] = [];
  if (o.status === 'rejected') unavailable.push('orientation');
  if (d.status === 'rejected') unavailable.push('drafts');
  if (r.status === 'rejected') unavailable.push('roadmap');
  return composeMorningView({
    orientation: o.status === 'fulfilled' ? o.value : { where: null, invitations: [], questions: [] },
    drafts: d.status === 'fulfilled' ? d.value : [],
    roadmap: r.status === 'fulfilled' ? r.value : { tasks: {}, studios: {} },
    plan: ROADMAP.plan,
    overdueTasks,
    unavailable,
  });
}
