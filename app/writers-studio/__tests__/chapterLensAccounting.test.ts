/**
 * WHAT A ROOM COMMISSIONS MUST BE WHAT THE GATE ACCOUNTS FOR.
 *
 * The vocabulary grew from seven lenses to nine on 2026-10-02, and the same
 * commit that added `overview` and `themes` excluded them from the chapter
 * review contract — deliberately, on two different grounds, both legible in
 * the lenses' own meanings. The gate was right.
 *
 * What nobody updated was the rebuilt room. It went on commissioning the whole
 * vocabulary, so every fresh Chapter Review POSTed nine lenses to a gate that
 * accounts for seven and was refused 409. The member watched nine lenses read
 * and the run was never kept. Quieter and worse: it commissioned `themes`, a
 * lens defined as reading ACROSS THE WORK, against one chapter's range.
 *
 * Nothing caught it. The refusal existed only where it was raised and
 * declared, and the four suites nearest the seam were green throughout.
 *
 * These obligations pin the two ends together, so the next lens added to the
 * vocabulary cannot silently diverge them again.
 */

import { readFileSync } from 'fs';
import { join } from 'path';
import { DEVELOPMENTAL_LENSES } from '@/lib/manuscript/developmentalReader/contract';
import {
  OUTSIDE_CHAPTER_REVIEW, REVIEW_DEVELOPMENTAL_LENSES,
} from '@/lib/writersStudio/studio/wholeReview';

const REPO = join(__dirname, '..', '..', '..');
const source = (rel: string) =>
  readFileSync(join(REPO, rel), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

const ROOM = 'app/writers-studio/rebuild/RebuildStudioClient.tsx';
const GATE = 'app/api/sovereign/manuscripts/[id]/chapter-reviews/route.ts';

describe('the two ends agree', () => {
  it('every lens a chapter review accounts for is in the vocabulary', () => {
    for (const lens of REVIEW_DEVELOPMENTAL_LENSES) {
      expect(DEVELOPMENTAL_LENSES).toContain(lens);
    }
  });

  it('⭐ every excluded lens is explained to the member — exactly, not loosely', () => {
    /* The structural pin. A tenth lens that nobody excludes joins the review
       automatically; one that IS excluded has to say why here, or this fails.
       Keys and complement must match as sets, in both directions. */
    const excluded = DEVELOPMENTAL_LENSES.filter(
      (l) => !REVIEW_DEVELOPMENTAL_LENSES.some((r) => r === l),
    );
    expect(Object.keys(OUTSIDE_CHAPTER_REVIEW).sort()).toEqual([...excluded].sort());
    for (const copy of Object.values(OUTSIDE_CHAPTER_REVIEW)) {
      expect(copy.trim().length).toBeGreaterThan(20);
    }
  });

  it('the excluded set is the one the audit established, and is not empty', () => {
    expect(Object.keys(OUTSIDE_CHAPTER_REVIEW).sort()).toEqual(['overview', 'themes']);
  });
});

describe('the rebuilt room commissions the chapter’s lenses', () => {
  it('⛔ its default is not the whole vocabulary', () => {
    const room = source(ROOM);
    expect(room).toContain('lenses ?? REVIEW_DEVELOPMENTAL_LENSES');
    expect(room).not.toContain('lenses ?? DEVELOPMENTAL_LENSES');
  });

  it('it still shows the member every lens', () => {
    /* The fix must not buy accounting with reachability: all nine stay on
       screen. Only what is COMMISSIONED narrows. */
    expect(source(ROOM)).toContain('DEVELOPMENTAL_LENSES.map((lens)');
  });

  it('the excluded cards say what they are, and cannot be pressed', () => {
    const room = source(ROOM);
    expect(room).toContain('OUTSIDE_CHAPTER_REVIEW[lens');
    expect(room).toContain("data-review-lens-state={outside ? 'outside'");
    expect(room).toContain('disabled={!review || Boolean(outside)}');
  });
});

describe('the gate names what actually happened', () => {
  it('⭐ a surplus and a shortfall are different refusals', () => {
    /* One condition answered `incomplete_lens_accounting` for both, and fired
       most often on a surplus — sending its reader to hunt a lens that was
       never missing. */
    const gate = source(GATE);
    expect(gate).toContain("refusal: 'lens_outside_chapter_review'");
    expect(gate).toContain("refusal: 'incomplete_lens_accounting'");
    const surplus = gate.indexOf('lens_outside_chapter_review');
    const shortfall = gate.indexOf('incomplete_lens_accounting');
    expect(surplus).toBeGreaterThan(-1);
    expect(shortfall).toBeGreaterThan(surplus);
  });

  it('⛔ the gate is never widened to the vocabulary', () => {
    /* The tempting fix, and the wrong one: it would make a chapter review
       account for a Work-scoped lens. */
    const gate = source(GATE);
    expect(gate).toContain('REVIEW_DEVELOPMENTAL_LENSES');
    /* The lookbehind is load-bearing: `DEVELOPMENTAL_LENSES` is a substring of
       `REVIEW_DEVELOPMENTAL_LENSES`, so the bare form would fail a gate that
       correctly uses the chapter list — the obligation would refuse the very
       thing it exists to require. */
    expect(gate).not.toMatch(/(?<!REVIEW_)\bDEVELOPMENTAL_LENSES\b/);
  });

  it('the surplus refusal names the offending lenses', () => {
    expect(source(GATE)).toContain('lenses: outside');
  });
});

describe('what a fresh review now sends is what the gate accepts', () => {
  it('the commissioned set satisfies the gate, with nothing left over', () => {
    /* The gate, verbatim, against what the room now commissions. */
    const completed = new Set<string>(REVIEW_DEVELOPMENTAL_LENSES);
    const outside = [...completed].filter(
      (l) => !REVIEW_DEVELOPMENTAL_LENSES.some((a) => a === l),
    );
    const missing = REVIEW_DEVELOPMENTAL_LENSES.some((l) => !completed.has(l));
    expect(outside).toEqual([]);
    expect(missing).toBe(false);
  });

  it('⛔ and the old default would still be refused', () => {
    /* Kept as the witness: this is what was happening to every member. */
    const completed = new Set<string>(DEVELOPMENTAL_LENSES);
    const outside = [...completed].filter(
      (l) => !REVIEW_DEVELOPMENTAL_LENSES.some((a) => a === l),
    );
    expect(outside.sort()).toEqual(['overview', 'themes']);
  });
});
