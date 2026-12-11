/**
 * The Living Bookmark's account-lifecycle rule (founder 2026-12-06, "Yes, one rule"):
 *
 *   EVERY code path that removes the sign-in record (`beta_user`) also clears the Living Bookmark, right after, in the same
 *   function.
 *
 * Removing the sign-in record is what signing out, closing an account, a forced re-sign-in or a session migration all have in
 * common. Clearing right after it (never before) means the clear's pause holds until the next sign-in, so nothing on a page
 * that is leaving can write a bookmark back (lib/writersStudio/livingBookmark.ts).
 *
 * This scans the source, so a new sign-out path added anywhere fails here until it clears too.
 */
import * as fs from 'fs';
import * as path from 'path';

const ROOTS = ['app', 'components', 'lib', 'hooks', 'contexts'];
const SKIP_DIR = /(^|\/)(node_modules|__tests__|\.next)(\/|$)/;
const SKIP_FILE = /\.(test|spec)\.[tj]sx?$|\.broken\.[tj]sx?$/;   // `page.broken.tsx` is not a route

function sourceFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    if (!fs.existsSync(dir) || SKIP_DIR.test(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.[tj]sx?$/.test(e.name) && !SKIP_FILE.test(e.name)) out.push(p);
    }
  };
  for (const r of ROOTS) walk(path.join(process.cwd(), r));
  return out;
}

/** Where a statement removes the sign-in record: directly, or by looping over a named key list that holds it. */
function removalSites(src: string): number[] {
  const sites: number[] = [];
  for (const m of src.matchAll(/^[ \t]*(?:window\.)?localStorage\.removeItem\(\s*['"]beta_user['"]\s*\)/gm)) sites.push(m.index as number);
  // Wiping all of storage removes the sign-in record too (security review at 52fa5d4b6: /welcome-back "start fresh").
  for (const m of src.matchAll(/^[ \t]*(?:window\.)?localStorage\.clear\(\s*\)/gm)) sites.push(m.index as number);
  for (const list of src.matchAll(/\bconst\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*\[([^\]]*)\]/g)) {
    if (!/['"]beta_user['"]/.test(list[2])) continue;
    const name = list[1];
    const loop = new RegExp(`(?:of\\s+${name}\\)\\s*localStorage\\.removeItem|${name}\\.forEach\\([^)]*=>\\s*localStorage\\.removeItem)`, 'g');
    for (const m of src.matchAll(loop)) sites.push(m.index as number);
  }
  return sites;
}

describe('the Living Bookmark account-lifecycle rule (founder 2026-12-06)', () => {
  const files = sourceFiles();
  const found: Array<{ file: string; at: number; src: string }> = [];
  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    for (const at of removalSites(src)) found.push({ file: path.relative(process.cwd(), file), at, src });
  }

  it('finds the known places that remove the sign-in record (so the rule cannot pass by finding none)', () => {
    expect(found.length).toBeGreaterThanOrEqual(18);
    const where = new Set(found.map((f) => f.file));
    for (const known of ['lib/http/apiBase.ts', 'app/signout/page.tsx', 'app/house/AccountMenu.tsx', 'lib/identity/healIdentity.ts',
      'components/account/AccountSettings.tsx', 'app/maia/page.tsx', 'app/field/talk/page.tsx', 'app/onboarding/page.tsx',
      'app/welcome-back/page.tsx']) {
      expect(where).toContain(known);
    }
  });

  it('⛔ every place that removes the sign-in record clears the Living Bookmark right after, in the same function', () => {
    const missing: string[] = [];
    for (const { file, at, src } of found) {
      const rest = src.slice(at);
      const clear = rest.search(/^[ \t]*clearLivingBookmarks\(\);/m);
      const between = clear < 0 ? '' : rest.slice(0, clear);
      const line = src.slice(0, at).split('\n').length;
      if (clear < 0 || between.length > 700 || /\bfunction\b|=>\s*\{|\n(export )?(async )?function|\n\s{0,2}\}\n/.test(between)) {
        missing.push(`${file}:${line}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('⛔ each file that clears imports the one mechanism, and nothing else clears bookmarks by hand', () => {
    for (const file of files) {
      const src = fs.readFileSync(file, 'utf8');
      if (file.endsWith(path.join('lib', 'writersStudio', 'livingBookmark.ts'))) continue;
      if (/^[ \t]*clearLivingBookmarks\(\);/m.test(src)) {
        expect([path.relative(process.cwd(), file), /import \{[^}]*\bclearLivingBookmarks\b[^}]*\} from '@\/lib\/writersStudio\/livingBookmark'/.test(src)])
          .toEqual([path.relative(process.cwd(), file), true]);
      }
      expect([path.relative(process.cwd(), file), /ws:bookmark:/.test(src)]).toEqual([path.relative(process.cwd(), file), false]);
    }
  });
});
