/**
 * #1819: knowledge retrieval on the between conversation path follows the governed rule.
 *
 * The canonical MAIA route retrieves only through the governed broker, behind the
 * AIN_KNOWLEDGE_GATE_ENABLED switch, never on a Sanctuary turn, and without a userId (so no
 * retrieval analytics row holding the member's words is written). The orchestrator must
 * follow the same rule. Source pins: comments stripped, the call site located, and the
 * enclosing guard checked.
 */
import fs from 'fs';
import path from 'path';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const strip = (s: string) =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

const ORCH = 'lib/consciousness/maiaOrchestrator.ts';

describe('maiaOrchestrator knowledge retrieval', () => {
  const src = strip(read(ORCH));

  it('does not import the ungoverned retrieval service', () => {
    expect(src).not.toMatch(/from '@\/lib\/ain\/knowledge\/RetrievalService'/);
    expect(src).not.toMatch(/\bretrieveForMode\s*\(/);
    expect(src).not.toMatch(/\bretrieveKnowledge\s*\(/);
  });

  it('retrieves only through the governed broker, exactly once', () => {
    const calls = src.match(/\bretrieveGovernedKnowledge\s*\(/g) ?? [];
    expect(calls).toHaveLength(1);
  });

  it('guards the governed call with the knowledge-gate flag and the Sanctuary refusal', () => {
    const at = src.indexOf('retrieveGovernedKnowledge(message)');
    expect(at).toBeGreaterThan(0);
    // Nearest enclosing `if (` before the call.
    const before = src.slice(0, at);
    const ifAt = before.lastIndexOf('if (');
    const cond = before.slice(ifAt, before.indexOf('{', ifAt));
    expect(cond).toMatch(/process\.env\.AIN_KNOWLEDGE_GATE_ENABLED === '1'/);
    expect(cond).toMatch(/!isSanctuary/);
    // The Sanctuary predicate is resolved before the guard.
    const sanctAt = src.indexOf('const isSanctuary =');
    expect(sanctAt).toBeGreaterThan(0);
    expect(sanctAt).toBeLessThan(ifAt);
  });

  it('passes nothing but the message to the governed broker (no userId)', () => {
    expect(src).toMatch(/retrieveGovernedKnowledge\(message\)/);
  });

  it('never logs the member message on the knowledge path', () => {
    const start = src.indexOf('let governedHits');
    const end = src.indexOf('getMaiaResponse(', start);
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    const block = src.slice(start, end);
    expect(block).not.toMatch(/console\.\w+\([^;]*\bmessage\b/);
  });
});

describe('ungoverned retrieval callers', () => {
  // Every remaining caller of the ungoverned service, outside its own module and tests.
  // The governed broker passes no userId; the admin-only knowledge route is fenced at the edge.
  const ALLOWED = new Set([
    'lib/ain/knowledge/GovernedRetrievalService.ts',
    'app/api/ain/knowledge/route.ts',
  ]);

  const walk = (dir: string, acc: string[] = []) => {
    for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === '__tests__' || e.name.startsWith('.')) continue;
      const rel = path.join(dir, e.name);
      if (e.isDirectory()) walk(rel, acc);
      else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) acc.push(rel);
    }
    return acc;
  };

  it('no conversation path calls retrieveForMode or retrieveKnowledge', () => {
    const offenders = [...walk('lib'), ...walk('app')]
      .filter((f) => f !== 'lib/ain/knowledge/RetrievalService.ts' && !ALLOWED.has(f))
      .filter((f) => /\b(retrieveForMode|retrieveKnowledge)\s*\(/.test(strip(read(f))))
      .filter((f) => /from ['"][^'"]*ain\/knowledge\/RetrievalService['"]/.test(read(f)));
    expect(offenders).toEqual([]);
  });
});
