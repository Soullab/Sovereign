/**
 * Route handlers must never run shell commands built from a request.
 *
 * Only the routes listed here may import child_process, and each was read and found to run
 * fixed commands, or execFile with an argument array, behind a sign-in or an edge hold.
 * Adding a route to this list is a security review, not a test fix.
 */
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../../..');
const ALLOWED = new Set([
  'app/api/admin/monitoring/system/route.ts', // fixed df/docker commands
  'app/api/book-studio/import-docx/route.ts', // execFile pandoc, argument array, signed-in
  'app/api/book-studio/render/epub/route.ts', // founder-only, edge-held
  'app/api/book-studio/render/route.ts',      // founder-only, edge-held
  'app/api/status/route.ts',                  // fixed df/docker commands
  'app/api/version/route.ts',                 // fixed git rev-parse
]);

function routes(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name === '__tests__' || e.name === '_backend') continue;
      out.push(...routes(p));
    } else if (e.name === 'route.ts') out.push(path.relative(ROOT, p));
  }
  return out;
}

describe('no shell from route handlers', () => {
  it('the old book-import tool is gone', () => {
    expect(fs.existsSync(path.join(ROOT, 'app/api/books/integrate/route.ts'))).toBe(false);
  });

  it('only reviewed routes import child_process', () => {
    const offenders = routes(path.join(ROOT, 'app')).filter((f) =>
      /child_process|shelljs|['"]execa['"]/.test(fs.readFileSync(path.join(ROOT, f), 'utf8')) && !ALLOWED.has(f));
    expect(offenders).toEqual([]);
  });
});
