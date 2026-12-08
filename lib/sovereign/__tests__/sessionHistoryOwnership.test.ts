/**
 * #1819 Finding C — conversation history is bound to its verified owner.
 *
 * A browser session id is not a member identity. The history MAIA reads for a turn must contain
 * only turns the verified member (or server-issued guest key) wrote in that session, and the read
 * must fail closed when no owner is established.
 *
 * Proof, in two parts:
 *  1. Behaviour of the shared read (database mocked): the query always binds both the session and
 *     the owner; no owner → no query, empty history.
 *  2. Both conversation paths pass the verified owner: the Between route and maiaService
 *     (source located with comments stripped, as in the F10 pins).
 * The fictional-member database scenarios are recorded in the #1819 evidence.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const mockQuery = jest.fn();
jest.mock('@/lib/db/postgres', () => ({ query: (...args: unknown[]) => mockQuery(...args) }));
jest.mock('@/lib/memory/stores/TurnsStore', () => ({ TurnsStore: {} }));

const SID = 'sid_fictional_shared_browser';
const A = '00000000-0000-4000-8000-00000000000a';

beforeEach(() => {
  mockQuery.mockReset();
  mockQuery.mockResolvedValue({ rows: [] });
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

async function load() {
  return import('../sessionManager');
}

describe('the shared history read binds session AND owner', () => {
  it.each([
    ['getSessionContinuityWindow', (m: any) => m.getSessionContinuityWindow(SID, 10, A)],
    ['getConversationHistory', (m: any) => m.getConversationHistory(SID, 20, A)],
  ])('%s filters by the owner', async (_name, call) => {
    const m = await load();
    await call(m);
    expect(mockQuery).toHaveBeenCalledTimes(1);
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toMatch(/WHERE\s+session_id\s*=\s*\$1\s+AND\s+user_id\s*=\s*\$2/);
    expect(params).toEqual([SID, A]);
  });

  it('returns only the rows the database returns for that owner, paired as before', async () => {
    mockQuery.mockResolvedValue({
      rows: [
        { role: 'user', content: 'A asks', created_at: '2026-12-07T10:00:00Z', exchange_id: 'x1' },
        { role: 'assistant', content: 'reply to A', created_at: '2026-12-07T10:00:01Z', exchange_id: 'x1' },
      ],
    });
    const m = await load();
    const w = await m.getSessionContinuityWindow(SID, 10, A);
    expect(w.exchanges).toHaveLength(1);
    expect(w.durableCompletedExchanges).toBe(1);
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['empty', ''],
    ['blank', '   '],
  ])('fails closed with a %s owner: no query, no history', async (_label, owner) => {
    const m = await load();
    const w = await m.getSessionContinuityWindow(SID, 10, owner as any);
    expect(w).toEqual({ exchanges: [], durableCompletedExchanges: 0, allExchanges: [] });
    expect(await m.getConversationHistory(SID, 20, owner as any)).toEqual([]);
    expect(mockQuery).not.toHaveBeenCalled();
  });
});

describe('both conversation paths pass the verified owner', () => {
  const strip = (t: string) =>
    t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');
  const ROOT = join(__dirname, '..', '..', '..');
  const read = (p: string) => strip(readFileSync(join(ROOT, p), 'utf8'));

  it('Between route: reads history for the server-derived effectiveUserId', () => {
    const src = read('app/api/between/chat/route.ts');
    const calls = src.match(/getConversationHistory\([^)]*\)/g) ?? [];
    expect(calls).toEqual(['getConversationHistory(safeSessionId, 20, effectiveUserId)']);
    // effectiveUserId is the verified session member, or anon:<server session id> — never the body
    // in production.
    expect(src).toMatch(/effectiveUserId = authUserId;/);
    expect(src).toMatch(/const TRUST_BODY_ID =\s*process\.env\.MAIA_DEV_TRUST_BODY_ID === '1' && !IS_PROD;/);
  });

  it('maiaService: reads history for meta.userId', () => {
    const src = read('lib/sovereign/maiaService.ts');
    const calls = src.match(/getSessionContinuityWindow\([^;]*\);/g) ?? [];
    expect(calls).toEqual(['getSessionContinuityWindow(sessionId, 10, (meta as any)?.userId ?? null);']);
  });

  it('no other application code reads session history without an owner', () => {
    const { execSync } = require('child_process');
    const out: string = execSync(
      `grep -rlE "getSessionContinuityWindow\\(|getConversationHistory\\(" app lib --include='*.ts' || true`,
      { cwd: ROOT, encoding: 'utf8' }
    );
    const files = out
      .split('\n')
      .filter(Boolean)
      .filter((f) => !/__tests__|\.test\./.test(f))
      .filter((f) => {
        const s = strip(readFileSync(join(ROOT, f), 'utf8'));
        return /\b(getSessionContinuityWindow|getConversationHistory)\(\s*[a-zA-Z_.]+\s*(,\s*\d+\s*)?\)/.test(s) &&
          /from ['"]@\/lib\/sovereign\/sessionManager['"]|from ['"]\.\/sessionManager['"]/.test(s);
      });
    expect(files).toEqual([]);
  });
});
