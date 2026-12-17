/**
 * M-R15 · the harness imports nothing it should not reach. An ALLOWLIST, not a denylist:
 * outside its own files the harness may import exactly one module, the pure Encounter
 * consent law, and that module must itself import nothing. So no network, database, file
 * system, model or provider SDK, memory, Library, Team Library, Session Room IO or council
 * facilitation can be reached, directly or transitively. The scan is recursive (any future
 * subfolder is covered) and is itself mutation-checked below.
 */
import { describe, expect, it } from '@jest/globals';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs';
import os from 'os';
import path from 'path';

const ROOT = path.resolve(__dirname, '../../..');
const DIR = path.join(ROOT, 'lib/teamMeeting');
const ALLOWED_EXTERNAL = new Set(['@/lib/encounters/consentDecision']);
const IMPORT_RE = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|require\(\s*['"]([^'"]+)['"]\s*\)|^\s*import\s*['"]([^'"]+)['"]/gm;
const AMBIENT_IO = /\bfetch\(|process\.env|\bsetTimeout\(|\bsetInterval\(|XMLHttpRequest|WebSocket|\beval\(|new Function\(/;

function specs(file: string): string[] {
  return [...readFileSync(file, 'utf8').matchAll(IMPORT_RE)].map((m) => m[1] || m[2] || m[3] || m[4]);
}

/** Every .ts/.tsx/.js file under dir, recursively, skipping test folders. */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === '__tests__' ? [] : sourceFiles(full);
    return /\.(tsx?|jsx?|mjs|cjs)$/.test(name) ? [full] : [];
  });
}

/** Every import outside the allowlist, and every ambient IO use, under dir. */
export function scanViolations(dir: string): string[] {
  const out: string[] = [];
  for (const file of sourceFiles(dir)) {
    const rel = path.relative(dir, file);
    for (const spec of specs(file)) {
      const local = spec.startsWith('./') && !spec.includes('..');
      if (!local && !ALLOWED_EXTERNAL.has(spec)) out.push(`${rel} → ${spec}`);
    }
    if (AMBIENT_IO.test(readFileSync(file, 'utf8'))) out.push(`${rel} → ambient IO`);
  }
  return out;
}

describe('M-R15 · import allowlist', () => {
  it('lets the harness import only its own files and the pure consent law, with no ambient IO', () => {
    expect(sourceFiles(DIR).length).toBeGreaterThanOrEqual(9);
    expect(scanViolations(DIR)).toEqual([]);
  });

  it('relies on a consent law that itself imports nothing', () => {
    expect(specs(path.join(ROOT, 'lib/encounters/consentDecision.ts'))).toEqual([]);
  });

  it('catches a planted violation (mutation check of the guard itself)', () => {
    // Built at runtime so this test file itself carries no provider-SDK import string.
    const providerSdk = ['@anthropic-ai', 'sdk'].join('/');
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'h1-guard-'));
    try {
      writeFileSync(path.join(tmp, 'ok.ts'), "import { x } from './y';\nimport { decideEncounterConsent } from '@/lib/encounters/consentDecision';\n");
      expect(scanViolations(tmp)).toEqual([]);
      const nested = path.join(tmp, 'deep');
      mkdirSync(nested);
      writeFileSync(path.join(nested, 'bad.ts'), "import { query } from '@/lib/db/postgres';\n");
      writeFileSync(path.join(tmp, 'escape.ts'), "import x from './../../lib/memory';\n");
      writeFileSync(path.join(tmp, 'dyn.ts'), `const m = await import('${providerSdk}');\n`);
      writeFileSync(path.join(tmp, 'net.ts'), "export const f = () => fetch('http://x');\n");
      expect(scanViolations(tmp).sort()).toEqual([
        'deep/bad.ts → @/lib/db/postgres',
        `dyn.ts → ${providerSdk}`,
        'escape.ts → ./../../lib/memory',
        'net.ts → ambient IO',
      ]);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('is reachable from no route: nothing under app/ imports the harness', () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) { if (name !== 'node_modules') walk(full); continue; }
        if (/\.(tsx?|jsx?)$/.test(name) && /teamMeeting/.test(readFileSync(full, 'utf8'))) offenders.push(path.relative(ROOT, full));
      }
    };
    walk(path.join(ROOT, 'app'));
    expect(offenders).toEqual([]);
  });
});
