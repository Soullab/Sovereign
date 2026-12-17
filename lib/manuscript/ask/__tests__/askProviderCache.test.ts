/* Founder ruling 2026-12-15 ("Yes, skip caching"): askMaia caches only when the route declares an ordinary turn. */
const sent: Array<Record<string, unknown>> = [];
jest.mock('@/lib/writersStudio/meteredStructured', () => ({
  runStructured: jest.fn(async (r: Record<string, unknown>) => { sent.push(r); return { ok: false, refusal: 'unreachable' }; }),
}));
import { askMaia } from '../askReader';

const arrival = (sanctuary: boolean) => ({ kind: 'arrival', sanctuary } as never);
const history = [{ speaker: 'author' as const, body: 'a' }, { speaker: 'maia' as const, body: 'b' }];

describe('askMaia and the provider cache', () => {
  beforeEach(() => { sent.length = 0; });
  it('no declaration: no cache (fails safe)', async () => {
    await askMaia(arrival(false), history, 'q').catch(() => undefined);
    expect(sent[0]?.noCache).toBe(true);
  });
  it('Sanctuary: no cache, even if a caller wrongly says ordinary', async () => {
    await askMaia(arrival(true), history, 'q', { providerCache: true }).catch(() => undefined);
    expect(sent[0]?.noCache).toBe(true);
  });
  it('declared ordinary: the request opts in to the cache', async () => {
    await askMaia(arrival(false), history, 'q', { providerCache: true }).catch(() => undefined);
    expect(sent[0]?.noCache).toBeUndefined();
    expect(sent[0]?.providerCache).toBe(true);
  });
});
