/**
 * SEMANTIC-FIELD-01 · Design 1B — "take me there".
 *
 * Founder ruling 2026-11-02 (Design 1, "A now, then B"; v1 action set approved in
 * WRITERS-STUDIO-SEMANTIC-FIELD-01_DESIGN_1B_TAKE_ME_THERE_2026-11-02.md):
 * MAIA may OFFER a Studio control at the end of a reply; the writer clicks it.
 *
 * ⛔ MAIA never acts. A marker is text she wrote; its only meaning comes from
 * this closed allowlist. An unknown marker is stripped and becomes nothing.
 * ⛔ Every action only takes the writer somewhere. None sends a message, starts
 * a reading or pass, grants read permission, saves or applies text.
 * ⛔ "Go to section X" is deliberately absent: headings are not unique, so it
 * waits for section ids MAIA is given and cannot invent.
 *
 * ⭐ G4 AMENDMENT (founder, 2026-11-09, "Yes, start G4"): ONE action acts — `read-chapter`. MAIA may offer it; ONLY the writer's click
 * starts her reading of the chapter the writer is in (optionally through a lens: `[[studio:read-chapter:arc]]`). The reading records her
 * observations; nothing in the writing changes. Every other action stays navigation-only, exactly as ruled in Design 1B.
 *
 * ⭐ AMENDMENT 2 (founder, 2026-11-09, "i want it all" → "Yes, amend it"): everything in Develop should be askable through MAIA. FOUR
 * more actions MAIA may OFFER on the Work conversation; ONLY the writer's click performs each, and none is offered or performed in
 * Sanctuary (she is not told about the buttons there, and the click refuses):
 *   `grant-reading:chapter|work` — the click IS the writer's consent: it sets the read permission they chose (revocable any time).
 *   `make-plan`   — the click asks MAIA for a plan whose purpose is the writer's own latest question. A plan never changes the text.
 *   `note-settled`— the click opens a box with the writer's OWN latest words, editable; nothing is recorded until they press "Note it".
 *                   A settled decision is always writer-authored, never MAIA's words.
 *   `open-desk`   — navigation: Write's passage desk on the passage being discussed (exact, unique words only). The desk proposes;
 *                   the writer decides there.
 *
 * ⭐ STANDING RULE COMPLETION (founder, 2026-11-09: everything on Develop askable through MAIA; see developAskable.ts). Navigation
 * offers, Design 1B's original "take me there" pattern — each opens the writer's own control, which they then use:
 *   `show:plan|kind|reading|settled|read` — opens Develop's More at that place (the plan's steps, the book's kind — chosen by
 *                   the writer, never guessed —, reading permission incl. stopping it, settled decisions incl. withdrawing, the
 *                   chapters she read; recurring-word counts were removed 2026-11-09 as noise). `go-chapter:<section id>` — moves to a chapter; ⛔ only an id she was given, checked
 *                   against the Work (the reason Design 1B left it out: headings are not unique). `show-keeps`, `open-in-maia`, `focus`,
 *                   `close-conversation` — the conversation's own controls.
 *
 * ⭐ G-3 (WS-CRAFT-CONVENTIONS-01, founder: "whatever is best practice", 2026-11-09): `teach-me` — MAIA may OFFER it on the Work
 * conversation; ONLY the writer's click sends a teaching turn ("Teach me about the writing in this passage.", anchor `passage`).
 * The teaching shape is server-owned (teachingTurn.ts). Not described to MAIA in Sanctuary, like every other offer there.
 */

import { stripAnswerChoices } from '@/lib/writersStudio/answerChoices';
import { DEVELOPMENTAL_LENSES, type DevelopmentalLens } from '@/lib/manuscript/developmentalReader/contract';

export type StudioActionId = 'develop-overview' | 'editorial-pass' | 'craftsmans-table' | 'new-conversation' | 'read-chapter'
  | 'grant-reading' | 'make-plan' | 'note-settled' | 'open-desk'
  | 'show' | 'go-chapter' | 'go-passage' | 'show-keeps' | 'open-in-maia' | 'focus' | 'close-conversation' | 'teach-me';
export const SHOW_PLACES = ['plan', 'kind', 'reading', 'settled', 'read'] as const;
export type ShowPlace = typeof SHOW_PLACES[number];
const SHOW_LABEL: Record<ShowPlace, string> = { plan: 'Show my plan', kind: 'Say what kind of book this is', reading: 'Show what MAIA can read', settled: 'Show what I have settled', read: 'Show the chapters she read' };
export const showLabel = (p: ShowPlace): string => SHOW_LABEL[p];
export type StudioActionSurface = 'passage-focus' | 'work-conversation';

