/** The receipt an Ordinary exchange needs before it can be kept with its Work. Fictional text. */
import { OPENING_RECEIPT_TTL_MS, issueOpeningReceipt, readOpeningReceipt } from '../openingReceipt';

const at = { memberId: 'm1', openingId: 'o1', seq: 1, previous: 'before', words: 'A fictional lamp.', reply: 'What does it want?',
  history: [{ speaker: 'author', body: 'First.' }, { speaker: 'maia', body: 'Reply.' }] };
const T = 1_800_000_000_000;
const was = process.env.JWT_SECRET;
beforeEach(() => { process.env.JWT_SECRET = 'fictional-test-secret-'.repeat(3); });
afterAll(() => { if (was === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = was; });
const issue = () => issueOpeningReceipt({ ...at, provenance: { model: 'stand-in' } }, T)!;

it('reads back in its own place until it expires', () => {
  expect(readOpeningReceipt(issue(), at, T + OPENING_RECEIPT_TTL_MS - 1)).toEqual({ provenance: { model: 'stand-in' } });
  expect(readOpeningReceipt(issue(), at, T + OPENING_RECEIPT_TTL_MS)).toBeNull();
});
it.each([
  ['member', { memberId: 'm2' }], ['opening', { openingId: 'o2' }], ['place', { seq: 2 }], ['previous', { previous: 'other' }],
  ['no previous', { previous: null }], ['words', { words: 'Another lamp.' }], ['reply', { reply: 'Other.' }],
  ['history', { history: [{ speaker: 'author', body: 'A fictional secret.' }] }], ['empty history', { history: [] }],
])('refuses another %s', (_why, change) => { expect(readOpeningReceipt(issue(), { ...at, ...change }, T)).toBeNull(); });
it('refuses a changed byte, another secret, and rubbish', () => {
  const r = issue();
  expect(readOpeningReceipt((r[0] === 'A' ? 'B' : 'A') + r.slice(1), at, T)).toBeNull();
  for (const bad of ['', 'x', 'x'.repeat(5000)]) expect(readOpeningReceipt(bad, at, T)).toBeNull();
  process.env.JWT_SECRET = 'another-fictional-secret-'.repeat(3);
  expect(readOpeningReceipt(r, at, T)).toBeNull();
});
it('no usable secret: none is issued and none is accepted', () => {
  const r = issue();
  for (const s of ['short', '']) {
    process.env.JWT_SECRET = s;
    expect(issueOpeningReceipt({ ...at, provenance: {} }, T)).toBeNull();
    expect(readOpeningReceipt(r, at, T)).toBeNull();
  }
});
it('does not show the browser what is inside', () => {
  expect(Buffer.from(issue(), 'base64url').toString('latin1')).not.toMatch(/stand-in|lamp|m1/);
});
