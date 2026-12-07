/**
 * No log path prints DATABASE_URL (#1819 S2).
 *
 * The database connection string carries a credential. It must never reach a log line,
 * in any form: as an argument, as a field of a logged object, or inside a template.
 * The only allowed mention inside a log call is a presence check that resolves to string
 * literals, for example `process.env.DATABASE_URL ? 'set' : 'unset'`.
 *
 * The scan is multi-line aware: it reads each console.* / logger.* call's whole
 * parenthesised argument, so a field on its own line inside an object is still seen.
 * The scanner is exercised against synthetic leaks first, so a scanner that sees nothing
 * cannot pass.
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'fs';
import path from 'path';

const repoRoot = path.resolve(__dirname, '..');
const ROOTS = ['app', 'lib', 'components', 'hooks', 'scripts', 'services', 'server.ts', 'instrumentation.ts', 'proxy.ts'];
const SKIP_DIR = /(^|\/)(node_modules|\.next|_backend|__tests__)(\/|$)/;

const LOG_CALL = /\b(?:console\.(?:log|info|warn|error|debug|trace)|logger\.(?:log|info|warn|error|debug|trace))\s*\(/g;
const PRESENCE_ONLY = /process\.env\.DATABASE_URL\s*\?\s*(['"`])[^'"`]*\1\s*:\s*(['"`])[^'"`]*\2/g;
const VALUE_USE = /process\.env\.DATABASE_URL\b|process\.env\[\s*['"]DATABASE_URL['"]\s*\]/;

/** Line numbers of log calls in `source` whose argument uses DATABASE_URL as a value. */
export function logCallsPrintingDatabaseUrl(source: string): number[] {
  if (!source.includes('DATABASE_URL')) return [];
  const lines: number[] = [];
  LOG_CALL.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = LOG_CALL.exec(source))) {
    let i = match.index + match[0].length;
    let depth = 1;
    while (i < source.length && depth > 0) {
      if (source[i] === '(') depth++;
      else if (source[i] === ')') depth--;
      i++;
    }
    const argument = source.slice(match.index + match[0].length, i - 1).replace(PRESENCE_ONLY, "'presence'");
    if (VALUE_USE.test(argument)) lines.push(source.slice(0, match.index).split('\n').length);
  }
  return lines;
}

function sourceFiles(): string[] {
  const out: string[] = [];
  const walk = (rel: string) => {
    const abs = path.join(repoRoot, rel);
    if (!existsSync(abs) || SKIP_DIR.test(rel)) return;
    if (statSync(abs).isDirectory()) {
      for (const name of readdirSync(abs)) walk(path.join(rel, name));
    } else if (/\.(ts|tsx|js|mjs|cjs)$/.test(rel) && !/\.(test|spec)\./.test(rel)) {
      out.push(rel);
    }
  };
  ROOTS.forEach(walk);
  return out;
}

describe('scanner lethality (synthetic sources)', () => {
  it.each([
    ['a field on its own line in a logged object', "console.log('x', {\n  sessionId,\n  db: process.env.DATABASE_URL ?? 'none',\n});"],
    ['a direct argument', 'console.error(process.env.DATABASE_URL);'],
    ['a template interpolation', 'console.info(`url=${process.env.DATABASE_URL}`);'],
    ['bracket access through a logger', "logger.warn('db', { url: process.env['DATABASE_URL'] });"],
  ])('catches %s', (_label, src) => {
    expect(logCallsPrintingDatabaseUrl(src)).toHaveLength(1);
  });

  it.each([
    ['a presence-only check', "console.log(`[MAIA] env DATABASE_URL=${process.env.DATABASE_URL ? 'set' : 'unset'}`);"],
    ['the name in plain text', "console.error('Set DATABASE_URL correctly.');"],
    ['use outside any log call', 'const pool = new Pool({ connectionString: process.env.DATABASE_URL });'],
  ])('does not flag %s', (_label, src) => {
    expect(logCallsPrintingDatabaseUrl(src)).toHaveLength(0);
  });
});

describe('repository', () => {
  it('scans a real population', () => {
    expect(sourceFiles().length).toBeGreaterThan(1000);
  });

  it('has no log call that prints DATABASE_URL', () => {
    const offenders = sourceFiles().flatMap((rel) =>
      logCallsPrintingDatabaseUrl(readFileSync(path.join(repoRoot, rel), 'utf8')).map((line) => `${rel}:${line}`),
    );
    expect(offenders).toEqual([]);
  });
});
