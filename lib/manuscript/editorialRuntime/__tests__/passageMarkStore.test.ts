/**
 * Writing the place mark at open (design step 2). ⛔ It may never refuse, disturb, or leak text from an opening.
 */
import { recordPassageMarkAtOpen } from '../passageMarkStore';
import { digestOfBody } from '@/lib/manuscript/passageMark';

const P = 'The harbour woke slowly,';
const body = `Morning came. ${P} and the salt caught the light.`;
const input = { chainId: 'c1', memberId: 'm1', draftId: 'd1', sectionId: 's1', body, passage: P };
function tx(fail?: { code?: string }) {
  const calls: { sql: string; params?: unknown[] }[] = [];
  return { calls, query: jest.fn(async (sql: string, params?: unknown[]) => {
    calls.push({ sql, params });
    if (fail && sql.includes('INSERT INTO')) throw Object.assign(new Error(`relation does not exist: ${P}`), fail);
    return { rows: [] };
  }) };
}
let warn: jest.SpyInstance;
beforeEach(() => { warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined); });
afterEach(() => warn.mockRestore());

it('writes numbers and a digest inside its own savepoint, and no text', async () => {
  const t = tx();
  expect(await recordPassageMarkAtOpen(t as never, input)).toBe('recorded');
  expect(t.calls.map((c) => c.sql.split(' ').slice(0, 2).join(' '))).toEqual(['SAVEPOINT passage_mark_open', 'INSERT INTO', 'RELEASE SAVEPOINT']);
  const params = t.calls[1]!.params!;
  expect(params).toEqual(['c1', 'm1', 'd1', 's1', body.indexOf(P), P.length, digestOfBody(body)]);
  expect(JSON.stringify(params)).not.toContain('harbour');
});

it.each([
  ['the table does not exist (migration not applied)', { code: '42P01' }],
  ['a constraint refuses it', { code: '23514' }],
  ['an error with no code', {}],
])('⛔ %s: rolled back to the savepoint, the opening is not disturbed, and nothing throws', async (_n, fail) => {
  const t = tx(fail);
  await expect(recordPassageMarkAtOpen(t as never, input)).resolves.toBe('skipped');
  expect(t.calls.map((c) => c.sql)).toEqual(['SAVEPOINT passage_mark_open', expect.stringContaining('INSERT INTO'), 'ROLLBACK TO SAVEPOINT passage_mark_open']);
});

it('⛔ the log carries the error code only, never the passage or any text', async () => {
  await recordPassageMarkAtOpen(tx({ code: '42P01' }) as never, input);
  const logged = warn.mock.calls.flat().join(' ');
  expect(logged).toContain('42P01');
  expect(logged).not.toContain('harbour');
});

it.each([['the passage is not in the body', 'Not here.'], ['the passage is there twice', `${P} ${P}`]])('%s: nothing is written at all', async (_n, b) => {
  const t = tx();
  expect(await recordPassageMarkAtOpen(t as never, { ...input, body: b })).toBe('skipped');
  expect(t.query).not.toHaveBeenCalled();
});

it('a whole-section conversation is marked as the whole body', async () => {
  const t = tx();
  await recordPassageMarkAtOpen(t as never, { ...input, passage: body });
  expect(t.calls[1]!.params!.slice(4, 6)).toEqual([0, body.length]);
});
