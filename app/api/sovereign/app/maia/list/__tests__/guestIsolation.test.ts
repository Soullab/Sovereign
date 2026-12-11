/**
 * GUEST-ISO-01 — a guest can never read or continue another guest's conversation.
 *
 * Before: the live chat route keyed a guest by `session.id`, which is whatever `sessionId`
 * the request body named. Turns were written with that as their owner, and the history
 * read for the next turn bound `owner = meta.userId = session.id`. Anyone who knew or chose
 * the same sessionId (a second guest on the same browser, or a caller who learned the id)
 * read that history and continued the conversation.
 *
 * After: a guest is named only by `mintGuestKey()`, a server-minted per-request key.
 *
 * Proof, in three parts:
 *  1. The key: fresh on every call, prefixed, independent of any caller input.
 *  2. The store lane end to end (database mocked as an in-memory table): with the old keying
 *     (owner = sessionId) a second guest on the same sessionId reads the first guest's turns;
 *     with minted keys it reads nothing.
 *  3. Both chat routes name guests only through mintGuestKey, never through the session id,
 *     and keep durable guest writes off (comments stripped). The list route is the live one.
 *
 * Negative control: GUEST_ISO_LIST_ROUTE / GUEST_ISO_MAIA_ROUTE point part 3 at another copy
 * of a route file; run against the pre-fix routes it fails.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

type Row = { session_id: string; user_id: string; role: 'user' | 'assistant'; content: string; created_at: string; exchange_id: string | null };
const table: Row[] = [];
let clock = 0;

const mockQuery = jest.fn(async (sql: string, params: unknown[] = []) => {
  if (/FROM conversation_turns/.test(sql)) {
    const [sessionId, owner] = params as [string, string];
    return { rows: table.filter((r) => r.session_id === sessionId && r.user_id === owner) };
  }
  return { rows: [] };
});
jest.mock('@/lib/db/postgres', () => ({ query: (...args: unknown[]) => (mockQuery as any)(...args) }));
jest.mock('@/lib/memory/stores/TurnsStore', () => ({
  TurnsStore: {
    addExchange: async (_posture: unknown, userId: string, sessionId: string, u: string, a: string, exchangeId?: string) => {
      const at = () => new Date(Date.UTC(2026, 0, 1, 0, 0, clock++)).toISOString();
      table.push({ session_id: sessionId, user_id: userId, role: 'user', content: u, created_at: at(), exchange_id: exchangeId ?? null });
      table.push({ session_id: sessionId, user_id: userId, role: 'assistant', content: a, created_at: at(), exchange_id: exchangeId ?? null });
    },
  },
}));

import { mintGuestKey, isGuestKey, GUEST_KEY_PREFIX } from '@/lib/auth/guestIdentity';

const SHARED_SID = 'sid_fictional_shared_browser';
const FIRST_GUEST_WORDS = 'fictional first guest: something private';

beforeEach(() => {
  table.length = 0;
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('1 · the guest key', () => {
  it('is fresh on every call, prefixed, and never a member-shaped id', () => {
    const keys = new Set(Array.from({ length: 50 }, () => mintGuestKey()));
    expect(keys.size).toBe(50);
    for (const k of keys) {
      expect(k.startsWith(GUEST_KEY_PREFIX)).toBe(true);
      expect(isGuestKey(k)).toBe(true);
      expect(k).not.toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-/);
    }
  });
});

describe('2 · the store lane: a second guest on the same sessionId', () => {
  async function scenario(firstKey: string, secondKey: string) {
    const sm = await import('@/lib/sovereign/sessionManager');
    await sm.addConversationExchange(SHARED_SID, FIRST_GUEST_WORDS, 'reply', { userId: firstKey, exchangeId: 'x1' });
    const window = await sm.getSessionContinuityWindow(SHARED_SID, 10, secondKey);
    return window.exchanges.map((e) => e.userMessage);
  }

  it('CONTROL — old keying (owner = sessionId): the second guest reads the first guest', async () => {
    expect(await scenario(SHARED_SID, SHARED_SID)).toEqual([FIRST_GUEST_WORDS]);
  });

  it('minted keys: the second guest reads nothing', async () => {
    expect(await scenario(mintGuestKey(), mintGuestKey())).toEqual([]);
  });
});

function source(envName: string, rel: string): string {
  const path = process.env[envName] || join(process.cwd(), rel);
  return readFileSync(path, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

describe('3 · both chat routes name guests only by a minted key', () => {
  const list = () => source('GUEST_ISO_LIST_ROUTE', 'app/api/sovereign/app/maia/list/route.ts');
  const dormant = () => source('GUEST_ISO_MAIA_ROUTE', 'app/api/sovereign/app/maia/route.ts');

  it('live list route: the guest identity is mintGuestKey(), not the session id', () => {
    const s = list();
    expect(s).toMatch(/const guestKey = mintGuestKey\(\);/);
    expect(s).toMatch(/const effectiveUserId = isRecognizedUser \? userId : guestKey;/);
    expect(s).not.toMatch(/effectiveUserId\s*=\s*[^;]*\bsession\.id\b/);
    expect(s).not.toMatch(/effectiveUserId\s*=\s*[^;]*\bsessionId\b/);
  });

  it('live list route: no cognitive-profile read keyed by the caller sessionId', () => {
    const s = list();
    expect(s).not.toMatch(/getCognitiveProfile\([^)]*sessionId/);
    expect(s).not.toMatch(/getCognitiveProfile\([^)]*session\.id/);
  });

  it('live list route: durable essence and memory writeback are member-only', () => {
    const s = list();
    expect(s).toMatch(/if \(isRecognizedUser && effectiveUserId && !isSanctuary && orchestratorResult\.text\)/);
    expect(s).toMatch(/if \(isRecognizedUser && effectiveUserId && !isSanctuary && sovereignText\)/);
    expect(s).toMatch(/memberId: isRecognizedUser \? effectiveUserId : null/);
  });

  it('live list route: the server identity overrides client meta in the orchestrator call', () => {
    const s = list();
    const spread = s.indexOf('...withoutClientPromptAuthority(meta)');
    const set = s.indexOf('userId: effectiveUserId,', spread);
    expect(spread).toBeGreaterThan(-1);
    expect(set).toBeGreaterThan(spread);
  });

  it('dormant maia route: same rule', () => {
    const s = dormant();
    expect(s).toMatch(/const guestKey = mintGuestKey\(\);/);
    expect(s).not.toMatch(/guestKey\s*=\s*[^;]*session\.id/);
  });
});