export type StudioAction = {
  readonly id: StudioActionId;
  /** Button text; names the real control. */
  readonly label: string;
  /** What MAIA is told the button does. */
  readonly does: string;
  readonly surfaces: readonly StudioActionSurface[];
};

export const STUDIO_ACTIONS: readonly StudioAction[] = [
  { id: 'develop-overview', label: 'Go to “Read this chapter”', does: 'opens Develop → Overview, where the writer can press "Read this chapter"', surfaces: ['passage-focus', 'work-conversation'] },
  { id: 'editorial-pass', label: 'Go to “Start an editorial pass”', does: 'opens Develop → More ways to explore → Edit with MAIA, where the writer can press "Start an editorial pass"', surfaces: ['passage-focus', 'work-conversation'] },
  { id: 'craftsmans-table', label: 'Open Craftsman’s Table here', does: 'opens Craftsman\'s Table on the passage already in Focus', surfaces: ['passage-focus'] },
  { id: 'read-chapter', label: 'Read this chapter', does: 'when the writer clicks it, you read the whole chapter they are in (with a lens if you name one); your observations are kept for later conversations and nothing in their writing changes. Only their click starts it', surfaces: ['work-conversation'] },
  { id: 'grant-reading', label: 'Let MAIA read my saved work', does: 'when the writer clicks it, they give you permission to read the saved text of this chapter (write :chapter) or the whole Work (write :work) while you talk; they can stop it any time. Only their click grants it', surfaces: ['work-conversation'] },
  { id: 'make-plan', label: 'Make a plan from this', does: 'when the writer clicks it, you make a plan of grounded steps for the question they just asked; the plan is theirs to edit and never changes their writing. Only their click starts it', surfaces: ['work-conversation'] },
  { id: 'note-settled', label: 'Note this as settled', does: 'when the writer clicks it, a box opens with the writer\'s own latest words for them to edit and note as something they have settled about the book; nothing is recorded until they press Note it, and you never write the decision for them', surfaces: ['work-conversation'] },
  { id: 'open-desk', label: 'Open the passage desk', does: 'takes the writer to Write\'s passage desk on the passage you are discussing, where they can work on it; nothing changes until they decide there', surfaces: ['work-conversation'] },
  { id: 'show', label: 'Show it', does: 'opens Develop’s More at one place for the writer to use: write :plan (their plan, to edit, resolve, set aside, delete or open a step at the desk), :kind (where THEY say what kind of book this is; never choose it for them), :reading (what you may read, and stopping it), :settled (what they have settled, and withdrawing it), or :read (the chapters you read, in place)', surfaces: ['work-conversation'] },
  { id: 'go-chapter', label: 'Go to that chapter', does: 'moves the writer to a chapter; write the chapter’s id exactly as given in brackets in the section list, e.g. [[studio:go-chapter:abc123]]; never invent one', surfaces: ['work-conversation'] },
  /* Founder walk 2026-12-15 ("MAIA should be able to take me directly to the passage she has identified … If the passage cannot be
     located reliably, ask rather than guess"): the chapter id she was given, then exact words from that chapter's text. The words are
     checked against the chapter (exactly once) before the button acts, and again where the passage is held. */
  { id: 'go-passage', label: 'Take me there', does: 'takes the writer to a passage in another place in the book, held and ready to work on, with what you found carried along; write the chapter id exactly as given in brackets, a bar, then one short sentence copied word for word from that chapter, e.g. [[studio:go-passage:abc123|The exact sentence from the text.]]; never invent or paraphrase the words', surfaces: ['work-conversation'] },
  { id: 'show-keeps', label: 'Show my Keeps', does: 'opens the writer’s kept passages beside this conversation, to offer one into it', surfaces: ['work-conversation'] },
  { id: 'open-in-maia', label: 'Continue in MAIA', does: 'takes the writer to MAIA outside the Studio with this Work', surfaces: ['work-conversation'] },
  { id: 'focus', label: 'Focus on our conversation', does: 'widens this conversation so the writer can concentrate on it', surfaces: ['work-conversation'] },
  { id: 'close-conversation', label: 'Back to your chapter', does: 'closes this conversation so the writer is back with their chapter', surfaces: ['work-conversation'] },
  /* WS-CRAFT-CONVENTIONS-01 · G-3 (founder: "whatever is best practice", 2026-11-09): Teach me in the Work conversation. */
  { id: 'teach-me', label: 'Teach me about this', does: 'when the writer clicks it, you teach one craft idea at work in the writing you are discussing, in their own words, then let them steer where it goes; only their click starts it, and you never begin a lesson yourself', surfaces: ['work-conversation'] },
  { id: 'new-conversation', label: 'Start a new conversation', does: 'sets this conversation aside (it stays saved) so the next question starts fresh', surfaces: ['passage-focus', 'work-conversation'] },
];

