/**
 * What the writer says they are making reaches the Work's `form` in their own words, by the same rules as the spark
 * (founder 2026-12-16): the pure rule, the import carry, and the server's Ordinary-only check for words carried from the opening.
 */
const queries: { sql: string; params: unknown[] }[] = [];
let posture = { keep: true, witness: { kind: 'ordinary' }, sanctuary: false };

jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: jest.fn(async () => 'member-ada') }));
jest.mock('@/lib/sanctuary/studioPosture', () => ({ resolveStudioPosture: jest.fn(async () => posture) }));
jest.mock('@/lib/db/postgres', () => ({
  query: jest.fn(async (sql: string, params: unknown[] = []) => {
    queries.push({ sql, params });
    return { rows: [{ id: 'work-1', title: null, purpose: null, form: params.find((p) => typeof p === 'string' && p.includes('elegies')) ?? null,
      stage: null, manuscript_state: null, maia_revisions_paused: false, studio_path: null, studio_stage: null,
      created_at: new Date(0), updated_at: new Date(0) }] };
  }),
  transaction: jest.fn(),
}));
jest.mock('@/lib/manuscript/source/eraseManuscript', () => ({ sweepVaultErasureQueue: jest.fn() }));
jest.mock('@/lib/manuscript/source/workDeletionRecord', () => ({ takeRecoveryCaptureLock: jest.fn(), writeWorkDeletionRecord: jest.fn() }));
jest.mock('@/lib/writersStudio/openingConversationStore', () => ({ deleteOpeningConversationsOfWork: jest.fn() }));
jest.mock('@/lib/cabin/request', () => ({ cabinStore: jest.fn(), cabinMemberFromRequest: jest.fn(async () => null), setCabinSessionCookie: jest.fn() }));

import { NextRequest } from 'next/server';
import { PATCH } from '@/app/api/sovereign/living-works/[id]/route';
import { formCommitPlan, MAX_WORK_FORM_CHARS } from '@/lib/writersStudio/inspirationOpening';
import { importCarryPatch } from '@/lib/writersStudio/importCarry';

const patch = (body: unknown) => PATCH(
  new NextRequest('http://localhost/api/sovereign/living-works/work-1', { method: 'PATCH', body: JSON.stringify(body) }),
  { params: Promise.resolve({ id: 'work-1' }) },
);
const updates = () => queries.filter((q) => /UPDATE living_works/.test(q.sql));

beforeEach(() => { queries.length = 0; posture = { keep: true, witness: { kind: 'ordinary' }, sanctuary: false }; });

describe('formCommitPlan — the writer’s own words, or nothing', () => {
  it('keeps the exact words, trimmed', () => {
    expect(formCommitPlan('  a book of elegies  ', false)).toBe('a book of elegies');
  });
  it('keeps nothing in Sanctuary, blank, or over the limit', () => {
    expect(formCommitPlan('a book of elegies', true)).toBeNull();
    expect(formCommitPlan('   ', false)).toBeNull();
    expect(formCommitPlan('x'.repeat(MAX_WORK_FORM_CHARS + 1), false)).toBeNull();
    expect(formCommitPlan('x'.repeat(MAX_WORK_FORM_CHARS), false)).toBe('x'.repeat(MAX_WORK_FORM_CHARS));
  });
});

describe('import carry', () => {
  it('carries the form beside the spark, and only when there is one', () => {
    expect(importCarryPatch('a spark', { programId: null, revisionsPausedConfirmed: false }, 'a novel in letters'))
      .toEqual({ purpose: 'a spark', form: 'a novel in letters' });
    expect(importCarryPatch(null, { programId: null, revisionsPausedConfirmed: false }, 'a novel in letters'))
      .toEqual({ form: 'a novel in letters' });
    expect(importCarryPatch(null, { programId: null, revisionsPausedConfirmed: false })).toBeNull();
  });
});

describe('server: words carried from the opening', () => {
  it('a form alone, carried from the opening in Ordinary, is kept as written', async () => {
    const res = await patch({ form: 'a book of elegies', carriedFrom: 'opening' });
    expect(res.status).toBe(200);
    expect(updates()).toHaveLength(1);
    expect(updates()[0]!.params).toContain('a book of elegies');
  });
  it('in Sanctuary, nothing is written', async () => {
    posture = { keep: false, witness: null as never, sanctuary: true };
    const res = await patch({ form: 'a book of elegies', carriedFrom: 'opening' });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ refusal: 'sanctuary_not_kept' });
    expect(updates()).toHaveLength(0);
  });
  it('carriedFrom with neither words is malformed', async () => {
    const res = await patch({ stage: 'writing', carriedFrom: 'opening' });
    expect(res.status).toBe(400);
    expect(updates()).toHaveLength(0);
  });
});

describe('MAIA reads it as the writer said it', () => {
  it('the Work-anchored prompt carries the writer’s words for the form, and nothing of ours', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { formatWorkSituationForPrompt } = require('@/lib/writersStudio/workSituation');
    const said = formatWorkSituationForPrompt({ id: 'work-1', title: null, purpose: 'my grandmother’s garden', form: 'a book of elegies', stage: null, manuscriptState: null });
    expect(said).toContain('They call it: a book of elegies');
    expect(said).toContain('Why they are making it: my grandmother’s garden');
    expect(said).not.toMatch(/genre/i);
  });
});
