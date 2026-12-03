/**
 * Which wording a permission is against, at the authorizing seam (founder ruling 2026-12-02; review 2026-12-02).
 * The REAL authorizeVersion; the transaction is a fake that answers each statement.
 * The real database is witnessed separately (scripts/witness/ws-second-use-it-witness.ts).
 *
 * Laws:
 *  - no accepted edit: the original wording, as always;
 *  - an accepted edit stands and the Work reads it: the permission is against THAT wording, even though the original's
 *    characters are still found inside it;
 *  - ⛔ it stands in the record but the Work does not read it: the original law decides (and refuses when absent);
 *  - ⛔ the Work reads it twice: refused;
 *  - ⛔ an undone edit decides nothing; ⛔ a deletion (no wording) decides nothing;
 *  - ⛔ an unspent permission naming other characters is never recovered;
 *  - the standing read is scoped to the chain and the member.
 */
type Row = Record<string, unknown>;
let state: { text: string; applications: Row[]; existing: Row[] };
const calls: { sql: string; params: unknown[] }[] = [];

const M = '11111111-1111-4111-8111-111111111111', C = '22222222-2222-4222-8222-222222222222';
const W = '33333333-3333-4333-8333-333333333333', D = '44444444-4444-4444-8444-444444444444';
const S = '55555555-5555-4555-8555-555555555555', V2 = '66666666-6666-4666-8666-666666666666';
const A9 = '99999999-9999-4999-8999-999999999999';
const OLD = '88888888-8888-4888-8888-888888888888';
const ORIGINAL = 'The harbour woke slowly,';
const FIRST = 'The harbour woke slowly, boat by boat,';
const SECOND = 'The harbour woke, boat by boat,';
const page = (p: string) => `Morning came. ${p} and the salt caught the light.`;

const tx = { query: async (sql: string, params: unknown[] = []) => {
  calls.push({ sql, params });
  if (sql.includes('manuscript_application_recovery')) return { rows: state.applications };
  if (sql.includes('FROM proposal_chains')) return { rows: [{ id: C, member_id: M, work_id: W, draft_id: D,
    base_version: 4, target_section_id: S, expected_text: ORIGINAL, decision_chain_id: null, opened_at: new Date('2026-12-02T10:00:00Z') }] };
  if (sql.includes('FROM proposal_versions')) return { rows: [{ id: V2, chain_id: C, author: 'maia', formulation: SECOND,
    rationale: null, supersedes: null, authored_at: new Date('2026-12-02T10:01:00Z') }] };
  if (sql.includes('FROM manuscript_working_drafts')) return { rows: [{ id: D, version: '6' }] };
  if (sql.includes('FROM manuscript_draft_sections')) return { rows: [{ id: S, text: state.text, heading: null }] };
  if (sql.includes('accepted_at IS NULL')) return { rows: state.existing };
  if (sql.includes('gen_random_uuid')) return { rows: [{ id: A9, at: new Date('2026-12-02T11:00:00Z') }] };
  if (sql.includes('INSERT INTO manuscript_revision_authorizations')) {
    const [id, member_id, proposal_chain_id, proposal_version_id, work_id, draft_id, base_version, target_section_id, expected_text, operation, at] = params as string[];
    return { rows: [{ id, member_id, proposal_chain_id, proposal_version_id, work_id, draft_id, base_version, target_section_id,
      expected_text, operation, authorized_at: new Date(at), accepted_at: null, resulting_version: null }] };
  }
  throw new Error(`unexpected statement: ${sql.slice(0, 60)}`);
} };
jest.mock('@/lib/db/postgres', () => ({
  query: () => { throw new Error('pool not used'); },
  transaction: (fn: (t: unknown) => unknown) => fn(tx),
}));

import { authorizeVersion } from '../store';

const accepted = (wording: string, extra: Row = {}): Row => ({
  id: 'a1', proposal_version_id: 'v1', resulting_version: 5, has_snapshot: true, undone_at: null, undone_to_version: null,
  formulation: wording, replaced: ORIGINAL, before_body: page(ORIGINAL), ...extra,
});
const against = async () => {
  const r = await authorizeVersion(M, C, V2);
  return r.ok ? r.authorization.guard.expectedText : `refused:${r.reason}`;
};
beforeEach(() => { calls.length = 0; state = { text: page(ORIGINAL), applications: [], existing: [] }; });

test('no accepted edit: the original wording', async () => {
  expect(await against()).toBe(ORIGINAL);
});

test('an accepted edit stands and the Work reads it: against that wording, not the original found inside it', async () => {
  state = { text: page(FIRST), applications: [accepted(FIRST)], existing: [] };
  expect(FIRST).toContain(ORIGINAL);
  expect(await against()).toBe(FIRST);
});

test('NEGATIVE: the same page with no accepted edit is the original law (it finds the original, once)', async () => {
  state = { text: page(FIRST), applications: [], existing: [] };
  expect(await against()).toBe(ORIGINAL);
});

test('⛔ it stands in the record but the Work does not read it: refused', async () => {
  state = { text: page('The harbour stirred,'), applications: [accepted(FIRST)], existing: [] };
  expect(await against()).toBe('refused:expected_text_absent');
});

test('⛔ the Work reads the standing wording twice: refused', async () => {
  state = { text: `${page(FIRST)} ${FIRST}`, applications: [accepted(FIRST)], existing: [] };
  expect(await against()).toBe('refused:expected_text_ambiguous');
});