const MARKER = /\[\[studio:([^\]\n]{0,420})\]\]/g;

export type ParsedReply = {
  /** The reply with every marker removed, known or not. */
  readonly text: string;
  /** At most one known action offered for this surface. */
  readonly action: StudioAction | null;
  /** For `read-chapter`: the lens she named, only if it is a real reading lens (else the default overview). */
  readonly lens?: DevelopmentalLens;
  /** For `grant-reading`: what the writer would be permitting (default: the chapter). */
  readonly level?: 'chapter' | 'work';
  /** For `show`: the place; for `go-chapter` / `go-passage`: the section id she named (checked against the Work before any button appears). */
  readonly target?: string;
  /** For `go-passage`: the exact words she quoted from that chapter (checked there before anything moves). */
  readonly words?: string;
};

/** Strip every `[[studio:…]]` marker; keep the first one this surface allows. */
export function parseStudioActions(body: string, surface: StudioActionSurface): ParsedReply {
  let action: StudioAction | null = null;
  let lens: DevelopmentalLens | undefined;
  let level: 'chapter' | 'work' | undefined;
  let target: string | undefined;
  let words: string | undefined;
  // Answer-choice markers are never shown as text anywhere (answerChoices.ts).
  const text = stripAnswerChoices(body).replace(MARKER, (_m, raw: string) => {
    const trimmed = raw.trim();
    const colon = trimmed.indexOf(':');
    const id = colon < 0 ? trimmed : trimmed.slice(0, colon);
    const rest = colon < 0 ? undefined : trimmed.slice(colon + 1);
    const param = id === 'go-passage' ? rest : rest?.split(':')[0];
    if (id === 'go-passage') {
      const bar = (param ?? '').indexOf('|');
      const sid = bar < 0 ? '' : param!.slice(0, bar).trim();
      const quoted = bar < 0 ? '' : param!.slice(bar + 1).trim().replace(/^["“]|["”]$/g, '').trim();
      const ok = /^[A-Za-z0-9_-]{1,52}$/.test(sid) && quoted.length >= 12 && quoted.length <= 360;
      const found = STUDIO_ACTIONS.find((a) => a.id === 'go-passage');
      if (!action && ok && found && found.surfaces.includes(surface)) { action = found; target = sid; words = quoted; }
      return '';
    }
    const paramOk = (a: StudioAction): boolean => param === undefined
      ? a.id !== 'show' && a.id !== 'go-chapter'
      : a.id === 'read-chapter' || (a.id === 'grant-reading' && (param === 'chapter' || param === 'work'))
        || (a.id === 'show' && (SHOW_PLACES as readonly string[]).includes(param)) || (a.id === 'go-chapter' && /^[A-Za-z0-9_-]{1,52}$/.test(param));
    const found = STUDIO_ACTIONS.find((a) => a.id === id && paramOk(a));
    if (!action && found && found.surfaces.includes(surface)) {
      action = found;
      if (found.id === 'grant-reading') level = param === 'work' ? 'work' : 'chapter';
      if (found.id === 'show' || found.id === 'go-chapter') target = param;
      if (found.id === 'read-chapter') lens = (DEVELOPMENTAL_LENSES as readonly string[]).includes(param ?? '') ? (param as DevelopmentalLens) : 'overview';
    }
    return '';
  }).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return { text, action, ...(lens ? { lens } : {}), ...(level ? { level } : {}), ...(target ? { target } : {}), ...(words ? { words } : {}) };
}

