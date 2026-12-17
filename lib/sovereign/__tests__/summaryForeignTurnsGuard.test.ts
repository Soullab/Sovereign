/**
 * No session summary is generated from another member's words (#1819 / R20).
 * The SQL semantics are witnessed against a real Postgres separately; these
 * tests pin the wiring and the fail-closed behavior.
 */
import fs from 'node:fs';
import path from 'node:path';

const mockQuery = jest.fn();
jest.mock('@/lib/db/postgres', () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));

import {
  STALE_SESSION_CANDIDATES_SQL,
  SUMMARY_JOB_REFUSED_SQL,
  summaryJobRefused,
} from '@/lib/sovereign/summaryForeignTurnsGuard';

const ROOT = path.resolve(__dirname, '../../..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

beforeEach(() => mockQuery.mockReset());

describe('stale-session sweeper candidates', () => {
  it('excludes any session holding a turn that is not the owner\'s', () => {
    expect(STALE_SESSION_CANDIDATES_SQL).toMatch(
      /AND NOT EXISTS \(\s*SELECT 1 FROM conversation_turns ft\s+WHERE ft\.session_id = ms\.id\s+AND ft\.user_id::text IS DISTINCT FROM ms\.member_id::text/
    );
    // Existing guards are kept.
    expect(STALE_SESSION_CANDIDATES_SQL).toMatch(/ms\.mode IS NULL OR ms\.mode = 'continuity'/);
    expect(STALE_SESSION_CANDIDATES_SQL).toMatch(/ms\.member_id IS NOT NULL/);
  });

  it('is the query the sweeper actually runs', () => {
    const src = read('scripts/sweep-stale-sessions.ts');
    expect(src).toMatch(/query<[\s\S]*?>\(\s*STALE_SESSION_CANDIDATES_SQL,/);
    expect(src).not.toMatch(/LEFT JOIN conversation_turns ct ON ct\.session_id = ms\.id/);
  });
});

describe('summary worker job guard', () => {
  it('refuses when the database reports foreign turns', async () => {
    mockQuery.mockResolvedValue({ rows: [{ refused: true }] });
    await expect(summaryJobRefused('s1', 'm1')).resolves.toBe(true);
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toBe(SUMMARY_JOB_REFUSED_SQL);
    expect(params).toEqual(['s1', 'm1']);
  });

  it('allows only an explicit false', async () => {
    mockQuery.mockResolvedValue({ rows: [{ refused: false }] });
    await expect(summaryJobRefused('s1', 'm1')).resolves.toBe(false);
  });

  it('fails closed on an empty or unreadable answer', async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    await expect(summaryJobRefused('s1', null)).resolves.toBe(true);
    mockQuery.mockResolvedValue({ rows: [{ refused: null }] });
    await expect(summaryJobRefused('s1', null)).resolves.toBe(true);
  });

  it('runs before anything is generated, stored or bridged, and ends the job', () => {
    const src = read('scripts/run-session-summary-worker.ts');
    const body = src.slice(src.indexOf('async function processJob'));
    const guard = body.indexOf('await summaryJobRefused(job.session_id, job.member_id)');
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(body.indexOf("SET status = 'closing'"));
    expect(guard).toBeLessThan(body.indexOf('generateSessionRemembrance('));
    expect(guard).toBeLessThan(body.indexOf('storeRemembrance('));
    expect(guard).toBeLessThan(body.indexOf('bridgeRemembranceToEpisodicMemory('));
    const refusal = body.slice(guard, body.indexOf("SET status = 'closing'"));
    expect(refusal).toMatch(/await markJobDone\(job\.id\);\s*return;/);
  });
});
