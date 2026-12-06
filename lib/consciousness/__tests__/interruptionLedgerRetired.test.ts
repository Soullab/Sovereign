/**
 * LM-03b (founder ruling, 2026-11-29) — the interruption ledger is RETIRED.
 *
 * Its write path had been dead since 2b115dfb7 (2026-07-17): logAgentRun() was called
 * without a TurnPosture, so the Sanctuary store boundary refused every write. E1 is the
 * single owner of "the member is correcting MAIA" (LM-02), so the ledger is removed
 * rather than repaired.
 *
 * Proves: the ledger module is gone and nothing in the MAIA list route can compute or
 * persist ledger rows again. Does NOT touch, or prove anything about, the legacy
 * agent_runs rows the ledger wrote between 2026-07-06 and 2026-07-16.
 */
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

const ROOT = process.cwd();
const ROUTE = join(ROOT, 'app/api/sovereign/app/maia/list/route.ts');

describe('interruption ledger retired (LM-03b)', () => {
  const src = readFileSync(ROUTE, 'utf8');

  it('the ledger module no longer exists', () => {
    expect(existsSync(join(ROOT, 'lib/consciousness/interruptionLedger.ts'))).toBe(false);
    expect(existsSync(join(ROOT, 'scripts/repro/interruption-ledger-check.ts'))).toBe(false);
  });

  it('the MAIA list route neither imports nor computes the ledger', () => {
    expect(src).not.toMatch(/interruptionLedger/);
    expect(src).not.toMatch(/computeInterruptionMetadata/);
  });

  it('the route writes no interruption-ledger rows and reads no ledger flag', () => {
    expect(src).not.toMatch(/['"]interruption-ledger['"]/);
    expect(src).not.toMatch(/INTERRUPTION_LEDGER/);
  });
});
