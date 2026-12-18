/**
 * The writer's names for how far an edit may go: the words on the Edit strength slider (More, then Preferences).
 *
 * Walk 2026-12-03 (#1800 comment 7395748757, item 1): a refusal told the writer their "Line" latitude was exceeded and
 * to change "Revision latitude", while the only control they can find is "Edit strength", marked Light to Heavy. It
 * took three trips to Preferences to get a proposal. Anything the writer READS about this setting uses these names.
 * The internal band names (`LATITUDE_BANDS[..].label`: Touch, Line, Passage, Shape, Open) stay internal.
 */
import type { EditorialLatitude } from '@/lib/manuscript/editorialScope/contract';

export const EDIT_STRENGTH_LABEL: Readonly<Record<EditorialLatitude, string>> = {
  1: 'Light',
  2: 'Careful',
  3: 'Moderate',
  4: 'Substantial',
  5: 'Heavy',
};

/** Where the writer changes it, as the screen names it. */
export const EDIT_STRENGTH_WHERE = 'Edit strength at the top of this conversation';

/** MAIA's proposal was bigger than the writer's setting allows, and a stronger setting would allow it. */
export function editTooStrongMessage(current: EditorialLatitude, needed: EditorialLatitude): string {
  return `That edit was bigger than your Edit strength allows. It is set to “${EDIT_STRENGTH_LABEL[current]}”; this one would need `
    + `“${EDIT_STRENGTH_LABEL[needed]}.” Nothing was changed. You can change ${EDIT_STRENGTH_WHERE}, then ask again.`;
}

/** The same, when no stronger setting is known to allow it. */
export function editTooStrongNoFitMessage(current: EditorialLatitude): string {
  return `That edit was bigger than your Edit strength (“${EDIT_STRENGTH_LABEL[current]}”) allows. Nothing was changed. `
    + `You can change ${EDIT_STRENGTH_WHERE}, then ask again.`;
}

/**
 * Founder 2026-12-15: "Edit Strength should be a default writing preference, not an obstacle to an explicitly requested
 * creative exploration." When MAIA's proposal goes past the writer's setting, she asks whether to go further, in the
 * conversation, instead of sending the writer to Preferences. Nothing changes: the writer's own "yes" asks again at the
 * strength that would fit, for that one request only (the saved preference is untouched), and the result is still only
 * a proposal they accept with "Use it" and can undo.
 */
export function editFurtherOffer(current: EditorialLatitude, needed: EditorialLatitude): string {
  const word = needed >= 4 ? 'rewrite' : 'edit';
  return `This would take us beyond a ${EDIT_STRENGTH_LABEL[current].toLowerCase()} edit. Shall we explore a more `
    + `${EDIT_STRENGTH_LABEL[needed].toLowerCase()} ${word} and see how it feels? Say yes, and I’ll show it to you; `
    + 'nothing changes on your page unless you choose it.';
}

const GO_FURTHER = new Set([
  'yes', 'yes please', 'yes let s', 'yes let s see', 'yes let s try', 'yes show me', 'yes explore it', 'yes go further',
  'let s', 'let s see', 'let s try', 'let s explore', 'let s explore it', 'let s go further', 'let s try it',
  'show me', 'explore it', 'go further', 'go ahead', 'try it', 'sure', 'ok', 'okay', 'please do', 'do it',
]);
/**
 * Is this send the writer SPEAKING, rather than pressing a control that names a particular act?
 *
 * ⭐ Founder 2026-12-15 made the writer's own short "yes" the answer to MAIA's offer to go further. The first wiring accepted
 * it only when the send carried NO options at all (`!requestOptions`), which is true of one path: the legacy editorial box.
 * ⛔ Every send from the conversation panel and the quiet Talk line carries options (at least `proposalPolicy: 'allow'`), so
 * the yes was treated as an ordinary new message, sent at the saved strength, and MAIA answered with an example in chat and
 * asked the writer to "widen that" (founder walk 2026-12-17, Elemental Alchemy · Disclaimer ¶2).
 *
 * "Plain" means the options name no act of their own. A chip or button that asks for wording, teaching, a named passage act
 * or an arrival/example origin is an explicit request and is never mistaken for a "yes" (the GO_FURTHER phrases are short and
 * none of the chip labels is among them, but the options are the stronger signal).
 */
export interface SendOptionsShape {
  proposalPolicy?: string; proposalRequested?: boolean; displayText?: string; turnShape?: string;
  teachingAnchor?: unknown; passageAct?: unknown; origin?: unknown; exampleOrigin?: unknown;
}
export function isPlainSpokenRequest(options: SendOptionsShape | undefined): boolean {
  if (!options) return true;
  return options.proposalPolicy !== 'reply_only'
    && !options.proposalRequested
    && !options.displayText
    && (options.turnShape === undefined || options.turnShape === 'conversation')
    && !options.teachingAnchor
    && !options.passageAct
    && !options.origin
    && !options.exampleOrigin;
}