/** Strip markers only, for surfaces that show replies but offer no buttons. */
export function stripStudioActions(body: string): string {
  return stripAnswerChoices(body).replace(MARKER, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** The two Develop places a button can take the writer to. */
export type StudioPlace = 'develop-overview' | 'editorial-pass';

/** The hash Develop reads on arrival to reveal the control (it never presses it). */
export const STUDIO_PLACE_HASH: Readonly<Record<StudioPlace, string>> = {
  'develop-overview': 'read-this-chapter',
  'editorial-pass': 'editorial-pass',
};

/** Room state that belongs to where the writer was, not to Develop → Overview. */
const LEAVING_PARAMS = ['developField', 'r', 'attentionItem', 'insightReading', 'insightObservation',
  'insightAction', 'reviewRun', 'reviewFinding'];

/** Design 1B: the address of a Develop place, from any room, for the same Work. Navigation only. */
export function studioPlaceHref(pathname: string, search: string, place: StudioPlace): string {
  const next = new URLSearchParams(search);
  next.set('mode', 'develop');
  for (const key of LEAVING_PARAMS) next.delete(key);
  const query = next.toString();
  return `${pathname}${query ? `?${query}` : ''}#${STUDIO_PLACE_HASH[place]}`;
}

/**
 * Offers only a room that can CARRY THEM OUT shows as buttons (2026-11-12, WS-STUDIO-GUIDE-WHOLE-01 eval finding).
 * WorkConversation shows an acting offer only when its room passes `onStudioAct` (its `ACTING` set) and a reading only when
 * it passes `onReadChapter` — today only the Develop stage does. Write, Review and the older Develop map show the same
 * conversation without them, so there MAIA's "click below" led to no button. The conversation now says whether its room
 * acts (`roomActs`), and she is told only about the buttons that room will show. Pinned to `ACTING` by the test.
 */
export const ROOM_ACTS: ReadonlySet<StudioActionId> = new Set<StudioActionId>(
  ['read-chapter', 'grant-reading', 'make-plan', 'note-settled', 'open-desk', 'show', 'go-chapter', 'go-passage']);

/** What MAIA is told about offering a control, on surfaces that show the button. */
export function studioActionsInstruction(surface: StudioActionSurface, opts: { roomActs?: boolean } = {}): string {
  const allowed = STUDIO_ACTIONS.filter((a) => a.surfaces.includes(surface)
    && (surface !== 'work-conversation' || opts.roomActs === true || !ROOM_ACTS.has(a.id)));
  const has = (id: StudioActionId) => allowed.some((a) => a.id === id);
  return [
    'OFFERING A STUDIO CONTROL',
    'When pointing the writer to one of the controls below would genuinely help, you may end your reply with exactly one marker on its own line, and the Studio shows it as a button the writer can click. Use it only when you have just pointed to that control in your reply. Never more than one. Never invent a marker; anything not listed is removed and does nothing. Unless its description below says otherwise, the button only takes the writer there; it does not press anything. Where a description says only their click does something, you never do it yourself.',
    ...allowed.map((a) => `- [[studio:${a.id}]] — ${a.does}.`),
    ...(has('read-chapter') ? [
      `To offer a reading through a particular lens, write it after a colon: [[studio:read-chapter:arc]]. Lenses: ${DEVELOPMENTAL_LENSES.join(', ')}.`,
      'Offer [[studio:read-chapter]] when the writer asks you to read the chapter they are in, or when reading it whole would genuinely help and you have no reading of it. Ask; never assume the answer. You never start a reading yourself.',
    ] : []),
    ...(has('grant-reading') ? [
      'Offer [[studio:grant-reading:chapter]] or [[studio:grant-reading:work]] only when the writer asks you to read more than you have been given, or asks to look across chapters, and you were not given that text. Ask; never press for it. Consent is theirs.',
      'Offer [[studio:make-plan]] when the writer asks for a plan, or asks how to get from here to what they want across several passages.',
      'Offer [[studio:note-settled]] when the writer states something they have decided about the book. The decision is in their words, never yours.',
      'Offer [[studio:open-desk]] when the writer wants to work on the exact passage you are discussing.',
      'Offer [[studio:show:…]] when the writer asks to see or change their plan, the book’s kind, what you may read (or to stop you reading), what they have settled (or to withdraw it), or the chapters you read. For the book’s kind, the writer chooses; never suggest which.',
      'Offer [[studio:go-chapter:ID]] when the writer asks to go to a chapter, using only an id from the section list.',
      'WORKING THROUGH THE BOOK TOGETHER: when the writer wants to work on a passage you found somewhere else in the book ("let\'s work on that", "take me there", "let\'s start with the first"), say in a line what you will work on there and why it matters to the larger vision, then offer [[studio:go-passage:ID|exact sentence]] with the chapter id from the section list and one sentence copied word for word from the text you were given. Quote words you can see in the text supplied this turn, or words you already quoted from the text earlier in this conversation: the Studio checks them against the chapter as it is now before anything moves, and tells the writer if they no longer match, so you do not need the chapter in front of you again to take the writer there. If you have neither, say which passage you mean and ask instead of offering the button. When the writer comes back from a passage to move on, carry what you decided together and offer the next passage on your list the same way, one at a time.',
    ] : []),
    ...(surface === 'work-conversation' && !has('grant-reading') ? [
      'In this room those offers that act (reading a chapter, reading permission, a plan, a settled decision, the passage desk, opening Develop’s More at a place, moving chapter) show no button. Do not say "click below" for them: name the control and where it is instead.',
    ] : []),
    ...(has('teach-me') ? [
      'Offer [[studio:teach-me]] when the writer asks how or why something in their writing works, or says they want to understand the craft, and you have answered what they asked. Never offer it as a lesson they did not ask for.',
      'Offer [[studio:show-keeps]], [[studio:open-in-maia]], [[studio:focus]] or [[studio:close-conversation]] when the writer asks for exactly that.',
    ] : []),
  ].join('\n');
}
