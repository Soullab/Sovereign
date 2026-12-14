/** The exact words the writer marked, by PLACE rather than by wording, so a repeated phrase is the one they touched. */
import { locateUniquePassage } from '@/lib/writersStudio/rebuild/editorialCollaboration';

export interface PickedWords { sectionId: string; start: number; end: number; text: string }

/** Offsets are code points, as every held passage in the Studio is. Surrounding blank space is not part of the passage. */
export function wordsAt(body: string, from: number, to: number): { start: number; end: number; text: string } | null {
  let a = Math.max(0, Math.min(from, to));
  let b = Math.min(body.length, Math.max(from, to));
  while (a < b && /\s/.test(body[a])) a += 1;
  while (b > a && /\s/.test(body[b - 1])) b -= 1;
  if (a >= b) return null;
  const start = Array.from(body.slice(0, a)).length;
  const text = body.slice(a, b);
  return { start, end: start + Array.from(text).length, text };
}

const onlyOnce = (body: string, text: string): boolean => {
  const first = body.indexOf(text);
  return first >= 0 && body.indexOf(text, first + 1) < 0;
};

/** The Studio keeps a passage by its wording, so words that appear twice cannot be kept alone: an edit could land on the wrong one.
    They bring their own sentence with them, or failing that their paragraph, and that is what the writer is shown and MAIA is given. */
export function tellable(body: string, words: { start: number; end: number; text: string }): { start: number; end: number; text: string } | null {
  if (onlyOnce(body, words.text)) return words;
  const points = Array.from(body);
  const from = points.slice(0, words.start).join('').length;
  const to = from + words.text.length;
  const before = body.slice(0, from);
  const after = body.slice(to);
  const sentenceFrom = Math.max(0, ...Array.from(before.matchAll(/[.!?…]["”’')\]]*\s+|\n+/g), (m) => m.index! + m[0].length));
  const closed = /[.!?…]["”’')\]]*$/.test(words.text);
  const sentenceEnd = closed ? null : /[.!?…]["”’')\]]*(?=\s|$)|\n/.exec(after);
  const sentenceTo = closed ? to : sentenceEnd ? to + sentenceEnd.index + (sentenceEnd[0] === '\n' ? 0 : sentenceEnd[0].length) : body.length;
  const paragraphFrom = before.lastIndexOf('\n') + 1;
  const paragraphEnd = after.indexOf('\n');
  for (const [a, b] of [[sentenceFrom, sentenceTo], [paragraphFrom, paragraphEnd < 0 ? body.length : to + paragraphEnd]] as const) {
    const wider = wordsAt(body, a, b);
    if (wider && onlyOnce(body, wider.text)) return wider;
  }
  return null;
}

/** The held words where they stand now: the same place when it still reads the same, otherwise their only occurrence. */
export function placeNow(body: string, picked: PickedWords): { start: number; end: number } | null {
  if (Array.from(body).slice(picked.start, picked.end).join('') === picked.text) return { start: picked.start, end: picked.end };
  return locateUniquePassage(body, picked.text) ?? null;
}

/** One end of a page selection as a position in the section's text. The editor labels every drawn piece with its place. */
function positionOf(editor: HTMLElement, node: Node, offset: number): number | null {
  const labelled = (n: Node | null): HTMLElement | null =>
    (n instanceof HTMLElement ? n : n?.parentElement ?? null)?.closest<HTMLElement>('[data-j7-normalized-start]') ?? null;
  if (node.nodeType !== Node.TEXT_NODE) {
    const next = node.childNodes[offset] ?? null;
    if (next instanceof HTMLElement && editor.contains(next)) {
      const own = next.matches('[data-j7-normalized-start]') ? next : next.querySelector<HTMLElement>('[data-j7-normalized-start]');
      if (own) return Number(own.dataset.j7NormalizedStart);
    }
    const before = node.childNodes[offset - 1] ?? node;
    const own = labelled(before);
    return own && editor.contains(own) ? Number(own.dataset.j7NormalizedEnd) : null;
  }
  const own = labelled(node);
  if (!own || !editor.contains(own)) return null;
  const walk = document.createTreeWalker(own, NodeFilter.SHOW_TEXT);
  let at = Number(own.dataset.j7NormalizedStart);
  for (let piece = walk.nextNode(); piece; piece = walk.nextNode()) {
    if (piece === node) return at + offset;
    at += piece.textContent?.length ?? 0;
  }
  return null;
}

export function wordsFromEditor(editor: HTMLElement, range: Range, body: string): { start: number; end: number; text: string } | null {
  // A page stored with \r\n is drawn with \n; positions then differ, so only an exact, unique match is trusted.
  if (!body.includes('\r')) {
    const from = positionOf(editor, range.startContainer, range.startOffset);
    const to = positionOf(editor, range.endContainer, range.endOffset);
    if (from !== null && to !== null && Number.isFinite(from) && Number.isFinite(to)) {
      const exact = wordsAt(body, from, to);
      if (exact) return exact;
    }
  }
  const text = range.toString().trim();
  const only = text ? locateUniquePassage(body, text) : null;
  return only ? { start: only.start, end: only.end, text } : null;
}

/** What the writer plainly asked for, in their own words. Only unmistakable requests; everything else is simply conversation,
    and MAIA reads it as such. */
export function plainRequest(words: string): 'wording' | 'teaching' | 'conversation' {
  const said = words.toLowerCase().replace(/[’]/g, "'");
  if (/\b(don't|do not|without|not)\b[^.?!]{0,24}\b(edit|rewrit\w*|reword\w*|rephras\w*|chang\w*|suggest\w*)\b/.test(said)) return 'conversation';
  if (/\bteach me\b|\bwhat(?:'s| is) the craft\b|\bexplain the craft\b/.test(said)) return 'teaching';
  if (/\b(show|give|offer|suggest|try|write) (me )?(an?|some|your|another|a few|two|three|one)?\s*(other |different |possible )?(edits?|revisions?|rewrites?|versions?|alternatives?|options?|wording|ways? (to|of) (say|put|phras|writ)\w*)\b/.test(said)
    || /\b(how else|another way|other ways?|better way|different way)\b[^.?!]{0,30}\b(say|put|phrase|write|word)\b/.test(said)
    || /^(please |can you |could you |would you |will you )?(please )?(rewrite|reword|rephrase|tighten|polish|edit|revise|shorten|simplify|trim)\b/.test(said)) return 'wording';
  return 'conversation';
}
