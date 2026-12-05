/**
 * Import-graph guard for the Team Library (WU-1, Soullab/Sovereign#2422).
 *
 * Walks every module reachable from the Team Library code (lib/teamLibrary and its admin
 * routes) through local imports, and fails if any of them pulls in a cloud AI client,
 * Supabase, the legacy OpenAI-backed ingestion, Bardic memory, or the global Library.
 * Organizational documents must not reach those paths, directly or transitively.
 */
import { describe, expect, it } from '@jest/globals';
import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../../..');
const ENTRY_DIRS = ['lib/teamLibrary', 'app/api/admin/team-library', 'scripts/team-library'];

const FORBIDDEN: Array<[RegExp, string]> = [
  [/^openai(\/|$)/, 'OpenAI SDK'],
  [/^@anthropic-ai\//, 'cloud AI SDK (embeddings and extraction are local only)'],
  [/^@supabase\//, 'Supabase'],
  [/^@google\/generative-ai/, 'cloud AI SDK'],
  [/(^|\/)lib\/ai\/kimiClient$/, 'Moonshot / Kimi client'],
  [/(^|\/)lib\/services\/FileIngestionService$/, 'legacy OpenAI-backed ingestion'],
  [/(^|\/)lib\/memory\/bardic\//, 'Bardic member memory'],
  [/(^|\/)lib\/library\//, 'global Library (Class A HOLD, #1972)'],
];

function walkDir(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === '__tests__' ? [] : walkDir(full);
    return /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

function resolveLocal(fromFile: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith('@/')) base = path.join(ROOT, spec.slice(2));
  else if (spec.startsWith('.')) base = path.resolve(path.dirname(fromFile), spec);
  else return null;
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, path.join(base, 'index.ts'), path.join(base, 'index.js')]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

const IMPORT_RE = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|require\(\s*['"]([^'"]+)['"]\s*\)|^\s*import\s*['"]([^'"]+)['"]/gm;

describe('Team Library import graph', () => {
  it('reaches no cloud AI, Supabase, member memory or global Library module', () => {
    const queue = ENTRY_DIRS.flatMap((d) => walkDir(path.join(ROOT, d)));
    const seen = new Set<string>();
    const violations: string[] = [];

    while (queue.length) {
      const file = queue.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      const source = readFileSync(file, 'utf8');
      for (const m of source.matchAll(IMPORT_RE)) {
        const spec = m[1] || m[2] || m[3] || m[4];
        const resolved = resolveLocal(file, spec);
        const name = resolved ? path.relative(ROOT, resolved).replace(/\.(ts|tsx|js)$/, '').replace(/\/index$/, '') : spec;
        for (const [re, why] of FORBIDDEN) {
          if (re.test(name)) violations.push(`${path.relative(ROOT, file)} → ${spec} (${why})`);
        }
        if (resolved) queue.push(resolved);
      }
    }

    expect(seen.size).toBeGreaterThan(5);
    expect(violations).toEqual([]);
  });
});
