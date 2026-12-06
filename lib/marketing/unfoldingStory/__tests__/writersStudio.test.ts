/**
 * The Unfolding Story — content and boundary contract for the internal prototype.
 * Source-level only: does not claim browser, device, human or production evidence.
 */
import { existsSync, readFileSync } from 'fs';
import path from 'path';
import { matchRule } from '@/config/accessMatrix';
import { PUBLIC_DOORWAYS } from '@/lib/launch/publicDoorwaysP0';
import {
  UNFOLDING_STORY_CHAPTERS as CHAPTERS,
  UNFOLDING_STORY_EXIT,
} from '../writersStudio';

const ROOT = path.resolve(__dirname, '../../../..');
const PAGE_DIR = path.join(ROOT, 'app/admin/marketing-roadmap/unfolding-story');
const ROUTE = '/admin/marketing-roadmap/unfolding-story';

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
  const sources = ['page.tsx', 'Encounter.tsx'].map((f) => readFileSync(path.join(PAGE_DIR, f), 'utf8'));
  const content = readFileSync(path.join(__dirname, '../writersStudio.ts'), 'utf8');

  it('sits behind the admin role gate, not on a public route', () => {
    const rule = matchRule(ROUTE);
    expect(rule?.rolesAnyOf).toContain('admin');
  });

  it('makes no network call, collects nothing and stores nothing', () => {
    for (const src of [...sources, content]) {
      expect(src).not.toMatch(/\bfetch\(|adminFetch|axios|XMLHttpRequest|sendBeacon/);
      expect(src).not.toMatch(/<form|<input|<textarea|localStorage|sessionStorage|document\.cookie/);
      expect(src).not.toMatch(/anthropic|ollama|\/api\//i);
    }
  });

  it('offers no enrolment, sign-up or purchase', () => {
    for (const src of [...sources, content]) {
      expect(src).not.toMatch(/\/signup|\/checkout|\/pricing|\/begin\b|stripe/i);
    }
  });

  it('is not indexed and plays no audio', () => {
    expect(sources[0]).toMatch(/index:\s*false/);
    for (const src of sources) expect(src).not.toMatch(/<audio|autoPlay|new Audio\(/);
  });
});
