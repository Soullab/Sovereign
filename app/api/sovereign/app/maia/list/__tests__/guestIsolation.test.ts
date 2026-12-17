/**
 * GUEST-ISO-01 — no party can read or continue another's conversation through the chat
 * routes by choosing a sessionId.
 *
 * Before: with no verified member, the live chat route keyed the caller by `session.id`,
 * which is whatever `sessionId` the request body named. Turns were written with that as
 * their owner and the next turn's history read bound `owner = session.id`, so anyone using
 * the same sessionId read and continued that conversation (and a member-shaped sessionId
 * reached member-keyed reads). The proxy refuses unauthenticated /api/sovereign requests in
 * production, so the handlers relied on the proxy alone.
 *
 * After: both handlers refuse a request with no verified member (401) before the caller's
 * sessionId touches any session row or safety check-in. Behind that, any guest naming would
 * use a server-minted per-request key (mintGuestKey), never the sessionId.
 *
 * Proof:
 *  1. The key: fresh on every call, prefixed, independent of caller input.
 *  2. Both real POST handlers, with identity resolving to nobody: 401, and no session row,
 *     session table or safety check-in is touched.
 *  3. Source pins on the guest naming behind the refusal (comments stripped).
 *
 * Negative control: GUEST_ISO_LIST_ROUTE / GUEST_ISO_MAIA_ROUTE point part 3 at other copies;
 * part 2 is controlled by running this file in a checkout of the pre-fix commit.
 */
import { readFileSync } from 'fs';
import { NextRequest } from 'next/server';
import { join } from 'path';

const mockEnsureSession = jest.fn(async (id?: string) => ({ id: id ?? 'x', turns: 0 }));
const mockInitSessionTable = jest.fn(async () => {});
const mockTakeCheckIn = jest.fn(() => false);
jest.mock('server-only', () => ({}));
jest.mock('@/lib/db/schemaGate', () => ({ ensureSchemaReady: async () => {} }));
jest.mock('@/lib/auth/getMemberFromRequest', () => ({
  getMemberIdFromRequest: async () => null,
  getMemberIdClaim: () => null,
}));
jest.mock('@/lib/sovereign/sessionManager', () => ({
  ...jest.requireActual('@/lib/sovereign/sessionManager'),
  ensureSession: (...a: unknown[]) => (mockEnsureSession as any)(...a),
  initializeSessionTable: (...a: unknown[]) => (mockInitSessionTable as any)(...a),
}));
jest.mock('@/lib/safety/crisisCheckIn', () => ({
  ...jest.requireActual('@/lib/safety/crisisCheckIn'),
  takeSafetyCheckIn: (...a: unknown[]) => (mockTakeCheckIn as any)(...a),
}));
jest.mock('@/lib/system/systemSettings', () => ({
  ...jest.requireActual('@/lib/system/systemSettings'),
  isMaintenanceEnabled: async () => ({ enabled: false, message: '' }),
}));
jest.mock('@/lib/db/postgres', () => ({ query: jest.fn(async () => ({ rows: [] })) }));

import { mintGuestKey, isGuestKey, GUEST_KEY_PREFIX } from '@/lib/auth/guestIdentity';

const SHARED_SID = 'sid_fictional_shared_browser';

beforeEach(() => {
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

describe('2 · both chat routes refuse a request with no verified member, before any session row', () => {
  // Executes the real POST handlers. Identity resolves to nobody; everything a handler
  // would touch with the caller's sessionId is a spy. Run against the pre-fix routes
  // (see GUEST_ISO_* below) the handlers carry on as a guest and these fail.
  const body = { sessionId: SHARED_SID, message: 'hello', userId: 'guest' };
  const request = (path: string) =>
    new NextRequest(`https://soullab.life${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    for (const f of [mockEnsureSession, mockInitSessionTable, mockTakeCheckIn]) f.mockClear();
  });

  it('live list route: 401, and the caller sessionId never reaches a session row or check-in', async () => {
    const { POST } = await import('../route');
    const res = await POST(request('/api/sovereign/app/maia/list'));
    expect(res.status).toBe(401);
    expect(mockEnsureSession).not.toHaveBeenCalled();
    expect(mockInitSessionTable).not.toHaveBeenCalled();
    expect(mockTakeCheckIn).not.toHaveBeenCalled();
  });

  it('dormant maia route: 401, and the caller sessionId never reaches a session row', async () => {
    const { POST } = await import('../../route');
    const res = await POST(request('/api/sovereign/app/maia'));
    expect(res.status).toBe(401);
    expect(mockEnsureSession).not.toHaveBeenCalled();
    expect(mockInitSessionTable).not.toHaveBeenCalled();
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
    // The server identity must be set in the SAME object literal as the meta spread,
    // after it: the next few lines, not any later occurrence in the file.
    const spread = s.indexOf('...withoutClientPromptAuthority(meta)');
    expect(spread).toBeGreaterThan(-1);
    const window = s.slice(spread, spread + 400);
    expect(window).toMatch(/userId:\s*effectiveUserId\s*,/);
    expect(window.indexOf('}')).toBe(-1);
  });

  it('dormant maia route: same rule', () => {
    const s = dormant();
    expect(s).toMatch(/const guestKey = mintGuestKey\(\);/);
    expect(s).not.toMatch(/guestKey\s*=\s*[^;]*session\.id/);
    expect(s).toMatch(/const identityRef: string = memberId \?\? guestKey;/);
    expect(s).toMatch(/userId:\s*identityRef/);
  });
});

describe('4 · session-keyed state is also member-bound (MEMBER-ISO-03)', () => {
  const list = () => source('GUEST_ISO_LIST_ROUTE', 'app/api/sovereign/app/maia/list/route.ts');
  const service = () => source('GUEST_ISO_SERVICE', 'lib/sovereign/maiaService.ts');

  it('safety check-in key joins the verified member to the session', () => {
    expect(list()).toMatch(
      /const crisisCheckInKey = acceptedSessionId \? `\$\{userId\}:\$\{acceptedSessionId\}` : '';/,
    );
  });

  it('a check-in marked for one member is invisible to another on the same session', async () => {
    const c = jest.requireActual('@/lib/safety/crisisCheckIn') as typeof import('@/lib/safety/crisisCheckIn');
    (c as any).__resetSafetyCheckIns?.();
    c.markSafetyCheckIn(`member-a:${SHARED_SID}`, 0);
    expect(c.takeSafetyCheckIn(`member-b:${SHARED_SID}`, 1)).toBe(false);
    expect(c.takeSafetyCheckIn(`member-a:${SHARED_SID}`, 1)).toBe(true);
  });

  it('elemental tracker state is keyed by member and session on every live path', () => {
    const s = service();
    expect(s).not.toMatch(/conversationElementalTracker\.processMessage\(\s*sessionId\s*,/);
    const keyed = s.match(/conversationElementalTracker\.processMessage\(\s*`\$\{effectiveUserId \?\? 'anon'\}:\$\{sessionId\}`/g) ?? [];
    expect(keyed.length).toBe(2);
  });
});
