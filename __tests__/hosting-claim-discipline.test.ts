/**
 * The repository may not assert privacy from AI providers that it does not have.
 *
 * THE DEFECT, and why a test rather than a note.
 * `CLAUDE.md` carried "No third party sits between users and their data" under Why
 * This Architecture. MAIA's inference goes to Anthropic, which receives the context
 * needed for the request, so the claim was false.
 *
 * Because CLAUDE.md is loaded into every session, the error propagated: on
 * 2026-12-16 a session repeated it to the founder as a Live claim while advising on
 * public positioning. The founder caught it; the file did not.
 *
 * That is the argument for pinning it. A corrected paragraph can be reverted,
 * paraphrased, or reintroduced in a neighbouring file by someone who never saw the
 * correction — which is exactly how the claim survived this long. A test goes red.
 *
 * WHAT THIS PROVES: the two member-facing surfaces that carried the claim no longer
 * assert blanket third-party absence, and name provider involvement.
 * WHAT IT DOES NOT PROVE: that provider retention is documented accurately, or that
 * any export or erasure scope is complete. Those are their own evidence
 * (docs/programme/F5_ERASURE_TRACE_ADJUDICATION_2026-09-17.md).
 */
import { describe, it, expect } from '@jest/globals';
import { readFileSync, existsSync } from 'fs';
import path from 'path';

const root = (rel: string) => path.resolve(__dirname, '..', rel);

const SURFACES = ['CLAUDE.md', 'app/accounted-for/page.tsx'];

/**
 * Strip the correction note before scanning for banned phrasings.
 *
 * The note quotes the withdrawn claim verbatim, so a raw scan fails the file
 * precisely because it documents its own compliance. The repo has met this before
 * — C21 in the Circles verifier failed on a page that said "nothing here reads
 * circle_invites" — and solved it the same way: strip the prose that describes the
 * absence before asserting the absence. The quotation must stay; the correction is
 * worthless if nobody can see what was corrected.
 */
const withoutHistoricalQuotation = (text: string) =>
  text.replace(/⚠️ \*\*Corrected 2026-12-16\.\*\*[\s\S]*?typo\./g, '');

/** Phrasings that assert no third party is involved at all. */
const BLANKET_CLAIMS = [
  /No third party sits between users and their data/i,
  /no third part(y|ies)[^.\n]{0,40}between you and your data/i,
];

describe('no surface asserts blanket third-party absence', () => {
  for (const rel of SURFACES) {
    it(`${rel} makes no blanket no-third-party claim`, () => {
      if (!existsSync(root(rel))) return; // surface may be removed; absence is not a claim
      const text = withoutHistoricalQuotation(readFileSync(root(rel), 'utf8'));
      for (const claim of BLANKET_CLAIMS) {
        expect({ surface: rel, asserts: claim.test(text) }).toEqual({
          surface: rel,
          asserts: false,
        });
      }
    });
  }
});

describe('/accounted-for does not claim complete export or erasure', () => {
  const page = withoutHistoricalQuotation(
    readFileSync(root('app/accounted-for/page.tsx'), 'utf8'),
  ).replace(/\/\/.*$/gm, ''); // strip the correction comment, per C21

  it('does not promise export of all their data', () => {
    expect(page).not.toMatch(/export all their data/i);
  });

  it('does not present export and delete as Live', () => {
    const block = page.slice(page.indexOf("name: 'Export and delete'"));
    expect(block.slice(0, 400)).toMatch(/layer: 'partial'/);
  });

  it('says plainly that complete erasure is not established', () => {
    expect(page.replace(/\s+/g, ' ')).toMatch(/Complete erasure is not established/);
  });
});

describe('CLAUDE.md names provider involvement where it describes hosting', () => {
  const text = readFileSync(root('CLAUDE.md'), 'utf8');

  it('says external providers receive request context', () => {
    // Tolerant of markdown wrapping: the claim must be present, not on one line.
    expect(text.replace(/\s+/g, ' ')).toMatch(
      /external AI providers, including Anthropic, which receive the context needed/,
    );
  });

  it('does not present air-gapped local-only operation as a capability', () => {
    const flat = withoutHistoricalQuotation(text).replace(/\s+/g, ' ');
    expect(flat).not.toMatch(/Complete air-gap capability/i);
    expect(flat).toMatch(/Air-gapped local-only operation is a DIRECTION, not a capability/);
  });

  it('keeps the correction visible rather than silently replacing the claim', () => {
    // A quiet edit would let the same claim return without anyone knowing it had been
    // made and withdrawn once already.
    expect(text).toMatch(/Corrected 2026-12-16/);
  });
});
