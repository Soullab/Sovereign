/**
 * The single consent check: fail closed, follows the member's switch, cleared on change.
 */
const rows: { value: any; throws?: boolean } = { value: null };
const calls: string[] = [];

jest.mock('@/lib/db/postgres', () => ({
  query: jest.fn(async (sql: string) => {
    calls.push(sql);
    if (rows.throws) throw new Error('db down');
    return { rows: rows.value ? [rows.value] : [], rowCount: rows.value ? 1 : 0 };
  }),
}));

import { loadMemoryConsent, invalidateMemoryConsent, resolveTurnSanctuary } from '../memoryConsent';

const M = '11111111-2222-4333-8444-555555555555';

beforeEach(() => { invalidateMemoryConsent(); calls.length = 0; rows.throws = false; rows.value = null; });

describe('loadMemoryConsent', () => {
  it('grants recall and collection only on an explicit TRUE from the member row', async () => {
    rows.value = { recall: true, default_mode: 'continuity' };
    expect(await loadMemoryConsent(M)).toEqual({ recall: true, collect: true, sanctuaryDefault: false, source: 'member' });
  });

  it('switch off refuses both recall and collection (withdrawal stops collection)', async () => {
    rows.value = { recall: false, default_mode: 'continuity' };
    const c = await loadMemoryConsent(M);
    expect(c.recall).toBe(false);
    expect(c.collect).toBe(false);
  });

  it.each([
    ['no member row', () => { rows.value = null; }, 'no_member_row'],
    ['database error', () => { rows.throws = true; }, 'lookup_failed'],
    ['null column', () => { rows.value = { recall: null, default_mode: null }; }, 'member'],
  ])('fails closed on %s', async (_n, arrange, source) => {
    arrange();
    const c = await loadMemoryConsent(M);
    expect(c.recall).toBe(false);
    expect(c.collect).toBe(false);
    expect(c.source).toBe(source);
  });

  it.each([
    ['no member row', () => { rows.value = null; }],
    ['database error', () => { rows.throws = true; }],
  ])('a member-shaped id whose lookup fails defaults an undeclared turn to Sanctuary (%s)', async (_n, arrange) => {
    arrange();
    expect((await loadMemoryConsent(M)).sanctuaryDefault).toBe(true);
  });

  it.each([[undefined], [null], [''], ['anon:abc'], ['not-a-uuid']])('refuses anonymous or malformed id %p without a query', async (id) => {
    const c = await loadMemoryConsent(id as any);
    expect(c).toMatchObject({ recall: false, collect: false, source: 'anonymous' });
    expect(calls).toHaveLength(0);
  });

  it('reads the account Sanctuary default', async () => {
    rows.value = { recall: true, default_mode: 'sanctuary' };
    expect((await loadMemoryConsent(M)).sanctuaryDefault).toBe(true);
  });

  it('caches within a turn and a change is seen at once after invalidation', async () => {
    rows.value = { recall: true, default_mode: 'continuity' };
    await loadMemoryConsent(M);
    await loadMemoryConsent(M);
    expect(calls).toHaveLength(1);
    rows.value = { recall: false, default_mode: 'continuity' };
    invalidateMemoryConsent(M);
    expect((await loadMemoryConsent(M)).recall).toBe(false);
  });
});

describe('resolveTurnSanctuary', () => {
  const base = { recall: true, collect: true, source: 'member' as const };
  it('device true is Sanctuary', () => expect(resolveTurnSanctuary(true, { ...base, sanctuaryDefault: false })).toBe(true));
  it('device false is honoured (server override is SANCTUARY-INIT-GATE-01, not decided here)', () =>
    expect(resolveTurnSanctuary(false, { ...base, sanctuaryDefault: true })).toBe(false));
  it('an undeclared posture takes the account default of Sanctuary', () =>
    expect(resolveTurnSanctuary(undefined, { ...base, sanctuaryDefault: true })).toBe(true));
  it('an undeclared posture with a Continuity default is not Sanctuary', () =>
    expect(resolveTurnSanctuary(undefined, { ...base, sanctuaryDefault: false })).toBe(false));
});
