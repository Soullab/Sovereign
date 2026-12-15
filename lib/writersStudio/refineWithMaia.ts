/**
 * Refine with MAIA (founder direction 2026-12-15): MAIA leads the writer through a chosen focus one passage at a time, in
 * conversation; the page follows her. Nothing reaches the page except through the existing acceptance path; Undo stays.
 */
import { locateAnchor } from '@/lib/writersStudio/developmentPlan';

/** Founder direction 2026-12-15 ("It doesn't focus me, guide me, direct me… ChatGPT can do it simply one issue at a time"): the
    walk is a conversation. MAIA leads, one passage at a time; the page follows her only when she deliberately moves on, by one
    marker [[studio:walk-at:SECTIONID|N/M|exact words]]. No list, no bar, no Begin, no selecting by hand. */
export type WalkMove = { sectionId: string; at: number; of: number | null; words: string; quoted?: string[] };

const WALK_AT = /\[\[\s*studio\s*:\s*walk-at\s*:\s*([A-Za-z0-9_-]{1,52})\s*\|\s*(\d{1,2})\s*(?:\/\s*(\d{1,2}|\?))?\s*\|\s*([^\]]{8,420}?)\s*\]\]/g;

/** The passage MAIA moved to in one reply (the last marker, if she wrote more than one). */
export function parseWalkAt(body: string): WalkMove | null {
  let move: WalkMove | null = null;
  for (const m of body.matchAll(WALK_AT)) {
    const words = m[4].trim().replace(/^["“]|["”]$/g, '').trim();
    const at = Number(m[2]);
    const of = m[3] && m[3] !== '?' ? Number(m[3]) : null;
    if (words.length >= 8 && words.length <= 360 && at >= 1 && (of === null || of >= at)) move = { sectionId: m[1], at, of, words };
  }
  return move;
}

/** Whether her words still stand on the page exactly once. */
export function moveFound(move: WalkMove, bodyOf: (sectionId: string) => string | undefined): boolean {
  const body = bodyOf(move.sectionId);
  return body !== undefined && locateAnchor(body, move.words).ok;
}

/** Founder walk 2026-12-15: MAIA did not write her marker, so the page did not follow. The passage she turns to is the first
    passage she quotes; the Studio follows that quotation when it stands exactly once in the chapter. */
export function quotedSpans(body: string): string[] {
  const out: string[] = [];
  for (const m of body.matchAll(/[“"]([^“”"\n]{20,360})[”"]/g)) out.push(m[1].trim().replace(/^[\s—–-]+|[\s—–-]+$/g, ''));
  return out;
}

/** A message the writer sends to MAIA, not words for the manuscript: never offered for placing on the page. */
export function isRequestToMaia(message: string): boolean {
  const t = message.normalize('NFKC').trim().toLowerCase();
  return t.endsWith('?') || asksForWalk(t)
    || /^(?:let'?s|let us|take me|show me|find|look|help|please|can you|could you|would you|will you|what|how|why|where|which|tell me|go to|next|use that|use it|keep|move on|now|ok|okay|yes|no)\b/.test(t.replace(/[’]/g, "'"));
}

/** Founder walk 2026-12-15: the writer asks to be taken through passages for a focus ("one at a time", "take me through"). */
export function asksForWalk(message: string): boolean {
  const t = message.normalize('NFKC').toLowerCase();
  return /\bone (?:at a time|by one)\b|\b(?:take|walk|lead|guide) me through\b|\bgo through (?:them|each|every|all)\b/.test(t);
}

/** The instruction MAIA receives in the Work conversation (an addition to the Studio action instructions). */
export const REFINE_INSTRUCTION = [
  'REFINE WITH MAIA: when the writer asks you to work through the chapter for a focus (quotations, passages that weaken the thesis, places the reader\'s experience could be stronger, anything they name), lead them through it in this conversation, one passage at a time, most important first, until the focus is done or they move on.',
  'Read the kind of attention they ask for: every instance ("resolve every problematic quotation": go through all of them), the most important few ("the three most important ways to strengthen this chapter": only those, most poignant first), open discovery ("what haven\'t I seen yet?": what you find, one at a time), or a change of direction ("leave that, let\'s work on the reader\'s experience").',
  'Be pliant. If the writer shifts to another focus (for example from coherence to quotations), begin that focus at once with its first passage. If they follow a thread away from the walk, follow it with them; when they come back, return to the passage where you left off. Hold their place in any unfinished focus, so they can come back to it later by asking.',
  'Resolution comes before progression: find, show, verify what you can, discuss, refine, apply, then next. Do not move to the next passage until the writer has decided on this one or asked to move on.',
  'When a change is wanted, write the exact replacement wording for that passage in full, ready to use, as your example in the Studio\'s usual way (the example line, then the wording), so "Use that" can find it. The Studio can place it: when the writer says "Use that", it goes onto their page beside their own words for them to accept, with Undo. Never tell the writer to make the change themselves, and never say you cannot put anything on the page.',
  'Say plainly what you have verified and what is only your suspicion. When a source should be checked, help: name the edition, collection or record that would settle it and what to look for, and offer the exact wording for each outcome so the writer can decide at once. Trimming a quotation to the words that are verifiably the author\'s own needs no "adapted" label.',
  'At each passage: quote it exactly, say what you notice and why it matters for the focus, offer a possible revision when one is warranted (or say plainly that it is right as it stands), and ask what they would like. Stay with that passage until the writer decides: use a wording, shape it together, keep the original, or move on. Then go to the next.',
  'Each time you deliberately turn to a passage of the walk (the first, the next, or the one you return to), end your reply with ONE marker on its own line: [[studio:walk-at:SECTIONID|N/M|an exact sentence from that passage]], N being its place and M how many you found (? if not yet known), with the section id from the text you were given and words copied exactly. The writer\'s page then shows that passage. Never write the marker for a passage you only mention.',
  'When you begin, say in one sentence what you are looking for and how many you found, then go straight to the first. When the last is done, say what was resolved and what remains, and ask before suggesting another pass; sometimes the chapter is complete.',
  'The same holds outside a walk: whenever the two of you deliberately turn to work on one particular passage (a sentence to polish, a premise to question, a paragraph to strengthen), end with that one marker, written 1/1, so the page brings it into view.',
  'Only take passages whose words you can see in the text supplied this turn.',
].join('\n');

/** Closes the prompt on the turn where the writer asks for a walk, so it starts on THIS reply, whatever came before. */
export const REFINE_START_INSTRUCTION =
  'THIS TURN STARTS (OR RE-FOCUSES) A WALK. Say in one sentence what you are looking for and how many passages you found, then take the first one now, and end with its [[studio:walk-at:…]] marker, even if earlier in this conversation you discussed passages without markers.';

/* Founder ruling 2026-12-15 ("Yes, lock it"): the first version of Refine with MAIA is open in Chapter 1 only. The gate is
   held in two places: MAIA is told about the walk only there, and the page moves only to passages there. */
export function isChapterOne(heading: string | null | undefined): boolean {
  return /^\s*chapter\s+(?:1|one)\b/i.test(heading ?? '');
}

export const REFINE_CHAPTER_ONE_NOTE = 'Refine with MAIA is open in Chapter 1 for now.';

/** Outside Chapter 1, in place of REFINE_INSTRUCTION: she says so plainly and keeps working in conversation. */
export const REFINE_ELSEWHERE_INSTRUCTION = 'REFINE WITH MAIA: walking through passages one at a time is open in Chapter 1 only for now. If the writer asks for it here, say so plainly in one sentence, and offer to look at passages here together in conversation instead. Do not write walk markers.';

