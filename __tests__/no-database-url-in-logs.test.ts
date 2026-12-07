/**
 * No log path prints DATABASE_URL (#1819 S2).
 *
 * The database connection string carries a credential. It must never reach a log line,
 * in any form: as an argument, as a field of a logged object, or inside a template.
 * The only allowed mention inside a log call is a presence check that resolves to string
 * literals, for example `process.env.DATABASE_URL ? 'set' : 'unset'`.
 *
 * The scan is multi-line aware and string-aware: it reads each sink call's whole parenthesised
 * argument (console.*, logger.* / log.* / *Logger.*, Sentry context and messages, Error
 * construction), follows one-hop aliases and destructuring, and flags logging the whole
 * process.env. Presence checks (`? 'a' : 'b'`, `!!`, `Boolean()`) are allowed.
 * The scanner is exercised against synthetic leaks first, so a scanner that sees nothing
 * cannot pass.
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'fs';
import path from 'path';

const repoRoot = path.resolve(__dirname, '..');
const ROOTS = ['app', 'lib', 'components', 'hooks', 'scripts', 'services', 'server.ts', 'instrumentation.ts', 'proxy.ts'];
const SKIP_DIR = /(^|\/)(node_modules|\.next|_backend|__tests__)(\/|$)/;

/**
 * Sinks: console.*, logger.* / log.* (and any *Logger.*), Sentry context and messages, and
 * Error construction (error messages are routinely logged).
 */
const SINK = /(?:\b(?:console|logger|log|[A-Za-z_$][\w$]*Logger)\.[A-Za-z_$][\w$]*|\bSentry\.(?:setExtra|setExtras|setContext|setTag|captureMessage|captureException|addBreadcrumb)|\bnew\s+[A-Za-z_$]*Error)\s*\(/g;

const ENV_URL = String.raw`process\.env(?:\?\.|\.)DATABASE_URL\b|process\.env\[\s*['"\x60]DATABASE_URL['"\x60]\s*\]`;

/**
 * Names that carry the value in this file: one-hop aliases (`const u = process.env.DATABASE_URL`,
 * including `|| fallback` / `?? fallback`) and destructuring (`const { DATABASE_URL: u } = process.env`).
 */
export function taintedNames(source: string): string[] {
  const names = new Set<string>();
  const alias = new RegExp(String.raw`\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:${ENV_URL})`, 'g');
  for (const m of source.matchAll(alias)) names.add(m[1]);
  const destructure = /\b(?:const|let|var)\s*\{([^}]*)\}\s*=\s*process\.env\b/g;
  for (const m of source.matchAll(destructure)) {
    for (const part of m[1].split(',')) {
      const [key, renamed] = part.split(':').map((x) => x.trim().split('=')[0].trim());
      if (key === 'DATABASE_URL') names.add(renamed || key);
    }
  }
  return [...names];
}

