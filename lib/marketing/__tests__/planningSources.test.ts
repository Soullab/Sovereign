/**
 * One list of marketing planning sources keeps those rows off every founder task surface
 * (#2422, workspace review Q3). Each entry must match its state module's own constant, and every
 * founder read of ops_tasks must apply the exclusion.
 */
import { describe, it, expect } from '@jest/globals';
import { readFileSync } from 'fs';
import { join } from 'path';
import { MARKETING_PLANNING_SOURCES, notMarketingPlanning } from '@/lib/marketing/planningSources';

function sourceConstant(file: string, name: string): string {
  const text = readFileSync(join(process.cwd(), file), 'utf8');
  const m = text.match(new RegExp(`export const ${name} = '([^']+)'`));
  if (!m) throw new Error(`${name} not found in ${file}`);
  return m[1];
}

describe('marketing planning sources', () => {
  it('matches each state module source constant, and nothing else', () => {
    const fromModules = [
      sourceConstant('lib/marketing/roadmapState.ts', 'ROADMAP_STATE_SOURCE'),
      sourceConstant('lib/marketing/incomeModelState.ts', 'INCOME_MODEL_SOURCE'),
      sourceConstant('lib/marketing/teamRolesState.ts', 'TEAM_ROLES_SOURCE'),
      sourceConstant('lib/marketing/teamOrientationState.ts', 'ORIENTATION_SOURCE'),
      sourceConstant('lib/marketing/writersGrowthState.ts', 'GROWTH_STATE_SOURCE'),
    ];
    expect([...MARKETING_PLANNING_SOURCES].sort()).toEqual(fromModules.sort());
  });

  it('builds the exclusion for a plain or aliased table', () => {
    const plain = notMarketingPlanning();
    expect(plain.startsWith("COALESCE(metadata->>'source', '') NOT IN (")).toBe(true);
    for (const s of MARKETING_PLANNING_SOURCES) expect(plain).toContain(`'${s}'`);
    expect(notMarketingPlanning('t').startsWith("COALESCE(t.metadata->>'source', '')")).toBe(true);
  });

  it('is applied by every founder read of ops_tasks that lists or counts tasks', () => {
    const files = ['app/api/founder/today/route.ts', 'app/api/founder/signals/route.ts', 'lib/founder/queries.ts'];
    for (const f of files) {
      const text = readFileSync(join(process.cwd(), f), 'utf8');
      const reads = text.split('FROM ops_tasks').length - 1;
      const byId = (text.match(/FROM ops_tasks WHERE id = \$1/g) ?? []).length;
      const listReads = f === 'lib/founder/queries.ts' ? reads - byId : reads;
      const guarded = (text.match(/notMarketingPlanning\(\)/g) ?? []).length;
      expect({ f, guarded: guarded >= listReads }).toEqual({ f, guarded: true });
    }
  });
});
