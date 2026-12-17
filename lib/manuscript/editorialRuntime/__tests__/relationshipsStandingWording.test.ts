/**
 * The conversations listing carries each conversation's standing accepted wording (founder 2026-12-03: "Yes, offer it
 * back"; review the same day). The REAL editorialRelationshipsForSection; the database and the one standing reader are
 * mocked (`standingWordingForOfferingBack` is proven in readApplicationRecovery.test.ts: the wording in place, or on the
 * page once with its place unconfirmed, walk 2026-12-04).
 *
 * Laws:
 *  - a conversation with an accepted edit is asked, and its wording carried through; one without is never asked;
 *  - ⛔ a failed standing read is NOT "nothing stands": the listing fails, it does not silently drop the offer;
 *  - asked one at a time, never in parallel;
 *  - every conversation is still returned whole, in the order read, none marked as the one to resume.
 */
const fakeQuery = jest.fn();
const fakeStanding = jest.fn();
jest.mock('@/lib/db/postgres', () => ({ query: (...a: unknown[]) => fakeQuery(...a) }));
jest.mock('../recovery', () => ({ standingWordingForOfferingBack: (...a: unknown[]) => fakeStanding(...a) }));

import { editorialRelationshipsForSection } from '../relationships';

const identity = { status: 'verified' as const, memberId: 'm1' };
const row = (thread_id: string, has_application: boolean) => ({
  thread_id, chain_id: `c-${thread_id}`, section_id: 's1', heading: null, expected_text: 'The harbour woke slowly,',
  opened_at: new Date('2026-12-03T10:00:00Z'), last_spoke_at: null, turn_count: '2', version_count: '1', has_application,
});
beforeEach(() => { jest.clearAllMocks(); });

test('asked only where an edit was accepted; the wording is carried through, null elsewhere', async () => {
  fakeQuery.mockResolvedValue({ rows: [row('t1', false), row('t2', true), row('t3', true)] });
  fakeStanding.mockImplementation(async (_m: string, t: string) => (t === 't2' ? 'The harbour woke, boat by boat,' : null));
  const out = await editorialRelationshipsForSection(identity, 's1');
  expect(out.map((r) => [r.threadId, r.standingWording])).toEqual([
    ['t1', null], ['t2', 'The harbour woke, boat by boat,'], ['t3', null]]);
  expect(fakeStanding.mock.calls).toEqual([['m1', 't2'], ['m1', 't3']]);
  expect(out.map((r) => r.locusText)).toEqual(Array(3).fill('The harbour woke slowly,'));
});

test('the listing statement asks, member-scoped, whether the chain has an accepted edit', async () => {
  fakeQuery.mockResolvedValue({ rows: [] });
  await editorialRelationshipsForSection(identity, 's1');
  const sql = fakeQuery.mock.calls[0]![0] as string;
  expect(sql).toContain('a.proposal_chain_id = c.id AND a.member_id = th.member_id');
  expect(sql).toContain('a.accepted_at IS NOT NULL');
});

test('⛔ a failed standing read fails the listing: it is never reported as "nothing stands"', async () => {
  fakeQuery.mockResolvedValue({ rows: [row('t1', true)] });
  fakeStanding.mockRejectedValue(new Error('db down'));
  await expect(editorialRelationshipsForSection(identity, 's1')).rejects.toThrow('db down');
});

test('asked one at a time, never in parallel', async () => {
  fakeQuery.mockResolvedValue({ rows: [row('t1', true), row('t2', true), row('t3', true)] });
  let running = 0; let most = 0;
  fakeStanding.mockImplementation(async () => { running += 1; most = Math.max(most, running); await Promise.resolve(); running -= 1; return null; });
  await editorialRelationshipsForSection(identity, 's1');
  expect(most).toBe(1);
});
