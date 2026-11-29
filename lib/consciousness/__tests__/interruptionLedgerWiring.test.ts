/**
 * LM-03 (founder gate, 2026-11-29) — the interruption ledger is opt-in and writes no
 * member identifier. Source-level falsifier for the only wiring site.
 *
 * Proves: the ledger block runs only when INTERRUPTION_LEDGER_ENABLED === '1', and its
 * agent_runs write carries no userId. Does NOT prove anything about rows already written
 * before this change, or about the deployed environment's setting.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const ROUTE = join(process.cwd(), 'app/api/sovereign/app/maia/list/route.ts');

function ledgerBlock(src: string): string {
  const start = src.indexOf('// 📓 INTERRUPTION LEDGER');
  const end = src.indexOf("originRoute: '/api/sovereign/app/maia/list'", start);
  if (start < 0 || end < 0) throw new Error('interruption-ledger wiring not found — re-audit');
  return src.slice(start, end);
}

describe('interruption ledger wiring (LM-03)', () => {
  const block = ledgerBlock(readFileSync(ROUTE, 'utf8'));

  it('is opt-in: runs only when INTERRUPTION_LEDGER_ENABLED is exactly "1"', () => {
    expect(block).toMatch(/process\.env\.INTERRUPTION_LEDGER_ENABLED\s*===\s*'1'/);
    expect(block).not.toMatch(/INTERRUPTION_LEDGER_ENABLED\s*!==/);
  });

  it('refuses Sanctuary turns before computing anything', () => {
    expect(block).toMatch(/if\s*\(\s*!isSanctuary\s*&&/);
  });

  it('writes no member identifier to agent_runs', () => {
    const write = block.slice(block.indexOf('logAgentRun('));
    expect(write).not.toMatch(/\buserId\s*:/);
    expect(write).not.toMatch(/effectiveUserId|memberId/);
  });
});
