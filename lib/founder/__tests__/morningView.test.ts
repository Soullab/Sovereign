/**
 * Founder Today morning view (#2422, workspace review Q3): four parts composed from existing
 * workspace records, read-only, every source independent.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const mockOrientation = jest.fn<(...a: unknown[]) => Promise<unknown>>();
const mockDrafts = jest.fn<() => Promise<unknown>>();
const mockRoadmap = jest.fn<() => Promise<unknown>>();
jest.mock('@/lib/marketing/teamOrientationState', () => ({
  __esModule: true,
  readOrientation: (...a: unknown[]) => mockOrientation(...a),
}));
jest.mock('@/lib/marketing/draftsState', () => ({ __esModule: true, listDrafts: () => mockDrafts() }));
jest.mock('@/lib/marketing/roadmapState', () => ({ __esModule: true, readRoadmapState: () => mockRoadmap() }));

import { composeMorningView, readMorningView, MORNING_LIST_LIMIT, MORNING_TEXT_CHARS, type MorningInputs } from '@/lib/founder/morningView';
import type { PlanMonth } from '@/lib/marketing/strategicRoadmap2027';

const PLAN: PlanMonth[] = [
  { id: 'dec', label: 'December', title: 'Foundation', draft: false, weeks: [
    { title: 'Week 1', tasks: [{ id: 't1', text: 'First step' }, { id: 't2', text: 'Second step' }] },
    { title: 'Week 2', tasks: [{ id: 't3', text: 'Third step' }] },
  ] },
  { id: 'jan', label: 'January', title: 'Activation', draft: true, weeks: [{ title: 'Week 1', tasks: [{ id: 't4', text: 'Fourth step' }] }] },
];

const entry = (done: boolean) => ({ done, version: 'v', changedAt: '2026-12-07T00:00:00Z', changedByRole: 'founder' as const });

function draft(id: string, status: string, title = `Draft ${id}`) {
  return { id, title, kind: 'essay', status, roadmapTaskId: null, currentVersion: 1, createdByName: 'Fictional Person A', updatedAt: '2026-12-07T00:00:00Z', commentCount: 0, authorization: null };
}
function question(id: string, answer: string | null, text = `Question ${id}?`) {
  return { id, text, origin: 'direct', invitationTitle: null, answer, answeredAt: null, savedAsRecord: false, mine: false, askedByName: 'Fictional Person A', askedAt: '2026-12-07T00:00:00Z', version: 'v' };
}
function invitation(id: string, response: string, changedAt: string) {
  return { id, title: `Invitation ${id}`, steps: [], estimate: '', response, responseNote: '', addressedToName: 'Fictional Person A', mine: false, changedAt, version: 'v' };
}

function inputs(over: Partial<MorningInputs> = {}): MorningInputs {
  return {
    orientation: { where: null, invitations: [], questions: [] },
    drafts: [],
    roadmap: { tasks: {}, studios: {} },
    plan: PLAN,
    overdueTasks: 0,
    ...over,
  } as MorningInputs;
}

describe('composeMorningView', () => {
  it('is calm and complete on an empty workspace', () => {
    const m = composeMorningView(inputs());
    expect(m.unfolding).toEqual({ where: null, whereChangedAt: null, roadmapDone: 0, roadmapTotal: 4, drafts: { concept: 0, drafting: 0, in_review: 0, approved: 0 } });
    expect(m.needsYou.questionsTotal + m.needsYou.draftsInReviewTotal + m.needsYou.overdueTasks).toBe(0);
    expect(m.team.invitationsTotal + m.team.draftingTotal).toBe(0);
    expect(m.next).toEqual({ month: 'December', week: 'Week 1', text: 'First step', draft: false });
    expect(m.href).toBe('/admin/marketing-roadmap');
    expect(m.unavailable).toEqual([]);
  });

  it('carries "Where we are" and counts roadmap progress and drafts by stage', () => {
    const m = composeMorningView(inputs({
      orientation: { where: { lines: ['We are preparing the beta.'], revision: 1, changedAt: '2026-12-07T09:00:00Z', version: 'v', previous: [] }, invitations: [], questions: [] },
      roadmap: { tasks: { t1: entry(true), t2: entry(false), zzz: entry(true) }, studios: {} },
      drafts: [draft('a', 'concept'), draft('b', 'drafting'), draft('c', 'in_review'), draft('d', 'approved'), draft('e', 'drafting')],
    } as Partial<MorningInputs>));
    expect(m.unfolding.where).toEqual(['We are preparing the beta.']);
    expect(m.unfolding.whereChangedAt).toBe('2026-12-07T09:00:00Z');
    expect(m.unfolding.roadmapDone).toBe(1); // a checkmark for an id not in the plan is not counted
    expect(m.unfolding.drafts).toEqual({ concept: 1, drafting: 2, in_review: 1, approved: 1 });
  });

  it('puts only unanswered questions and drafts in review under "needs you"', () => {
    const m = composeMorningView(inputs({
      orientation: { where: null, invitations: [], questions: [question('q1', null), question('q2', 'Answered.')] },
      drafts: [draft('c', 'in_review'), draft('d', 'approved')],
      overdueTasks: 2,
    } as Partial<MorningInputs>));
    expect(m.needsYou.questions.map((q) => q.id)).toEqual(['q1']);
    expect(m.needsYou.questionsTotal).toBe(1);
    expect(m.needsYou.draftsInReview.map((d) => d.id)).toEqual(['c']);
    expect(m.needsYou.overdueTasks).toBe(2);
  });

  it('shows invitations in motion, newest first, and drafts being written', () => {
    const m = composeMorningView(inputs({
      orientation: { where: null, questions: [], invitations: [
        invitation('i1', 'open', '2026-12-05T00:00:00Z'),
        invitation('i2', 'accepted', '2026-12-07T00:00:00Z'),
        invitation('i3', 'done', '2026-12-08T00:00:00Z'),
      ] },
      drafts: [draft('a', 'concept'), draft('b', 'drafting'), draft('c', 'in_review')],
    } as Partial<MorningInputs>));
    expect(m.team.invitations.map((i) => i.id)).toEqual(['i2', 'i1']);
    expect(m.team.invitationsTotal).toBe(2);
    expect(m.team.drafting.map((d) => d.id)).toEqual(['a', 'b']);
  });

  it('finds the next unchecked step in plan order, across weeks and months', () => {
    const tasks = { t1: entry(true), t2: entry(true), t3: entry(true) };
    expect(composeMorningView(inputs({ roadmap: { tasks, studios: {} } } as Partial<MorningInputs>)).next)
      .toEqual({ month: 'January', week: 'Week 1', text: 'Fourth step', draft: true });
    const all = { ...tasks, t4: entry(true) };
    expect(composeMorningView(inputs({ roadmap: { tasks: all, studios: {} } } as Partial<MorningInputs>)).next).toBeNull();
    const unchecked = { t1: entry(false) };
    expect(composeMorningView(inputs({ roadmap: { tasks: unchecked, studios: {} } } as Partial<MorningInputs>)).next?.text).toBe('First step');
  });

  it('caps each list, keeps the true total, and clips long text', () => {
    const many = Array.from({ length: MORNING_LIST_LIMIT + 3 }, (_, i) => question(`q${i}`, null, 'x'.repeat(MORNING_TEXT_CHARS + 50)));
    const m = composeMorningView(inputs({ orientation: { where: null, invitations: [], questions: many } } as Partial<MorningInputs>));
    expect(m.needsYou.questions).toHaveLength(MORNING_LIST_LIMIT);
    expect(m.needsYou.questionsTotal).toBe(MORNING_LIST_LIMIT + 3);
    expect(m.needsYou.questions[0].text.length).toBe(MORNING_TEXT_CHARS);
    expect(m.needsYou.questions[0].text.endsWith('…')).toBe(true);
  });
});

describe('readMorningView', () => {
  beforeEach(() => {
    mockOrientation.mockReset();
    mockDrafts.mockReset();
    mockRoadmap.mockReset();
  });

  it('reads the workspace as the founder', async () => {
    mockOrientation.mockResolvedValue({ where: null, invitations: [], questions: [] });
    mockDrafts.mockResolvedValue([]);
    mockRoadmap.mockResolvedValue({ tasks: {}, studios: {} });
    const m = await readMorningView('founder-id', 3);
    expect(mockOrientation).toHaveBeenCalledWith({ memberId: 'founder-id', role: 'founder' });
    expect(m.needsYou.overdueTasks).toBe(3);
    expect(m.unavailable).toEqual([]);
  });

  it('names an unavailable source and keeps the others standing', async () => {
    mockOrientation.mockResolvedValue({ where: null, invitations: [], questions: [question('q1', null)] });
    mockDrafts.mockRejectedValue(new Error('relation "marketing_drafts" does not exist'));
    mockRoadmap.mockRejectedValue(new Error('down'));
    const m = await readMorningView('founder-id', 0);
    expect(m.unavailable).toEqual(['drafts', 'roadmap']);
    expect(m.needsYou.questionsTotal).toBe(1);
    expect(m.unfolding.drafts.in_review).toBe(0);
  });
});
