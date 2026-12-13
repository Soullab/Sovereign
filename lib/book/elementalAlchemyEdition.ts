/**
 * Elemental Alchemy — edition custody (BOOK-AUTH-01, founder rulings 2026-12-13).
 *
 *   Public preview  — the Preface through Chapter 1 of the sale edition, kept in the
 *                     repository at docs/book-studio/ELEMENTAL_ALCHEMY_PUBLIC_PREVIEW.md.
 *   Sale edition    — the complete published book (KDP, 2026-07-03, 216 pages). Read by
 *                     signed-in members only. Never in the repository, never in public/:
 *                     it lives in private storage mounted at runtime (BOOK_PRIVATE_DIR).
 *   Everything else — evolving manuscripts and unpublished editions are never served.
 *
 * The member check sits here, where the protected file is read: every reader of the
 * complete text must pass a verified member id.
 */
import 'server-only';
import fs from 'node:fs/promises';
import path from 'node:path';

export const PUBLIC_PREVIEW_FILE = 'ELEMENTAL_ALCHEMY_PUBLIC_PREVIEW.md';
export const SALE_EDITION_FILE = 'elemental-alchemy-kdp-2026-07-03.md';

/** Private storage for protected book files. Never under public/ or the repository. */
export function bookPrivateDir(): string {
  return process.env.BOOK_PRIVATE_DIR || path.join(process.cwd(), 'private-book');
}

/** Private storage for protected exports (PDF / EPUB). */
export function bookExportsDir(): string {
  return path.join(bookPrivateDir(), 'exports');
}

/**
 * The complete sale edition as markdown, for a verified member only.
 * Returns null when the private file is not present.
 */
export async function readSaleEditionMarkdown(verifiedMemberId: string | null | undefined): Promise<string | null> {
  if (!verifiedMemberId) throw new Error('BOOK_MEMBER_REQUIRED');
  try {
    return await fs.readFile(path.join(bookPrivateDir(), SALE_EDITION_FILE), 'utf-8');
  } catch {
    return null;
  }
}

export interface BookSection { title: string; content: string }
export interface BookChapter {
  number: number;
  title: string;
  element?: string;
  sections: BookSection[];
  fullContent: string;
}
export interface BookData {
  type: 'elemental_alchemy_book_full';
  edition: string;
  title: string;
  author: string;
  content: { preface?: string; chapters: BookChapter[]; appendix?: string };
}

const ELEMENT_BY_CHAPTER: Record<number, string> = { 5: 'fire', 6: 'water', 7: 'earth', 8: 'air', 9: 'aether' };

/** Shape the sale-edition markdown for the community book pages. */
export function parseEditionMarkdown(md: string): BookData {
  const lines = md.split('\n');
  const h1: { title: string; start: number }[] = [];
  lines.forEach((l, i) => { if (/^# /.test(l)) h1.push({ title: l.slice(2).trim(), start: i }); });
  const body = (k: number) => lines.slice(h1[k].start + 1, k + 1 < h1.length ? h1[k + 1].start : lines.length).join('\n').trim();

  const subtitle = (lines.find((l) => /^## /.test(l)) || '').slice(3).trim();
  const title = subtitle ? `Elemental Alchemy: ${subtitle}` : 'Elemental Alchemy';
  let preface: string | undefined;
  let appendix: string | undefined;
  const chapters: BookChapter[] = [];

  h1.forEach((h, k) => {
    const m = /^Chapter (\d+):\s*(.*)$/.exec(h.title);
    if (m) {
      const text = body(k);
      // Sections are the chapter's top sub-heading level: "##" where the chapter has
      // them, otherwise "###" (most chapters of the sale edition).
      const marker = /^## /m.test(text) ? '## ' : '### ';
      const sections: BookSection[] = [];
      let cur: BookSection | null = null;
      for (const l of text.split('\n')) {
        if (l.startsWith(marker)) { if (cur) sections.push(cur); cur = { title: l.slice(marker.length).trim(), content: '' }; }
        else if (cur) cur.content += l + '\n';
      }
      if (cur) sections.push(cur);
      const n = Number(m[1]);
      chapters.push({
        number: n,
        title: h.title,
        element: ELEMENT_BY_CHAPTER[n],
        sections: sections.map((s) => ({ title: s.title, content: s.content.trim() })),
        fullContent: text,
      });
    } else if (/^Preface\b/i.test(h.title)) preface = body(k);
    else if (/^Appendix\b/i.test(h.title)) appendix = body(k);
  });

  return {
    type: 'elemental_alchemy_book_full',
    edition: 'KDP 2026-07-03',
    title,
    author: 'Kelly Nezat',
    content: { preface, chapters, appendix },
  };
}
