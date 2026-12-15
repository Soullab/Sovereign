/* Founder ruling 2026-12-15 ("Yes, skip caching"): inside a metered route, a turn not ruled out as Sanctuary sends no cache marker. */
const seen: Array<Record<string, unknown>> = [];
jest.mock('@/lib/ai/structured/router', () => ({ runStructured: jest.fn(async (r: Record<string, unknown>) => { seen.push(r); return { ok: false, refusal: 'x' }; }) }));
const mockNotRuledOut = jest.fn(() => false);
jest.mock('../maiaMeter', () => ({ reportMaiaUsage: jest.fn(), maiaMeterSanctuaryNotRuledOut: () => mockNotRuledOut() }));
import { runStructured } from '../meteredStructured';

const req = { model: 'm', maxTokens: 1, system: 's', cacheBreaks: [1], messages: [{ role: 'user', content: 'q' }] } as never;

describe('the metered path', () => {
  beforeEach(() => { seen.length = 0; });
  it('passes a non-Sanctuary request through unchanged', async () => {
    mockNotRuledOut.mockReturnValue(false);
    await runStructured(req);
    expect(seen[0]).toBe(req);
  });
  it('marks a request noCache when the route has not ruled out Sanctuary', async () => {
    mockNotRuledOut.mockReturnValue(true);
    await runStructured(req);
    expect(seen[0].noCache).toBe(true);
  });
  it('keeps a caller’s own noCache', async () => {
    mockNotRuledOut.mockReturnValue(false);
    await runStructured({ ...(req as object), noCache: true } as never);
    expect(seen[0].noCache).toBe(true);
  });
});
