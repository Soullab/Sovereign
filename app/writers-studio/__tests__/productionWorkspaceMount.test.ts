import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (...parts: string[]) => readFileSync(join(process.cwd(), ...parts), 'utf8');
const page = read('app', 'writers-studio', 'rebuild', 'page.tsx');
const client = read('app', 'writers-studio', 'rebuild', 'RebuildStudioClient.tsx');
const chapterReview = read('lib', 'writersStudio', 'rebuild', 'chapterReview.ts');

describe('Writer’s Studio production workspace mount', () => {
  /* Founder direction 2026-12-15 (#1938 Gate 3, one canonical entrance): /writers-studio/rebuild is now a door into /writers-studio,
     carrying every query parameter through the WS-CONVERGENCE-01 grammar. It no longer mounts its own workspace. */
  it('/writers-studio/rebuild leads into the one Studio, carrying the writer\'s query', () => {
    expect(page).toContain("import { redirect } from 'next/navigation'");
    expect(page).toContain("canonicalStudioRoute('/writers-studio/rebuild'");
    expect(page).not.toContain('<RebuildStudioClient');
    const { canonicalStudioRoute } = require('@/lib/writersStudio/canonicalStudioRoute');
    const href = canonicalStudioRoute('/writers-studio/rebuild', 'm=abc&editorialThread=t1&insightAction=x').href as string;
    const url = new URL(href, 'http://x');
    expect(url.pathname).toBe('/writers-studio');
    expect(url.searchParams.get('mode')).toBe('write');
    expect(url.searchParams.get('m')).toBe('abc');
    expect(url.searchParams.get('editorialThread')).toBe('t1');
    expect(url.searchParams.get('insightAction')).toBe('x');
  });

  it('does not replace the member-facing workspace with the bounded flagship proof host', () => {
    expect(page).not.toContain('<FlagshipWriteHost');
    expect(page).not.toContain("import './flagshipWriteHost.css'");
  });

  it('the retained workspace still carries Review Discuss (its components remain in use)', () => {
    expect(client).toContain('commissionReviewDiscuss({');
    expect(client).toContain('data-review-discuss-finding={finding.id}');
    expect(client).toContain('observationKey: finding.observationKey');
  });

  it('carries the durable observation key structurally rather than parsing a display id', () => {
    expect(chapterReview).toContain('observationKey: string');
    expect(chapterReview).toContain('observationKey: o.key');
    expect(client).toContain('key: finding.observationKey');
    expect(client).not.toContain("finding.id.slice(finding.readingId.length + 1)");
  });
});
