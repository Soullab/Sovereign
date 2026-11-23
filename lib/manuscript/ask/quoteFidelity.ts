/**
 * WS-WORK-CONTINUITY · A2 — mechanical quote fidelity (pure).
 *
 * A prompt cannot be falsified; this can. Any span MAIA puts in quotation marks that is at least
 * QUOTE_FLOOR characters long must occur (whitespace/quote-style normalised) in text she was actually
 * given this turn, or in the conversation's own words. ⛔ This checks that a QUOTE EXISTS in the sources.
 * It does not check that her claim ABOUT the quote is true, and it does not check paraphrase or counts.
 */
export const QUOTE_FLOOR = 25;

const norm = (s: string): string => s
  /* ⭐ U+00AD SOFT HYPHEN and U+2011 NON-BREAKING HYPHEN are stripped/folded with the
     zero-widths because a DOCX import carries them INSIDE words, invisibly. Without
     this a FAITHFUL quote of the author's own imported sentence is reported as
     ungrounded — observed on Elemental Alchemy, 2026-11-23. They are typography,
     never wording, so folding them narrows nothing a reader could see. */
  .normalize('NFKC').replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, '').replace(/[*_`~]/g, '')
  .replace(/[‘’‛]/g, "'").replace(/[“”‟]/g, '"')
  .replace(/[–—‑]/g, '-').replace(/…/g, '...').replace(/\.\s\.\s\./g, '...').replace(/--+/g, '-').replace(/[\[\]]/g, '')
  .replace(/\s+/g, ' ').trim().toLowerCase();

/** Spans inside straight or curly double quotes. Single quotes are skipped (apostrophes make them ambiguous). */
export function quotedSpans(answer: string): string[] {
  const out: string[] = [];
  /* An ODD number of straight quotes (inches, a stray mark) cannot be paired reliably and would turn MAIA's own prose into a "quote":
     only curly-paired and straight spans of a balanced answer are examined. */
  const straight = (answer.match(/"/g) ?? []).length;
  const pattern = straight % 2 === 1 ? /“([^“”]{1,2000})”/g : /["“]([^"“”]{1,2000})["”]/g;
  for (const m of answer.matchAll(pattern)) out.push(m[1]);
  for (const m of answer.matchAll(/«([^«»]{1,2000})»/g)) out.push(m[1]);
  // block quotes: consecutive `>` lines are one quoted span
  for (const m of answer.matchAll(/(?:^>[^\n]*(?:\n|$))+/gm)) out.push(m[0].replace(/^>\s?/gm, ''));
  return out;
}

export interface FidelityResult { readonly ok: boolean; readonly ungrounded: readonly string[] }

export function checkQuoteFidelity(answer: string, sources: readonly string[]): FidelityResult {
  const hay = sources.map(norm).join('\n');
  const ungrounded: string[] = [];
  for (const span of quotedSpans(answer)) {
    const n = norm(span).replace(/^\.\.\.|\.\.\.$/g, '').trim();
    if (n.length < QUOTE_FLOOR) continue;
    // an ellipsis inside a quote splits it into fragments, each of which must be grounded
    /* Founder walk 2026-12-15: a quotation that stops mid-sentence ends with MAIA's own full stop or comma, where the text
       goes on; edge punctuation is not wording, so it is set aside before the match. Every word must still be found. */
    const parts = n.split(/\s*\.\.\.\s*/).map((p) => p.replace(/^[\s.,;:!?'"]+|[\s.,;:!?'"]+$/g, '')).filter((p) => p.length >= QUOTE_FLOOR);
    if (parts.some((p) => !hay.includes(p))) ungrounded.push(span);
  }
  return { ok: ungrounded.length === 0, ungrounded };
}

export const NO_TEXT_ANSWER =
  'I started to quote wording that is not in the text I have in front of me, so I won’t. '
  + 'If you tell me where to look, or let me read the passage again, I can answer from the page itself.';

export const CORRECTION_NOTE =
  'CORRECTION: your previous draft put these quotations in quotation marks, but they do not appear in the text you were given: '
  + 'QUOTES. Answer again. Quote only words that appear in the supplied text or in this conversation; otherwise paraphrase, or say you do not have the text.';

/** Founder 2026-12-15 ("fix it"): a whole-book answer was discarded twice because some quoted wording was not in the text
    word for word, and the writer saw nothing. Keep her answer; take the quotation marks off any wording that cannot be
    found, and say plainly that those words are hers. Nothing she writes is then presented as a quotation of the writer. */
export const PARAPHRASE_MARK = ' (MAIA’s paraphrase)';

export function markUngrounded(answer: string, ungrounded: readonly string[]): string {
  let out = answer;
  for (const span of ungrounded) {
    for (const [open, close] of [['“', '”'], ['"', '"'], ['«', '»']] as const) {
      out = out.split(`${open}${span}${close}`).join(`${span}${PARAPHRASE_MARK}`);
    }
  }
  // a block quote that could not be found: its lines lose the quote marker and gain the plain note
  out = out.replace(/(?:^>[^\n]*(?:\n|$))+/gm, (block) => {
    const body = block.replace(/^>\s?/gm, '');
    return ungrounded.includes(body) ? `${body.replace(/\n$/, '')}${PARAPHRASE_MARK}\n` : block;
  });
  return out;
}
