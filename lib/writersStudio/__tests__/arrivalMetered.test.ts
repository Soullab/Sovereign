/**
 * The arrival door (Spark and New Work) is in the shadow meter. Only an Ordinary turn is counted, and the row carries
 * member, act, token counts and model, never the writer's words. With the meter off nothing is written.
 */
jest.mock('server-only', () => ({}), { virtual: true });

const query = jest.fn();
jest.mock('@/lib/db/postgres', () => ({ query: (...a: unknown[]) => query(...a) }));
jest.mock('@/lib/auth/getMemberFromRequest', () => ({ getMemberIdFromRequest: async () => 'member-1' }));
jest.mock('@/lib/writersStudio/betaAccessServer', () => ({
  writersStudioStanding: async () => ({ admitted: true }),
  admittedToStudio: () => true,
}));
// MAIA's reply: the real reader reports usage through the metered seam; this stand-in does the same, with no model call.
jest.mock('@/lib/manuscript/ask/askReader', () => ({
  askMaia: async () => {
    const { reportMaiaUsage } = jest.requireActual('@/lib/writersStudio/maiaMeter');
    reportMaiaUsage({ inputTokens: 1200, outputTokens: 80, model: 'stand-in-model' });
    return { ok: true, answer: 'A reply.', provenance: null };
  },
}));

import { POST as arrival } from '@/app/api/sovereign/writers-studio/arrival/route';
import { USAGE_INSERT_SQL } from '@/lib/writersStudio/maiaMeter';

const WORDS = 'A woman who keeps a lighthouse ledger nobody asked for.';
const post = (body: Record<string, unknown>) =>
  new Request('http://localhost/api/sovereign/writers-studio/arrival', {
    method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' },
  }) as never;
const flush = () => new Promise((r) => setTimeout(r, 0));
const usageRows = () => query.mock.calls.filter((c) => c[0] === USAGE_INSERT_SQL);

beforeEach(() => {
  query.mockReset();
  query.mockResolvedValue({ rows: [] });
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { delete process.env.WS_MAIA_METER_MODE; });

describe('arrival in the shadow meter', () => {
  it('an Ordinary turn is counted once, as arrival, with no words in the row', async () => {
    process.env.WS_MAIA_METER_MODE = 'shadow';
    const res = await arrival(post({ answer: WORDS, history: [], sanctuary: false }));
    await flush();
    expect(res.status).toBe(200);
    expect(usageRows()).toHaveLength(1);
    expect(usageRows()[0][1]).toEqual(['member-1', 'arrival', 1200, 80, 'stand-in-model']);
    expect(JSON.stringify(usageRows())).not.toContain('lighthouse');
  });

  it('a Sanctuary turn is answered the same and counted nowhere', async () => {
    process.env.WS_MAIA_METER_MODE = 'shadow';
    const res = await arrival(post({ answer: WORDS, history: [], sanctuary: true }));
    await flush();
    expect(res.status).toBe(200);
    expect(usageRows()).toHaveLength(0);
  });

  it('an undeclared turn is treated as Sanctuary and counted nowhere', async () => {
    process.env.WS_MAIA_METER_MODE = 'shadow';
    await arrival(post({ answer: WORDS, history: [] }));
    await flush();
    expect(usageRows()).toHaveLength(0);
  });

  it('with the meter off, nothing is written and the reply is unchanged', async () => {
    const res = await arrival(post({ answer: WORDS, history: [], sanctuary: false }));
    await flush();
    expect(await res.json()).toEqual({ reply: 'A reply.' });
    expect(usageRows()).toHaveLength(0);
  });
});
