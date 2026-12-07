/**
 * Team orientation storage (#2422): who sees what, who may write what, and which records O4
 * may read. Fixtures are fictional.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const mockQuery = jest.fn<(...a: unknown[]) => Promise<{ rows: unknown[] }>>();
const txQuery = jest.fn<(...a: unknown[]) => Promise<{ rows: unknown[] }>>();
jest.mock('@/lib/db/postgres', () => ({
  __esModule: true,
  query: (...a: unknown[]) => mockQuery(...a),
  transaction: async (fn: (tx: { query: typeof txQuery }) => Promise<unknown>) => fn({ query: txQuery }),
}));

const mockRoadmap = jest.fn<() => Promise<unknown>>();
jest.mock('@/lib/marketing/roadmapState', () => ({ __esModule: true, readRoadmapState: () => mockRoadmap() }));
const mockDrafts = jest.fn<() => Promise<unknown>>();
jest.mock('@/lib/marketing/draftsState', () => ({ __esModule: true, listDrafts: () => mockDrafts() }));
const mockRoles = jest.fn<(id: string) => Promise<unknown>>();
jest.mock('@/lib/marketing/teamRolesState', () => ({ __esModule: true, readTeamRoles: (id: string) => mockRoles(id) }));

import {
  ORIENTATION_SOURCE,
  answerQuestion,
  createQuestion,
  collectWorkspaceRecords,
  readOrientation,
  respondToInvitation,
  saveWhere,
} from '@/lib/marketing/teamOrientationState';

const FOUNDER = { memberId: 'member-f', role: 'founder' as const };
const SUPPORT = { memberId: 'member-s', role: 'admin_support' as const };
const OTHER = { memberId: 'member-o', role: 'operations' as const };

function row(id: string, metadata: Record<string, unknown>, person_name: string | null = null) {
  return { id, metadata: { source: ORIENTATION_SOURCE, ...metadata }, version: 'v1', changed_at: '2026-12-06T10:00:00Z', created_at: '2026-12-06T09:00:00Z', person_name };
}

const ROWS = [
  row('w', { kind: 'where', lines: ['Foundation phase.'], revision: 2, previous: [{ lines: ['Earlier.'], revision: 1, changedAt: '2026-12-01T00:00:00Z' }] }),
  row('i-mine', { kind: 'invitation', addressedTo: 'member-s', title: 'Mine', steps: ['a'], estimate: '5 min', response: 'open' }, 'Fictional Person A'),
  row('i-other', { kind: 'invitation', addressedTo: 'member-o', title: 'Theirs', steps: ['b'], estimate: '5 min', response: 'done' }, 'Fictional Person B'),
  row('q-mine', { kind: 'question', askedBy: 'member-s', text: 'Mine?', origin: 'ask', answer: null }, 'Fictional Person A'),
  row('q-other', { kind: 'question', askedBy: 'member-o', text: 'Theirs?', origin: 'direct', answer: 'Yes.' }, 'Fictional Person B'),
];

beforeEach(() => {
  mockQuery.mockReset();
  txQuery.mockReset();
  mockRoadmap.mockResolvedValue({ tasks: {}, studios: {} });
  mockDrafts.mockResolvedValue([]);
  mockRoles.mockResolvedValue([]);
});

describe('reading', () => {
  it('a team member sees the note, only invitations offered to them and only their own questions', async () => {
    mockQuery.mockResolvedValueOnce({ rows: ROWS });
    const s = await readOrientation(SUPPORT);
    expect(s.where?.lines).toEqual(['Foundation phase.']);
    expect(s.where?.previous[0].lines).toEqual(['Earlier.']);
    expect(s.invitations.map((i) => i.id)).toEqual(['i-mine']);
    expect(s.questions.map((q) => q.id)).toEqual(['q-mine']);
    const json = JSON.stringify(s);
    expect(json).not.toMatch(/member-s|member-o|Fictional Person/);
  });

  it('the founder sees every invitation and the whole queue, with names', async () => {
    mockQuery.mockResolvedValueOnce({ rows: ROWS });
    const s = await readOrientation(FOUNDER);
    expect(s.invitations.map((i) => i.addressedToName)).toEqual(['Fictional Person A', 'Fictional Person B']);
    expect(s.questions.map((q) => q.askedByName)).toEqual(['Fictional Person A', 'Fictional Person B']);
    expect(JSON.stringify(s)).not.toMatch(/member-s|member-o/);
  });

  it('reads only its own source in the marketing category', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await readOrientation(SUPPORT);
    const [sql, params] = mockQuery.mock.calls[0] as [string, unknown[]];
    expect(sql).toMatch(/t\.category = 'marketing'/);
    expect(sql).toMatch(/t\.metadata->>'source' = \$1/);
    expect(params).toEqual(['team-orientation']);
  });
});

describe('writing', () => {
  it('O2 keeps the earlier version and logs the action, not the text', async () => {
    txQuery
      .mockResolvedValueOnce({ rows: [] }) // lock
      .mockResolvedValueOnce({ rows: [ROWS[0]] }) // existing
      .mockResolvedValueOnce({ rows: [{ ...ROWS[0], version: 'v2', metadata: { kind: 'where', lines: ['New.'], revision: 3, previous: [] } }] }) // update
      .mockResolvedValueOnce({ rows: [] }); // log
    const r = await saveWhere(['New.'], 'v1', FOUNDER);
    expect(r.ok).toBe(true);
    const meta = JSON.parse((txQuery.mock.calls[2][1] as unknown[])[1] as string);
    expect(meta).toMatchObject({ source: 'team-orientation', kind: 'where', lines: ['New.'], revision: 3 });
    expect(meta.previous[0]).toMatchObject({ lines: ['Foundation phase.'], revision: 2 });
    const logged = JSON.parse((txQuery.mock.calls[3][1] as unknown[])[2] as string);
    expect(JSON.stringify(logged)).not.toMatch(/New\.|Foundation phase/);
  });

  it('O2 refuses a stale version without writing', async () => {
    txQuery.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [ROWS[0]] });
    expect(await saveWhere(['New.'], 'stale', FOUNDER)).toEqual({ ok: false, reason: 'conflict' });
    expect(txQuery).toHaveBeenCalledTimes(2);
  });

  it('only the person an invitation is offered to may answer it', async () => {
    txQuery.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [ROWS[1]] });
    expect(await respondToInvitation('i-mine', 'done', '', 'v1', OTHER)).toEqual({ ok: false, reason: 'not_yours' });
    expect(txQuery).toHaveBeenCalledTimes(2);
  });

  it('asking the same unanswered question again does not queue it twice', async () => {
    txQuery
      .mockResolvedValueOnce({ rows: [] }) // per-person lock
      .mockResolvedValueOnce({ rows: [ROWS[3]] }); // the same open question
    const r = await createQuestion('  mine?  ', 'ask', SUPPORT);
    expect(r).toMatchObject({ ok: true, value: { id: 'q-mine' } });
    expect(txQuery.mock.calls.map((c) => String(c[0])).join('\n')).not.toMatch(/INSERT INTO ops_tasks/);
  });

  it('a new question is inserted and logged without its text', async () => {
    txQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [ROWS[3]] })
      .mockResolvedValueOnce({ rows: [] });
    const r = await createQuestion('Mine?', 'ask', SUPPORT);
    expect(r.ok).toBe(true);
    const meta = JSON.parse((txQuery.mock.calls[2][1] as unknown[])[2] as string);
    expect(meta).toMatchObject({ source: 'team-orientation', kind: 'question', askedBy: 'member-s', text: 'Mine?', origin: 'ask', answer: null });
    expect(String((txQuery.mock.calls[3][1] as unknown[])[2])).not.toMatch(/Mine\?/);
  });

  it('an answer saved as a record is marked so O4 can cite it', async () => {
    const answered = { ...ROWS[3], metadata: { ...ROWS[3].metadata, answer: 'Here.', savedAsRecord: true } };
    txQuery
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [ROWS[3]] })
      .mockResolvedValueOnce({ rows: [answered] })
      .mockResolvedValueOnce({ rows: [] });
    const r = await answerQuestion('q-mine', 'Here.', true, 'v1', FOUNDER);
    expect(r.ok && r.value.savedAsRecord).toBe(true);
    const meta = JSON.parse((txQuery.mock.calls[2][1] as unknown[])[1] as string);
    expect(meta).toMatchObject({ answer: 'Here.', savedAsRecord: true, askedBy: 'member-s' });
  });
});

describe('the records O4 may read', () => {
  it('include the note, offered invitations, saved answers, the roadmap, draft titles and roles; no Library', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: ROWS }) // readOrientation
      .mockResolvedValueOnce({ rows: [row('q-saved', { kind: 'question', text: 'Where are samples?', answer: 'In the example folder.', savedAsRecord: true })] });
    mockDrafts.mockResolvedValue([{ id: 'd1', title: 'Example concept', kind: 'concept', status: 'drafting', currentVersion: 2 }]);
    mockRoles.mockResolvedValue([{ mine: false, name: null, role: 'operations', changedAt: 'x', answers: { calling: 'Order', role: 'Keeper of the calendar', firstWork: '', needs: '' } }]);

    const records = await collectWorkspaceRecords(SUPPORT);
    const kinds = new Set(records.map((r) => r.kind));
    expect([...kinds].sort()).toEqual(['answer', 'draft', 'invitation', 'roadmap', 'role', 'where']);
    expect(records.filter((r) => r.kind === 'invitation').map((r) => r.id)).toEqual(['invitation:i-mine']);
    // The quote is the founder's answer; the question is only the citation title.
    expect(records.find((r) => r.kind === 'answer')).toMatchObject({ title: 'Where are samples?', text: 'In the example folder.' });
    // Draft bodies are never read; only the title and standing.
    expect(records.find((r) => r.kind === 'draft')?.text).toBe('Example concept. Concept, Drafting, version 2.');
    expect(mockRoles).toHaveBeenCalledWith('member-s');

    const sql = mockQuery.mock.calls.map((c) => String(c[0])).join('\n');
    expect(sql).not.toMatch(/team_library|members_private|sanctuary|journal|circle/i);
    expect(JSON.stringify(records)).not.toMatch(/member-s|member-o/);
  });
});