test('⛔ an undone edit decides nothing', async () => {
  state = { text: page(ORIGINAL), applications: [accepted(FIRST, { undone_at: new Date(), undone_to_version: 6 })], existing: [] };
  expect(await against()).toBe(ORIGINAL);
});

test('⛔ an accepted deletion has no wording to find: the original law decides', async () => {
  state = { text: page(''), applications: [accepted('')], existing: [] };
  expect(await against()).toBe('refused:expected_text_absent');
});

test('⛔ an unspent permission naming other characters is not recovered', async () => {
  const stale = { id: OLD, member_id: M, proposal_chain_id: C, proposal_version_id: V2, work_id: W, draft_id: D, base_version: 6,
    target_section_id: S, expected_text: ORIGINAL, operation: 'replace_exact_text',
    authorized_at: new Date('2026-12-02T09:00:00Z'), accepted_at: null, resulting_version: null };
  state = { text: page(FIRST), applications: [accepted(FIRST)], existing: [stale] };
  expect(await against()).toBe('refused:expected_text_absent');
  expect(calls.some((c) => c.sql.includes('INSERT INTO'))).toBe(false);
  /* ...and one naming the same characters IS recovered whole: its own id, and nothing new is written. */
  calls.length = 0;
  state = { text: page(FIRST), applications: [accepted(FIRST)], existing: [{ ...stale, expected_text: FIRST }] };
  const recovered = await authorizeVersion(M, C, V2);
  expect(recovered.ok && recovered.authorization.id).toBe(OLD);
  expect(calls.some((c) => c.sql.includes('INSERT INTO'))).toBe(false);
});

/* Founder 2026-12-03: identical words elsewhere are never mistaken for the passage (`placeAnchor.ts`). */
describe('the place, not only the characters', () => {
  test('⛔ the accepted edit was rewritten by hand and its words stand once ELSEWHERE in the section: refused', async () => {
    state = { text: `${page('The harbour stirred,')} Much later she wrote it again: ${FIRST} and stopped.`,
      applications: [accepted(FIRST)], existing: [] };
    expect(await against()).toBe('refused:expected_text_ambiguous');
    expect(calls.some((c) => c.sql.includes('INSERT INTO'))).toBe(false);
  });

  test('⛔ the accepted edit was changed by hand so only the ORIGINAL words survive inside it: refused, not half-replaced', async () => {
    state = { text: page('The harbour woke slowly, boat after boat,'), applications: [accepted(FIRST)], existing: [] };
    expect(await against()).toBe('refused:expected_text_absent');
    expect(calls.some((c) => c.sql.includes('INSERT INTO'))).toBe(false);
  });

  test('a typo fixed right beside the accepted edit does not disturb it (review 2026-12-03)', async () => {
    state = { text: page(FIRST).replace('and the salt', 'and then the salt'), applications: [accepted(FIRST)], existing: [] };
    expect(await against()).toBe(FIRST);
  });

  test('⛔ the member put the original back by hand while an accepted edit stands in the record: refused, the conversation no longer matches the page', async () => {
    state = { text: page(ORIGINAL), applications: [accepted(SECOND, { before_body: page(ORIGINAL) })], existing: [] };
    expect(await against()).toBe('refused:expected_text_absent');
  });

  test('⛔ every edit undone, then the passage rewritten and the original words left once elsewhere: refused', async () => {
    state = { text: `${page('The harbour stirred,')} As she once wrote: ${ORIGINAL} no more.`,
      applications: [accepted(FIRST, { undone_at: new Date(), undone_to_version: 6 })], existing: [] };
    expect(await against()).toBe('refused:expected_text_ambiguous');
  });

  test('⛔ self-overlapping wording standing once elsewhere is still checked for its place, and refused (review 2026-12-03)', async () => {
    const W = 'again and again';
    state = { text: `${page('twice,')} It came again and again and again.`,
      applications: [accepted(W, { before_body: page(ORIGINAL) })], existing: [] };
    expect(await against()).toBe('refused:expected_text_ambiguous');
  });

  test('a hand change elsewhere in the section does not disturb it', async () => {
    state = { text: `A new opening line. ${page(FIRST)} A new closing line.`, applications: [accepted(FIRST)], existing: [] };
    expect(await against()).toBe(FIRST);
  });

  test('no snapshot (an application older than snapshots): no anchor, the law as it was', async () => {
    state = { text: `${page('The harbour stirred,')} Elsewhere: ${FIRST} and on.`,
      applications: [accepted(FIRST, { has_snapshot: false, before_body: null })], existing: [] };
    expect(await against()).toBe(FIRST);
  });

  test('NEGATIVE: a conversation with no applied edit has no anchor; its original is held by exact-once alone', async () => {
    state = { text: `${page('The harbour stirred,')} Elsewhere: ${ORIGINAL} and on.`, applications: [], existing: [] };
    expect(await against()).toBe(ORIGINAL);
  });
});

test('the standing read is scoped to this chain and this member', async () => {
  await against();
  const read = calls.find((c) => c.sql.includes('manuscript_application_recovery'))!;
  expect(read.sql).toContain('a.proposal_chain_id = $1 AND a.member_id = $2');
  expect(read.params).toEqual([C, M]);
});
