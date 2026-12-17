/**
 * "Try this on my page" (founder 2026-11-24, "Yes, via the passage"): an example MAIA showed in the Work conversation
 * is taken to the passage, where she proposes a real edit through the ordinary path — measured against the writer's
 * Revision latitude, then applied only by the writer's own "Use this", with Undo.
 *
 * Mirrors the arrival framing (arrivalOrigin.ts):
 * - the client sends only a REFERENCE: which Work conversation, which of MAIA's turns;
 * - the server loads that turn from the member's own conversation on the same manuscript (exampleOriginServer.ts) and
 *   adds `exampleOriginInstruction` to the system prompt.
 * ⛔ The example's wording never comes from the browser, and it is never applied as it stands: MAIA proposes afresh,
 *   and that proposal is what the latitude check judges.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REF_KEYS = ['askThreadId', 'turnIndex'] as const;

/** What the client may send: identities only. */
export interface ExampleOriginRef {
  askThreadId: string;
  turnIndex: number;
}

/** A closed shape: exactly the two keys, each well-formed. Unknown keys refuse. */
export function isExampleOriginRef(value: unknown): value is ExampleOriginRef {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  const keys = Object.keys(v);
  if (keys.length !== REF_KEYS.length || !keys.every((k) => (REF_KEYS as readonly string[]).includes(k))) return false;
  return typeof v.askThreadId === 'string' && UUID.test(v.askThreadId)
    && typeof v.turnIndex === 'number' && Number.isSafeInteger(v.turnIndex) && v.turnIndex >= 0;
}

/** The writer's turn in the passage conversation: only the button's words. */
export const TRY_EXAMPLE_WORDS = 'Try that example on my page.';

/** A stored reply longer than this is not carried (a Work-conversation answer is far shorter). */
/* #2402 review (Low 2): 4000 was below what a Work reply can be (ASK_MAX_TOKENS is 16,000 tokens), so a long Deeper
   example showed "Try this on my page" and then failed. The limit is now 16,000 characters, and the conversation offers
   the button only for a reply within it, so the button and the server agree. */
export const EXAMPLE_REPLY_MAX = 16_000;

/** #2398 review (Low 4): the reply sits between <<< and >>> in the system prompt. Its own text can never close or reopen
 *  that fence: any run of three or more angle brackets inside it is softened before it is placed there. */
export function fenceSafe(reply: string): string {
  return reply.replace(/<{3,}/g, (m) => '‹'.repeat(m.length)).replace(/>{3,}/g, (m) => '›'.repeat(m.length));
}

/** How MAIA treats the example she showed: server-owned, never the writer's turn. */
export function exampleOriginInstruction(reply: string): string {
  return [
    'THE WRITER ASKED TO TRY AN EXAMPLE ON THEIR PAGE (your own earlier reply, from the Work conversation; not their words)',
    'In the Work conversation you showed them an example, after the line "An example, not your words:". This is that reply, exactly as you wrote it:',
    '<<<',
    fenceSafe(reply),
    '>>>',
    [
      'Propose an edit of the passage in front of you that follows that example as closely as the writer\'s chosen latitude allows.',
      'The passage in front of you now is the authority: if it has changed since, work from what is there now, and say so.',
      'Change only what the example changed. Do not add a fact the writer has not given you: no season, place, name, number or event that is not already in their words.',
      'If the example does not fit within their latitude, say so plainly and propose the nearest change that does.',
      'Nothing goes onto their page unless they choose it.',
    ].join('\n'),
  ].join('\n');
}

/**
 * Co-writing (founder ruling 2026-12-14): "use that" / "go with that", typed by the writer as their OWN new message right
 * after MAIA's example, takes that example to the page exactly as the "Try this on my page" button does. It only SHOWS the
 * change on the page: the writer still accepts it there with "Use this", and Undo reverses it.
 * ⛔ The whole message must be one of these short phrases (case, punctuation and "please"/"ok" aside). Anything longer, any
 *    negation ("don't use that"), or a question goes to MAIA as an ordinary message. Never read from MAIA's text or the page.
 */
const USE_EXAMPLE_PHRASES = new Set([
  'use that', 'use this', 'use it', 'use that one', 'use this one',
  'put it in', 'put that in', 'put that on my page', 'put it on my page', 'put it on the page', 'put that on the page',
  'go with that', 'go with that one', 'try that on my page', 'try it on my page', 'try this on my page', 'try that example on my page',
  'i ll take it', 'i ll take that', 'let s use that', 'let s use it', 'let s try it on the page',
]);
/* Founder 2026-12-15: "That's it. Use that." counts; "I like that" is appreciation, never permission (not in the set). */
/** Said when "use that" could mean more than one wording: MAIA has spoken since her last offer. Nothing is placed. */
export const WHICH_WORDING_NOTICE =
  'Which wording do you mean? Press Use it under the one you want, or ask MAIA to show it again.';

export function asksToUseExample(message: string): boolean {
  if (message.length > 80 || message.includes('?')) return false;
  const words = message.normalize('NFKC').toLowerCase()
    .replace(/[‘’']/g, ' ').replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^(?:(?:ok|okay|yes|yeah|great|lovely|perfect|good|please|that s it|that s the one|that s right)\s+)+/, '')
    .replace(/(?:\s+(?:please|thanks|thank you))+$/, '').trim();
  return USE_EXAMPLE_PHRASES.has(words);
}
