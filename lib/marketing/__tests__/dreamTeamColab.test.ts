/**
 * Dream Team ⇄ Co-Lab (#2422; founder "do all", 2026-12-16): Co-Lab holds decisions, the
 * roadmap holds the plan, and the two are linked, never merged.
 *
 * Pinned here: who may see a decision's wording, who may link, that a link may only point at a
 * Dream Team decision, that writes are version-checked and logged with ids only, and that link
 * rows never show up as roadmap progress.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

type Call = { sql: string; params: unknown[] };
let calls: Call[] = [];
let txCalls: Call[] = [];
let channelRow: Record<string, unknown> | undefined;
let decisions: Record<string, unknown>[] = [];
let existingLink: Record<string, unknown> | undefined;
let teamRole = true;
let channelAllowed = true;

const query = jest.fn(async (sql: string, params: unknown[] = []) => {
  calls.push({ sql, params });
  if (/FROM team_channels/.test(sql)) return { rows: channelRow ? [channelRow] : [] };
  if (/SELECT id FROM studio_decisions/.test(sql)) {
    return { rows: decisions.filter((d) => d.id === params[0] && d.source_channel_id === params[1]) };
  }
  if (/FROM studio_decisions d/.test(sql)) return { rows: decisions };
  return { rows: [] };
});

const txQuery = jest.fn(async (sql: string, params: unknown[] = []) => {
  txCalls.push({ sql, params });
  if (/FOR UPDATE/.test(sql)) return { rows: existingLink ? [existingLink] : [] };
  if (/^\s*(INSERT INTO ops_tasks|UPDATE ops_tasks)/.test(sql)) {
    const isInsert = /^\s*INSERT/.test(sql);
    const meta = JSON.parse(String(params[isInsert ? 2 : 3]));
    return { rows: [{ id: 'row-1', metadata: meta, version: 'v-new', changed_at: '2026-12-16T10:00:00Z' }] };
  }
  return { rows: [] };
});

jest.mock('@/lib/db/postgres', () => ({
  __esModule: true,
  query: (sql: string, params?: unknown[]) => query(sql, params),
  transaction: async (cb: (tx: { query: typeof txQuery }) => Promise<unknown>) => cb({ query: txQuery }),
}));
jest.mock('@/lib/team/colabTeams', () => ({
  __esModule: true,
  getAdminTeamId: async () => 'team-soullab',
  canActInTeam: async () => teamRole,
}));
jest.mock('@/lib/team/permissions', () => ({
  __esModule: true,
  requireChannelAccess: async (_c: string, _m: string, mode: string) => {
    // The doorway must use Co-Lab's write rule, never the default-team read accommodation.
    if (mode !== 'write') throw new Error(`unexpected mode ${mode}`);
    return channelAllowed ? { allowed: true } : { allowed: false, reason: 'not_member' };
  },
}));

import { applyDecisionLink, readDreamTeamColab, visibleLinks } from '../dreamTeamColab';

const DEC = '11111111-1111-4111-8111-111111111111';
const actor = { memberId: 'm-heather', role: 'operations' as const };

beforeEach(() => {
  calls = [];
  txCalls = [];
  channelRow = { id: 'ch-dt', slug: 'dream-team', name: 'Dream Team', is_private: true };
  decisions = [{ id: DEC, title: 'Lead with the essay beta', created_at: '2026-12-16T09:00:00Z', captured_by_name: 'Kelly', task_count: 1, source_channel_id: 'ch-dt' }];
  existingLink = undefined;
  teamRole = true;
  channelAllowed = true;
});

describe('readDreamTeamColab', () => {
  it('looks for the dream-team channel inside Team Soullab only', async () => {
    await readDreamTeamColab('m-heather');
    const lookup = calls.find((c) => /FROM team_channels/.test(c.sql))!;
    expect(lookup.params).toEqual(['team-soullab', 'dream-team']);
  });

  it('says there is no channel yet when none is made', async () => {
    channelRow = undefined;
    expect(await readDreamTeamColab('m-heather')).toEqual({ state: 'no_channel' });
  });

  it('shows nothing of the channel to someone outside it', async () => {
    channelAllowed = false;
    expect(await readDreamTeamColab('m-heather')).toEqual({ state: 'not_member' });
    expect(calls.some((c) => /studio_decisions/.test(c.sql))).toBe(false);
  });

  it('requires a role in Team Soullab, not only a channel row', async () => {
    teamRole = false;
    expect(await readDreamTeamColab('m-heather')).toEqual({ state: 'not_member' });
  });

  it('lists only that channel’s decisions for a member of it', async () => {
    const r = await readDreamTeamColab('m-heather');
    expect(r.state).toBe('open');
    if (r.state !== 'open') return;
    expect(r.teamId).toBe('team-soullab');
    expect(r.decisions).toEqual([
      { id: DEC, title: 'Lead with the essay beta', createdAt: '2026-12-16T09:00:00Z', capturedByName: 'Kelly', colabTaskCount: 1 },
    ]);
    const q = calls.find((c) => /FROM studio_decisions d/.test(c.sql))!;
    expect(q.params).toEqual(['ch-dt']);
  });
});

describe('visibleLinks', () => {
  const link = { version: 'v', changedAt: 't', changedByRole: 'founder', decisionId: DEC };

  it('keeps a link the reader can open', async () => {
    const colab = await readDreamTeamColab('m-heather');
    expect(visibleLinks({ 'dec-w1-a': link }, colab)).toEqual({ 'dec-w1-a': link });
  });

  it('withholds the decision id from a reader outside the channel', () => {
    expect(visibleLinks({ 'dec-w1-a': link }, { state: 'not_member' })).toEqual({
      'dec-w1-a': { ...link, decisionId: null, hidden: true },
    });
  });
});

describe('applyDecisionLink', () => {
  const change = { taskId: 'dec-w1-a', taskTitle: 'Draft the essay', decisionId: DEC, expectedVersion: null };

  it('refuses someone who is not in the channel, writing nothing', async () => {
    channelAllowed = false;
    const r = await applyDecisionLink(change, actor);
    expect(r).toEqual({ ok: false, refused: 'Linking needs a place in the Dream Team channel in Co-Lab.' });
    expect(txCalls).toHaveLength(0);
  });

  it('refuses a decision from another channel', async () => {
    decisions = [{ ...decisions[0], source_channel_id: 'ch-other' }];
    const r = await applyDecisionLink(change, actor);
    expect(r).toEqual({ ok: false, refused: 'That decision is not in the Dream Team channel.' });
    expect(txCalls).toHaveLength(0);
  });

  it('refuses a stale write and returns the current link', async () => {
    existingLink = { id: 'row-1', metadata: { decisionId: null, lastChangedBy: { role: 'founder' } }, version: 'v-current', changed_at: 't' };
    const r = await applyDecisionLink({ ...change, expectedVersion: 'v-old' }, actor);
    expect(r).toEqual({ ok: false, conflict: true, current: { version: 'v-current', changedAt: 't', changedByRole: 'founder', decisionId: null } });
    expect(txCalls.some((c) => /INSERT INTO ops_tasks|UPDATE ops_tasks/.test(c.sql))).toBe(false);
  });

  it('stores a pointer only, attributed, and logs ids without the decision wording', async () => {
    const r = await applyDecisionLink(change, actor);
    expect(r).toEqual({ ok: true, entry: { version: 'v-new', changedAt: '2026-12-16T10:00:00Z', changedByRole: 'operations', decisionId: DEC } });

    expect(txCalls[0].params[0]).toBe('marketing-roadmap:decision-link:dec-w1-a');
    const insert = txCalls.find((c) => /INSERT INTO ops_tasks/.test(c.sql))!;
    expect(JSON.parse(String(insert.params[2]))).toEqual({
      source: 'marketing-roadmap',
      kind: 'decision-link',
      roadmapId: 'dec-w1-a',
      decisionId: DEC,
      lastChangedBy: actor,
    });
    const log = txCalls.find((c) => /ops_activity_log/.test(c.sql))!;
    expect(['created', 'updated', 'status_changed', 'deleted']).toContain(log.params[1]);
    const details = String(log.params[2]);
    expect(details).not.toMatch(/essay beta/);
    expect(JSON.parse(details).after).toEqual({ decisionId: DEC });
  });

  it('unlinks by storing null', async () => {
    existingLink = { id: 'row-1', metadata: { decisionId: DEC }, version: 'v1', changed_at: 't' };
    const r = await applyDecisionLink({ ...change, decisionId: null, expectedVersion: 'v1' }, actor);
    expect(r.ok).toBe(true);
    const log = txCalls.find((c) => /ops_activity_log/.test(c.sql))!;
    // The log's action column only allows created/updated/status_changed/deleted.
    expect(log.params[1]).toBe('updated');
    expect(JSON.parse(String(log.params[2])).event).toBe('decision_unlinked');
  });
});
