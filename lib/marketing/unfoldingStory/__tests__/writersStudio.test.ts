/**
 * The Unfolding Story — content and boundary contract for the private Creative Field preview
 * (founder ruling D1, #2422, 2026-12-06).
 * Source-level only: does not claim browser, device, human or production evidence.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import path from 'path';
import { PUBLIC_DOORWAYS } from '@/lib/launch/publicDoorwaysP0';

// `server-only` throws outside the react-server condition; Jest runs plain Node.
jest.mock('server-only', () => ({}));

import {
  UNFOLDING_STORY_CHAPTERS as CHAPTERS,
  UNFOLDING_STORY_EXIT,
  unfoldingStoryPreview,
} from '../writersStudio';

const ROOT = path.resolve(__dirname, '../../../..');
const STORY_DIR = path.join(ROOT, 'components/admin/marketing/story');
const CONTENT_FILE = path.join(ROOT, 'lib/marketing/unfoldingStory/writersStudio.ts');
const ROUTE_FILE = path.join(ROOT, 'app/api/admin/creative-field/route.ts');

describe('The Unfolding Story — composition', () => {
  it('has the eight chapters in order', () => {
    expect(CHAPTERS.map((c) => c.title)).toEqual([
      'The Call', 'The Writing Life', 'The Arrival', 'The Encounter',
      'The Discovery', 'The Continuity', 'The Emergence', 'The Invitation',
    ]);
  });

  it('gives every chapter a claim class, and a visible label whenever it touches capability', () => {
    for (const c of CHAPTERS) {
      expect(['none', 'designed', 'vision']).toContain(c.claim);
      if (c.claim !== 'none') expect(c.label && c.label.length).toBeTruthy();
    }
  });

  it('never classes Writer\'s Studio as live while its Doorway is a development preview', () => {
    const door = PUBLIC_DOORWAYS.find((d) => d.slug === 'writers-studio');
    expect(door?.status).toBe('Development preview');
    expect(CHAPTERS.some((c) => (c.claim as string) === 'live')).toBe(false);
    for (const id of ['the-arrival', 'the-encounter', 'the-continuity']) {
      expect(CHAPTERS.find((c) => c.id === id)?.claim).toBe('designed');
    }
  });

  it('uses only repository images with recorded provenance', () => {
    for (const c of CHAPTERS) {
      if (!c.image) continue;
      expect(c.image.src.startsWith('/')).toBe(true);
      expect(c.image.src).not.toMatch(/^\/\//);
      expect(c.image.provenance).toMatch(/Soullab repository/);
      expect(existsSync(path.join(ROOT, 'public', c.image.src))).toBe(true);
    }
  });

  it('links outward only to the existing public Doorway', () => {
    expect(UNFOLDING_STORY_EXIT.href).toBe('/explore/writers-studio');
    expect(PUBLIC_DOORWAYS.some((d) => `/explore/${d.slug}` === UNFOLDING_STORY_EXIT.href)).toBe(true);
  });
});

describe('The Unfolding Story — boundaries', () => {
  const componentFiles = ['StoryPreview.tsx', 'StoryPreviewPanel.tsx', 'Encounter.tsx'];
  const components = componentFiles.map((f) => readFileSync(path.join(STORY_DIR, f), 'utf8'));
  const renderers = components.filter((_, i) => componentFiles[i] !== 'StoryPreviewPanel.tsx');
  const content = readFileSync(CONTENT_FILE, 'utf8');

  it('serves the whole composition as one preview payload', () => {
    const p = unfoldingStoryPreview();
    expect(p.id).toBe('unfolding-story');
    expect(p.chapters).toBe(CHAPTERS);
    expect(p.exit).toBe(UNFOLDING_STORY_EXIT);
  });

  it('retires the old admin sub-path page; the preview lives only in the Creative Field', () => {
    expect(existsSync(path.join(ROOT, 'app/admin/marketing-roadmap/unfolding-story'))).toBe(false);
  });

  it('renders without making requests, collecting or storing anything', () => {
    for (const src of [...renderers, content]) {
      expect(src).not.toMatch(/\bfetch\(|adminFetch|axios|XMLHttpRequest|sendBeacon/);
    }
    for (const src of [...components, content]) {
      expect(src).not.toMatch(/<form|<input|<textarea|localStorage|sessionStorage|document\.cookie/);
      expect(src).not.toMatch(/anthropic|ollama/i);
    }
    // The content names no endpoint in code (its doc comment may describe the route that serves it).
    expect(content.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/\/api\//);
  });

  it('the panel asks only the role-checked Creative Field route, uncached', () => {
    const panel = components[componentFiles.indexOf('StoryPreviewPanel.tsx')];
    const urls = panel.match(/['"`]\/api\/[^'"`]+['"`]/g) ?? [];
    expect(urls).toEqual(["'/api/admin/creative-field?preview=unfolding-story'"]);
    expect(panel).toMatch(/cache: 'no-store'/);
  });

  it('offers no enrolment, sign-up or purchase', () => {
    for (const src of [...components, content]) {
      expect(src).not.toMatch(/\/signup|\/checkout|\/pricing|\/begin\b|stripe/i);
    }
  });

  it('plays no audio', () => {
    for (const src of components) expect(src).not.toMatch(/<audio|autoPlay|new Audio\(/);
  });
});

/**
 * Bundle isolation. `/_next/static` is served without authentication, so any story copy that a
 * client component imports would be public whatever the page gate says. The copy must reach a
 * browser only through the role-checked route.
 */
describe('The Unfolding Story — the draft never ships in a client bundle', () => {
  const SCAN = ['app', 'components', 'lib', 'hooks', 'contexts', 'config'];
  const files: string[] = [];
  const walk = (dir: string) => {
    if (!existsSync(dir)) return;
    for (const name of readdirSync(dir)) {
      if (name === 'node_modules' || name.startsWith('.')) continue;
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(ts|tsx|js|jsx|mjs)$/.test(name) && !/__tests__|\.test\./.test(full)) files.push(full);
    }
  };
  for (const d of SCAN) walk(path.join(ROOT, d));

  const importsContent = (src: string) =>
    /from\s+['"](@\/lib\/marketing\/unfoldingStory\/writersStudio|\.{1,2}\/(?:[\w./]*\/)?writersStudio)['"]/.test(
      src.replace(/import\s+type[^;]+;/g, ''),
    );

  it('marks the content module server-only', () => {
    expect(readFileSync(CONTENT_FILE, 'utf8')).toMatch(/^import 'server-only';$/m);
  });

  it('is imported, for its values, by the Creative Field route alone', () => {
    const importers = files.filter((f) => f !== CONTENT_FILE && importsContent(readFileSync(f, 'utf8')));
    expect(importers.map((f) => path.relative(ROOT, f))).toEqual([path.relative(ROOT, ROUTE_FILE)]);
  });

  it('no client component imports it, even for types', () => {
    const clients = files.filter((f) => /^\s*['"]use client['"]/.test(readFileSync(f, 'utf8')));
    expect(clients.length).toBeGreaterThan(0);
    for (const f of clients) {
      expect(readFileSync(f, 'utf8')).not.toMatch(/unfoldingStory\/writersStudio/);
    }
  });

  it('no other source file repeats the draft copy', () => {
    const lines = CHAPTERS.flatMap((c) => [c.headline, ...c.body]);
    for (const f of files) {
      if (f === CONTENT_FILE) continue;
      const src = readFileSync(f, 'utf8');
      for (const line of lines) expect(src.includes(line)).toBe(false);
    }
  });
});
