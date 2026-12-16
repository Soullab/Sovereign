/**
 * BOOK-AUTH-01 — Elemental Alchemy custody (founder rulings 2026-12-13).
 *   - The public reads the preview (Preface through Chapter 1); the repo holds nothing more.
 *   - Signed-in members read the complete sale edition, from private storage only.
 *   - Protected exports are founder-only and never written to public/.
 * Uses a small fixture edition in a temporary private directory.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';

jest.mock('server-only', () => ({}));

let verified: string | null = null;
let founder = false;
jest.mock('@/lib/auth/getMemberFromRequest', () => ({
  getMemberIdFromRequest: async () => verified,
  getMemberIdClaim: () => null,
}));
jest.mock('@/lib/auth/session', () => ({ getMemberIdIfAuthenticated: async () => verified }));
jest.mock('@/lib/founder/founderAuth', () => ({
  requireFounder: async () =>
    founder ? { ok: true, memberId: verified } : { ok: false, status: verified ? 403 : 401, error: 'Founder access required' },
}));

const SECRET = 'CHAPTER-TWO-MEMBERS-ONLY-SENTENCE';
const PRIVATE = fs.mkdtempSync(path.join(os.tmpdir(), 'book-private-'));
fs.writeFileSync(
  path.join(PRIVATE, 'elemental-alchemy-kdp-2026-07-03.md'),
  [
    '# Elemental Alchemy', '## The Art of Living a Phenomenal Life', '# Preface', 'Preface text.',
    '# Chapter 1: The Journey Begins', '### First Steps', 'One.', '### An Infinite Embrace', 'Close.',
    '# Chapter 2: The Torus of Change', '## The Torus', SECRET,
    '# Chapter 5: Fire — The Element of Spirit and Energy', '## Flame', 'Fire text.',
  ].join('\n\n'),
);
process.env.BOOK_PRIVATE_DIR = PRIVATE;

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { GET: LIST } = require('../elemental-alchemy/list/route');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { GET: RAW } = require('../../book-studio/manuscript/raw/route');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { GET: EXPORT } = require('../../book-studio/export/[name]/route');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const edition = require('@/lib/book/elementalAlchemyEdition');

const MEMBER = '00000000-0000-4000-8000-0000000000e1';
const req = (u: string) => new NextRequest(`https://soullab.life${u}`);
const noStore = (res: Response) => expect(res.headers.get('cache-control') || '').toMatch(/no-store/);

beforeEach(() => { verified = null; founder = false; jest.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => jest.restoreAllMocks());
afterAll(() => fs.rmSync(PRIVATE, { recursive: true, force: true }));

describe('repository custody', () => {
  const root = process.cwd();
  it('holds no complete edition', () => {
    expect(fs.existsSync(path.join(root, 'docs/book-studio/ELEMENTAL_ALCHEMY_FROM_ORIGINAL_FULL.md'))).toBe(false);
    expect(fs.existsSync(path.join(root, 'app/api/_backend/data/founder-knowledge/elemental-alchemy-full.json'))).toBe(false);
  });
  it('the public preview ends before Chapter 2', () => {
    const preview = fs.readFileSync(path.join(root, 'docs/book-studio', edition.PUBLIC_PREVIEW_FILE), 'utf-8');
    expect(preview).toMatch(/^# Preface/m);
    expect(preview).toMatch(/^# Chapter 1: The Journey Begins/m);
    expect(preview).toMatch(/^### An Infinite Embrace/m);
    expect(preview).not.toMatch(/^# Chapter 2/m);
  });
  it('the private folder is never committed or baked into the image', () => {
    expect(fs.readFileSync(path.join(root, '.gitignore'), 'utf-8')).toMatch(/^private-book\/$/m);
    expect(fs.readFileSync(path.join(root, '.dockerignore'), 'utf-8')).toMatch(/^private-book\/$/m);
  });
});

describe('loader', () => {
  it('refuses to read the complete edition without a verified member', async () => {
    await expect(edition.readSaleEditionMarkdown(null)).rejects.toThrow('BOOK_MEMBER_REQUIRED');
  });
  it('shapes the sale edition for the book pages', async () => {
    const data = edition.parseEditionMarkdown(await edition.readSaleEditionMarkdown(MEMBER));
    expect(data.title).toBe('Elemental Alchemy: The Art of Living a Phenomenal Life');
    expect(data.content.preface).toContain('Preface text.');
    expect(data.content.chapters.map((c: { number: number }) => c.number)).toEqual([1, 2, 5]);
    expect(data.content.chapters[2].element).toBe('fire');
    expect(data.content.chapters[1].sections[0].title).toBe('The Torus');
    // Chapters written with ### sub-headings still get readable sections.
    expect(data.content.chapters[0].sections.map((s: { title: string }) => s.title)).toEqual(['First Steps', 'An Infinite Embrace']);
    expect(data.content.chapters[0].sections[1].content).toContain('Close.');
  });
});

describe.each([['full book', ''], ['one chapter', '?chapter=2'], ['by element', '?element=fire']])('book API · %s', (_n, q) => {
  it('signed out: 401, no text, not cacheable', async () => {
    const res = await LIST(req(`/api/community/elemental-alchemy/list${q}`));
    expect(res.status).toBe(401);
    noStore(res);
    expect(await res.text()).not.toContain(SECRET);
  });
  it('signed in: the sale edition, not cacheable', async () => {
    verified = MEMBER;
    const res = await LIST(req(`/api/community/elemental-alchemy/list${q}`));
    expect(res.status).toBe(200);
    noStore(res);
    const body = await res.text();
    if (q !== '?element=fire') expect(body).toContain(SECRET);
    expect(body).not.toMatch(/Ancient Art/);
  });
});

describe('raw manuscript API', () => {
  it('signed out: 401, not cacheable', async () => {
    const res = await RAW(req('/api/book-studio/manuscript/raw'));
    expect(res.status).toBe(401);
    noStore(res);
  });
  it('signed in: the sale edition from private storage', async () => {
    verified = MEMBER;
    const res = await RAW(req('/api/book-studio/manuscript/raw'));
    expect(res.status).toBe(200);
    noStore(res);
    expect(await res.text()).toContain(SECRET);
  });
});

describe('protected exports', () => {
  const ctx = { params: Promise.resolve({ name: 'elemental-alchemy-print.pdf' }) };
  beforeAll(() => {
    fs.mkdirSync(edition.bookExportsDir(), { recursive: true });
    fs.writeFileSync(path.join(edition.bookExportsDir(), 'elemental-alchemy-print.pdf'), 'PDF');
  });
  it('signed out: 401', async () => { expect((await EXPORT(req('/x'), ctx)).status).toBe(401); });
  it('member who is not the founder: 403', async () => { verified = MEMBER; expect((await EXPORT(req('/x'), ctx)).status).toBe(403); });
  it('founder: the file, not cacheable', async () => {
    verified = MEMBER; founder = true;
    const res = await EXPORT(req('/x'), ctx);
    expect(res.status).toBe(200);
    noStore(res);
  });
  it('unknown names are refused', async () => {
    verified = MEMBER; founder = true;
    expect((await EXPORT(req('/x'), { params: Promise.resolve({ name: '../elemental-alchemy-kdp-2026-07-03.md' }) })).status).toBe(404);
  });
  it('exports are never written under public/', () => {
    expect(edition.bookExportsDir()).not.toMatch(/[\\/]public[\\/]/);
    for (const f of ['app/api/book-studio/render/route.ts', 'app/api/book-studio/render/epub/route.ts']) {
      const src = fs.readFileSync(path.join(process.cwd(), f), 'utf-8');
      expect(src).not.toMatch(/public\/exports/);
      expect(src).toMatch(/requireFounder\(\)/);
    }
  });
});

describe('image and drafts custody', () => {
  const root = process.cwd();
  // Evaluates .dockerignore the way Docker does: patterns anchored at the context root,
  // '*' stays within one path segment, '**' crosses segments, a rule matching a parent
  // directory applies to everything beneath it, and the last matching rule wins.
  function dockerIgnored(rel: string): boolean {
    const rules = fs.readFileSync(path.join(root, '.dockerignore'), 'utf-8').split('\n')
      .map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
      .map((l) => {
        const neg = l.startsWith('!');
        const pat = (neg ? l.slice(1) : l).replace(/^\//, '').replace(/\/$/, '');
        const rx = new RegExp('^' + pat.split('**').map((part) =>
          part.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]')).join('.*') + '$');
        return { neg, rx };
      });
    const segs = rel.split('/');
    const candidates = segs.map((_, i) => segs.slice(0, i + 1).join('/'));
    let ignored = false;
    for (const r of rules) if (candidates.some((c) => r.rx.test(c))) ignored = !r.neg;
    return ignored;
  }
  it('the image build context carries no complete manuscript from docs/book-studio', () => {
    for (const f of ['ELEMENTAL_ALCHEMY_MANUSCRIPT.md', 'ELEMENTAL_ALCHEMY_REBUILT_COMPLETE_DRAFT.md',
      'ELEMENTAL_ALCHEMY_PROOF_PASS_01.md', 'drafts/any-draft.md', 'canvas-snapshot-elemental-alchemy-2026-05-07.json']) {
      expect([f, dockerIgnored(`docs/book-studio/${f}`)]).toEqual([f, true]);
    }
    for (const f of ['ELEMENTAL_ALCHEMY_PUBLIC_PREVIEW.md', 'PASSAGE_BLOCKS_INDEX.md', 'ILLUSTRATION_LIST_v1.md',
      'ELEMENTAL_ALCHEMY_DESIGN_SYSTEM_v1.md']) {
      expect([f, dockerIgnored(`docs/book-studio/${f}`)]).toEqual([f, false]);
    }
    expect(dockerIgnored('private-book/elemental-alchemy-kdp-2026-07-03.md')).toBe(true);
  });
  it('the drafts page checks the founder and refuses path-like slugs itself', () => {
    const src = fs.readFileSync(path.join(root, 'app/book-studio/drafts/[slug]/page.tsx'), 'utf-8');
    expect(src).toMatch(/requireFounder\(\)/);
    expect(src).toMatch(/\^\[a-z0-9\]\[a-z0-9-\]/);
  });
});
