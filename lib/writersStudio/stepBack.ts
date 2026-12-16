/**
 * WRITE ↔ DEVELOP CROSSING (founder, 2026-12-15, "Yes, build all three"): "Let's step back for a moment. How does this passage
 * fit within the larger vision of my book?" … "No restarting conversations. No losing your place."
 *
 * 1. Step back: from a passage conversation in Write, the writer's own words ("let's step back…") or the quiet "See it in the
 *    whole" take them to Develop with that passage. Develop opens the Work conversation with a draft THEY send: their passage
 *    and their question. Nothing is sent, saved or read wider by the crossing itself.
 * 2. Back to my passage: Develop returns to the same words and the same passage conversation (its address is kept here, so
 *    choosing other chapters in Develop does not lose it). The exact words go through Write's existing passage hand-off, which
 *    holds them only if they still occur once in the saved chapter.
 * 3. Carry the discovery: MAIA's latest reply in the Work conversation comes back as a draft in the passage conversation, for
 *    the writer to keep, change or clear. Nothing is sent until they send it.
 * ⛔ Session storage on this device only, per Work, and it expires. No server write, no new reading permission.
 */

export const STEP_BACK_KEY = (manuscriptId: string): string => `ws-step-back:${manuscriptId}`;
export const STEP_BACK_RETURN_KEY = (manuscriptId: string): string => `ws-step-back-return:${manuscriptId}`;
export const STEP_BACK_TTL_MS = 6 * 60 * 60 * 1000;

export type StepBack = {
  sectionId: string;
  text: string;
  question: string;
  editorialThread: string | null;
  relationship: string | null;
  at: number;
};

export type StepBackReturn = { discovery: string; at: number };

export function encodeStepBack(s: StepBack): string { return JSON.stringify(s); }
export function decodeStepBack(raw: string | null, now: number = Date.now()): StepBack | null {
  if (!raw) return null;
  try {
    const j = JSON.parse(raw) as Partial<StepBack>;
    if (typeof j.sectionId !== 'string' || typeof j.text !== 'string' || !j.text.trim() || typeof j.at !== 'number') return null;
    if (now - j.at > STEP_BACK_TTL_MS || j.at > now + 60_000) return null;
    return {
      sectionId: j.sectionId, text: j.text, question: typeof j.question === 'string' ? j.question : '',
      editorialThread: typeof j.editorialThread === 'string' ? j.editorialThread : null,
      relationship: typeof j.relationship === 'string' ? j.relationship : null,
      at: j.at,
    };
  } catch { return null; }
}

export function encodeStepBackReturn(r: StepBackReturn): string { return JSON.stringify(r); }
export function decodeStepBackReturn(raw: string | null, now: number = Date.now()): StepBackReturn | null {
  if (!raw) return null;
  try {
    const j = JSON.parse(raw) as Partial<StepBackReturn>;
    if (typeof j.discovery !== 'string' || !j.discovery.trim() || typeof j.at !== 'number') return null;
    if (now - j.at > STEP_BACK_TTL_MS) return null;
    return { discovery: j.discovery, at: j.at };
  } catch { return null; }
}

const LEADS = [
  'let s step back for a moment', 'let s step back for a minute', 'let s step back', 'let us step back', 'step back',
  'let s look at the whole', 'let s see the whole', 'show me the whole', 'see it in the whole', 'let s zoom out', 'zoom out',
];

/* Founder walk 2026-12-15: "Use that. Let's move on." Moving on is stepping back to the whole book, where MAIA carries what was
   decided and offers the next passage on her list. */
const MOVE_ON_LEADS = ['let s move on', 'let us move on', 'move on', 'let s go on', 'on to the next', 'let s go to the next one', 'next passage'];
export const MOVE_ON_QUESTION = 'We have worked on this passage. Carry what we decided, and take me to the next passage on your list.';

/** "Use that. Let's move on." → the use phrase and the move-on, or null. Only when the message is exactly those two parts. */
export function splitUseThenMoveOn(message: string): { use: string } | null {
  if (message.length > 120) return null;
  const m = message.trim().match(/^(.+?)(?:[.,;!—–-]+\s*|\s+and\s+)((?:let[’']?s|let us|now)?\s*(?:move on|go on|on to the next(?: one)?|next passage|next(?: [a-z]+){0,2})[.!]*)$/i);
  if (!m || !m[1].trim()) return null;
  return { use: m[1].trim() };
}

/**
 * The writer's own message asks to step back to the whole Work. Returns their question (what follows the lead), or null.
 * ⛔ Only when the message BEGINS with one of these leads; "don't step back" or a passing mention stays with MAIA.
 */
export function asksToStepBack(message: string): { question: string } | null {
  if (message.length > 400) return null;
  const norm = message.normalize('NFKC').toLowerCase().replace(/[‘’']/g, ' ').replace(/\s+/g, ' ').trim();
  const bare = norm.replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^(?:(?:ok|okay|yes|hmm|now|so|alright)\s+)+/, '');
  const moveOn = MOVE_ON_LEADS.find((l) => bare === l || bare.startsWith(l + ' '));
  if (moveOn) {
    const rest = bare.slice(moveOn.length).trim();
    return { question: rest ? `${MOVE_ON_QUESTION} ${message.trim()}` : MOVE_ON_QUESTION };
  }
  const lead = LEADS.find((l) => bare === l || bare.startsWith(l + ' '));
  if (!lead) return null;
  // Keep the writer's own wording of the question: drop the lead (and its punctuation) from the original text.
  // "let s" is one word as typed ("let's"): the lone "s" from the apostrophe is not a word of its own.
  const words = lead.split(' ').filter((w) => w !== 's').length;
  const original = message.trim().replace(/^(?:(?:ok|okay|yes|hmm|now|so|alright)[\s,.!]+)+/i, '');
  const rest = original.split(/\s+/).slice(words).join(' ').replace(/^[\s,.;:!—–-]+/, '').trim();
  return { question: rest };
}

export const STEP_BACK_DEFAULT_QUESTION = 'How does this passage fit within the larger vision of my book?';

/** The Work-conversation draft the writer sends from Develop: their passage and their question. */
export function stepBackDraft(text: string, question: string): string {
  return `Stepping back from this passage:\n“${text.trim()}”\n\n${question.trim() || STEP_BACK_DEFAULT_QUESTION}`;
}

/** The passage-conversation draft on the way back: what they found, for them to keep, change or clear. */
export function discoveryDraft(discovery: string): string {
  const clipped = discovery.trim().length > 700 ? `${discovery.trim().slice(0, 700).replace(/\s+\S*$/, '')}…` : discovery.trim();
  return `Coming back from the whole Work, with this:\n“${clipped}”\n\nHow could that live in this passage?`;
}