/** The argument text of a call opened at `open` (just past its '('), skipping string contents. */
function callArgument(source: string, open: number): string {
  let i = open;
  let depth = 1;
  const templateDepth: number[] = [];
  while (i < source.length && depth > 0) {
    const ch = source[i];
    if (ch === '/' && source[i + 1] === '/') {
      // line comment: skip to end of line (apostrophes in prose are not strings)
      while (i < source.length && source[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && source[i + 1] === '*') {
      const close = source.indexOf('*/', i + 2);
      i = close < 0 ? source.length : close + 2;
      continue;
    }
    if (ch === "'" || ch === '"') {
      const q = ch;
      i++;
      while (i < source.length && source[i] !== q) i += source[i] === '\\' ? 2 : 1;
    } else if (ch === '`') {
      i++;
      while (i < source.length && source[i] !== '`') {
        if (source[i] === '\\') { i += 2; continue; }
        if (source[i] === '$' && source[i + 1] === '{') {
          // evaluate the interpolation as code: find its matching '}'
          let d = 1;
          i += 2;
          while (i < source.length && d > 0) {
            if (source[i] === '{') d++;
            else if (source[i] === '}') d--;
            i++;
          }
          continue;
        }
        i++;
      }
    } else if (ch === '(') depth++;
    else if (ch === ')') depth--;
    i++;
  }
  void templateDepth;
  return source.slice(open, i - 1);
}

const SERIALIZERS = /(?:JSON\.stringify|String|inspect|util\.inspect|Object\.(?:entries|values|assign))$/;

/**
 * True when the argument prints the whole environment object: at its own level (an argument or an
 * object field) or through a serializer. Handing `process.env` to another function (for example
 * `resolveHome(process.env)`) is not printing it.
 */
function printsWholeEnv(argument: string): boolean {
  const re = /process\.env\b(?!\s*(?:\?\.|\.|\[))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(argument))) {
    let depth = 0;
    let j = m.index - 1;
    for (; j >= 0; j--) {
      const ch = argument[j];
      if (ch === ')') depth++;
      else if (ch === '(') {
        if (depth === 0) break;
        depth--;
      }
    }
    if (j < 0) return true; // not inside any nested call
    const callee = argument.slice(0, j).trimEnd().match(/[\w$.]+$/)?.[0] ?? '';
    if (SERIALIZERS.test(callee)) return true;
  }
  return false;
}

/** Line numbers of sink calls in `source` whose argument uses DATABASE_URL as a value. */
export function logCallsPrintingDatabaseUrl(source: string): number[] {
  if (!/DATABASE_URL|process\.env\b/.test(source)) return [];
  const aliases = taintedNames(source);
  const value = [ENV_URL, ...aliases.map((n) => String.raw`\b${n.replace(/\$/g, '\\$')}\b`)].join('|');
  const presence = new RegExp(
    String.raw`(?:!!\s*|Boolean\(\s*)(?:${value})\s*\)?|(?:${value})\s*\?\s*(['"\x60])[^'"\x60]*\1\s*:\s*(['"\x60])[^'"\x60]*\2`,
    'g',
  );
  const valueUse = new RegExp(value);
  const lines: number[] = [];
  SINK.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SINK.exec(source))) {
    const argument = callArgument(source, match.index + match[0].length).replace(presence, "'presence'");
    if (valueUse.test(argument) || printsWholeEnv(argument)) {
      lines.push(source.slice(0, match.index).split('\n').length);
    }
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
    ['a one-hop alias', "const conn = process.env.DATABASE_URL || 'postgresql://localhost/x';\nlogger.info(`connecting to ${conn}`);"],
    ['destructuring with a rename', 'const { DATABASE_URL: dbUrl } = process.env;\nconsole.log(dbUrl);'],
    ['destructuring without a rename', 'const { DATABASE_URL } = process.env;\nconsole.log({ DATABASE_URL });'],
    ['the whole environment, serialized', 'console.log(JSON.stringify(process.env));'],
    ['the whole environment, as a field', 'logger.info({ env: process.env });'],
    ['Sentry context', "Sentry.setExtra('db', process.env.DATABASE_URL);"],
    ['console.dir', 'console.dir({ url: process.env.DATABASE_URL });'],
    ['a log.* alias', 'log.debug(process.env.DATABASE_URL);'],
    ['a named *Logger', 'dbLogger.warn(`pool ${process.env.DATABASE_URL}`);'],
    ["a ')' inside an earlier string argument", "console.log('ready :)', process.env.DATABASE_URL);"],
    ['a value after a comment holding an apostrophe', "console.log('x', {\n  // the tier's prompt\n  url: process.env.DATABASE_URL,\n});"],
    ['error-message concatenation', "throw new Error('cannot connect to ' + process.env.DATABASE_URL);"],
  ])('catches %s', (_label, src) => {
    expect(logCallsPrintingDatabaseUrl(src)).toHaveLength(1);
  });

  it.each([
    ['a presence-only check', "console.log(`[MAIA] env DATABASE_URL=${process.env.DATABASE_URL ? 'set' : 'unset'}`);"],
    ['a !! presence check', "console.log('db configured', !!process.env.DATABASE_URL);"],
    ['a Boolean() presence check', "console.log('db configured', Boolean(process.env.DATABASE_URL));"],
    ['the name in plain text', "console.error('Set DATABASE_URL correctly.');"],
    ['use outside any log call', 'const pool = new Pool({ connectionString: process.env.DATABASE_URL });'],
    ['another named variable', "logger.info('mode', process.env.ACCESS_CONTROL_MODE);"],
    ['an apostrophe in a comment before a later leak', "console.log('a', {\n  // this tier's prompt\n  n: 1,\n});\nconst x = 1;\nconsole.log('ok');\nconst pool = new Pool({ connectionString: process.env.DATABASE_URL });"],
    ['the environment handed to another function', "console.log('home', path.join(resolveHome(process.env), 'x'));"],
    ['an alias used outside any log call', 'const u = process.env.DATABASE_URL;\nconst pool = new Pool({ connectionString: u });'],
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
