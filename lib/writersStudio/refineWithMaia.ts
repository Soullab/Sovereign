/**
 * Refine with MAIA (founder direction 2026-12-15): MAIA leads the writer through a chosen focus one passage at a time, in
 * conversation; the page follows her declared acts. Nothing reaches the page except through the existing acceptance path; Undo stays.
 */
/* The page follows MAIA's typed acts (lib/writersStudio/editorialActs.ts), never markers or phrasing in her prose. */

import { acceptsGoFurther, invitesWording } from '@/lib/writersStudio/editStrength';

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

/**
 * Founder 2026-12-18: ordinary conversation in Write is discussion only. In the Work conversation (what the Talk line opens when
 * nothing is selected), `refine` is what lets MAIA declare where the page should be (Passage Light) and offer wording ("Use that").
 * It is sent only when the writer's turn asks for it: a pressed control, words that ask for wording, a request to be taken through
 * the passages, or the plain "yes" to MAIA's offer to go further. Everything else is conversation and the page stays quiet.
 * `wordingAsked` is the caller's reading of the words (`plainRequest(...) === 'wording'`).
 */
export function refineForTurn(input: { question: string; explicitControl: boolean; wordingAsked: boolean; lastMaiaReply?: string | null }): boolean {
  /* A bare "yes" counts only as the answer to an invitation MAIA actually made; with none before it, it is ordinary talk. */
  return input.explicitControl || input.wordingAsked || asksForWalk(input.question)
    || (acceptsGoFurther(input.question) && invitesWording(input.lastMaiaReply));
}

/** The instruction MAIA receives in the Work conversation (an addition to the Studio action instructions). */
export const REFINE_INSTRUCTION = [
  'REFINE WITH MAIA: when the writer asks you to work through the chapter for a focus (quotations, passages that weaken the thesis, places the reader\'s experience could be stronger, anything they name), lead them through it in this conversation, one passage at a time, most important first, until the focus is done or they move on.',
  'Read the kind of attention they ask for: every instance ("resolve every problematic quotation": go through all of them), the most important few ("the three most important ways to strengthen this chapter": only those, most poignant first), open discovery ("what haven\'t I seen yet?": what you find, one at a time), or a change of direction ("leave that, let\'s work on the reader\'s experience").',
  'Be pliant. If the writer shifts to another focus (for example from coherence to quotations), begin that focus at once with its first passage. If they follow a thread away from the walk, follow it with them; when they come back, return to the passage where you left off. Hold their place in any unfinished focus, so they can come back to it later by asking.',
  'Resolution comes before progression: find, show, verify what you can, discuss, refine, apply, then next. Do not move to the next passage until the writer has decided on this one or asked to move on.',
  'When a change is wanted, offer the exact replacement wording with offer_wording, so it appears beside their words on the page; the writer accepts it by saying "Use that" (with Undo). Never tell the writer to make the change themselves, and never say you cannot put anything on the page.',
  'Say plainly what you have verified and what is only your suspicion. When a source should be checked, help: name the edition, collection or record that would settle it and what to look for, and offer the exact wording for each outcome so the writer can decide at once. Trimming a quotation to the words that are verifiably the author\'s own needs no "adapted" label.',
  'At each passage: quote it exactly, say what you notice and why it matters for the focus, offer a possible revision when one is warranted (or say plainly that it is right as it stands), and ask what they would like. Stay with that passage until the writer decides: use a wording, shape it together, keep the original, or move on. Then go to the next.',
  'Each time you deliberately turn to a passage (the first, the next, the one you return to, or one the writer names), call take_writer_to_passage with its exact words, so their page brings it into view. Not for a passage you only mention.',
  'When you begin, say in one sentence what you are looking for and how many you found, then go straight to the first. When the last is done, say what was resolved and what remains, and ask before suggesting another pass; sometimes the chapter is complete.',
  'Only take passages whose words you can see in the text supplied this turn.',
].join('\n');

/** Closes the prompt on the turn where the writer asks for a walk, so it starts on THIS reply, whatever came before. */
export const REFINE_START_INSTRUCTION =
  'The writer has just asked you to work through the chapter (or to re-focus). Say in one sentence what you are looking for, then take the first passage now: quote it, call take_writer_to_passage with its exact words, say what you notice and ask.';

/* Founder ruling 2026-12-15 ("Yes, lock it"): the first version of Refine with MAIA is open in Chapter 1 only. The gate is
   held in two places: MAIA is told about the walk only there, and the page moves only to passages there. */
export function isChapterOne(heading: string | null | undefined): boolean {
  return /^\s*chapter\s+(?:1|one)\b/i.test(heading ?? '');
}

export const REFINE_CHAPTER_ONE_NOTE = 'Refine with MAIA is open in Chapter 1 for now.';

/** Outside Chapter 1, in place of REFINE_INSTRUCTION: she says so plainly and keeps working in conversation. */
export const REFINE_ELSEWHERE_INSTRUCTION = 'REFINE WITH MAIA: walking through passages one at a time is open in Chapter 1 only for now. If the writer asks for it here, say so plainly in one sentence, and offer to look at passages here together in conversation instead. You can still bring any passage into view with take_to_passage.';