/**
 * Founder 2026-12-18: ordinary conversation in Write, including about a selected passage, is discussion only and the page
 * stays quiet. Suggested wording, Passage Light, "Use that" and "Undo" come with an explicit request: a control or words that
 * ask for wording, teaching or a named passage act, or the writer's plain "yes" to MAIA's offer to go further.
 *
 * Every send from the quiet Talk line and the conversation panel carries `proposalPolicy: 'allow'`, and the server adds no
 * discussion-only note under 'allow', so MAIA could offer wording on a turn that only asked to think. This marks such a plain
 * spoken turn `reply_only`. Sends with no options (the legacy editorial box) are left as they were. Pure; never mutates.
 */
export function ordinaryTalkOptions<T extends SendOptionsShape>(options: T | undefined, typed: string, invited = false): T | undefined {
  if (!options) return options;
  /* A plain "yes" is a request only when MAIA's last words actually invited one (`invited`). A yes with nothing before it is ordinary talk. */
  if (!isPlainSpokenRequest(options) || (invited && acceptsGoFurther(typed))) return options;
  return { ...options, proposalPolicy: 'reply_only' } as T;
}

/**
 * Did MAIA's last reply end by inviting the writer to see wording or go further? ("Shall we explore a version of this together?",
 * "Would you like me to suggest a revision?"). Only then does the writer's bare "yes" count as asking for wording (founder 2026-12-18:
 * a standalone yes triggers no edit). Deliberately narrow: a missed invitation leaves the yes as ordinary talk, which is the safe side.
 */
export function invitesWording(reply: string | null | undefined): boolean {
  if (!reply) return false;
  const tail = reply.trim().split(/(?<=[.!?])\s+/).pop() ?? '';
  if (!/\?["”’')\]]*$/.test(tail)) return false;
  const asks = /\b(shall we|would you like|do you want|want me to|should i|can i|could i|may i|like me to|care to|are you ready to)\b/i.test(tail);
  const aboutWording = /\b(explore|try|look at|see|offer|suggest|draft|rewrite|rework|revise|revision|wording|version|edit|go further|go deeper)\b/i.test(tail);
  return asks && aboutWording;
}

/** The writer's own short "yes" to that offer. Anything longer, any question or negation, is an ordinary new message. */
export function acceptsGoFurther(message: string): boolean {
  if (message.length > 40 || message.includes('?')) return false;
  const words = message.normalize('NFKC').toLowerCase()
    .replace(/[‘’']/g, ' ').replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/(?:\s+(?:please|thanks|thank you))+$/, (m) => (m.trim() === 'please' ? ' please' : '')).trim();
  return GO_FURTHER.has(words) || GO_FURTHER.has(words.replace(/ please$/, ''));
}

/**
 * Founder 2026-12-15: "Actually, go back." The writer's own short words for Undo, typed in the conversation, run the same
 * Undo as the button. Anything longer, any question or negation, is an ordinary message.
 */
const GO_BACK = new Set([
  'go back', 'go back please', 'actually go back', 'go back to mine', 'go back to my words', 'go back to the original',
  'undo', 'undo that', 'undo it', 'undo please', 'take it back', 'take that back', 'put it back', 'put mine back',
  'change it back', 'change that back', 'revert', 'revert that', 'revert it', 'back to mine', 'back to my words',
  'i prefer mine', 'i prefer my words', 'i prefer the original', 'restore mine', 'restore my words',
]);
export function asksToGoBack(message: string): boolean {
  if (message.length > 50 || message.includes('?')) return false;
  const words = message.normalize('NFKC').toLowerCase()
    .replace(/[‘’']/g, ' ').replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^(?:(?:hmm|hm|no|oh|ok|okay|actually|wait|on second thought)\s+)+/, (m) => (/actually/.test(m) ? 'actually ' : ''))
    .trim();
  return GO_BACK.has(words) || GO_BACK.has(words.replace(/^actually /, ''));
}

/** Said when the writer's "go back" has nothing of MAIA's to undo here. */
export const NOTHING_TO_GO_BACK_ON =
  'There’s no change of mine on this page to go back on. Your words are as you left them.';

/** Said when the change Undo would reverse was made in an earlier conversation: words reach only this conversation's change. */
export const GO_BACK_ELSEWHERE =
  'The change I could go back on was made in an earlier conversation, so I won’t undo it from here. Undo on the page will take it back.';
