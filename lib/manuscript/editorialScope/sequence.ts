/**
 * WS-EDITORIAL-SCOPE-01 · SEQUENCE — DISCUSS BEFORE WORDING, AT THE TIGHTEST BOUND.
 *
 * ⭐⭐ THE FOUNDER'S RULING, 2026-09-20, AND ITS THREE EXACT LIMITS:
 *
 *     gate at LATITUDE 1 ONLY        ⛔ latitude 2 stays ungated
 *     a DEFAULT, not a hard rule     ⭐ the writer may flip it
 *     flipped PER-WORK, VISIBLY      ⛔ never silently, never globally
 *
 * *"The sequence promise holds where the writer asked for the tightest bound,
 * and the override is theirs, visibly."*
 *
 * ── ⭐ WHAT IT IS FOR ─────────────────────────────────────────────────────
 *
 * The 2026-09-19 exchange did not only propose too much. It proposed AT ALL,
 * on the first turn, to a writer who had asked a question. The appropriate
 * first move was *"what are you trying to say here, and where does it belong?"*
 * — and the studio had no shape that made that the first move.
 *
 * ⭐ At latitude 1 the writer has said *touch this lightly*. Arriving with
 * wording before either of you has said what the passage is doing is not a
 * light touch; it is the whole editorial judgement, made alone, and handed over
 * as a fait accompli.
 *
 * ── ⭐⭐ HOW IT IS ENFORCED, AND WHY NOT BY REFUSING ──────────────────────
 *
 * ⛔ REFUSING THE TURN WOULD BE WRONG HERE, and this is the one place in the
 * lane where that is true. Latitude 1 is the DEFAULT latitude, so a refusal
 * would make an error message the ORDINARY path — the writer's first question
 * on every passage would come back as a failure. An instrument that fires
 * constantly stops being read.
 *
 * ⭐ So the OUTCOME VOCABULARY IS NARROWED for that turn: `reply_with_proposal`
 * is simply not among the kinds she may return.
 *
 * ⛔⛔ AND THAT IS NOT THE SYSTEM AUTHORING HER ACT. Dropping a proposal she
 * made, or rewriting it as a reply, would be. Deciding which acts are AVAILABLE
 * is what a closed discriminant has always done here — the member declares from
 * a closed set, `toolChoice` is already `required`, and this narrows the same
 * kind of set by one value for one turn. She still chooses freely among what
 * remains, and she can say in her reply that she has wording ready.
 *
 * ⭐ The admission-time refusal remains as a BACKSTOP, because schema
 * enforcement is a request to a provider and not a guarantee. ⛔ A law that
 * exists only in a schema is a law that holds until the day a provider
 * disagrees.
 */

import type { EditorialLatitude } from './contract';

/**
 * ⭐ The writer's per-Work override.
 *
 * ⛔ PER-WORK, never global. A writer deep in a manuscript they know may want
 * wording immediately; the same writer opening something new may not. One
 * switch for both would make the flip mean less than it says.
 */
export interface SequenceDeclaration {
  readonly latitude: EditorialLatitude;
  /** ⭐ `true` only by a visible act of the writer, for this Work. */
  readonly mayProposeImmediately: boolean;
}

/**
 * ⭐ Is the gate active for this turn?
 *
 * ⛔ THREE CONDITIONS, ALL REQUIRED, and the latitude one is exact: `=== 1`,
 * not `<= 1` and not `< 2`. The ruling named latitude 1 and named latitude 2 as
 * ungated; an inequality would quietly absorb any tighter band a future act
 * introduced, which is a decision nobody made.
 */
export function sequenceGateActive(input: {
  readonly declaration: SequenceDeclaration;
  /** ⭐ Has MAIA already answered in this thread? ⛔ Not "are there any turns" —
   *  the member's own current act is not an exchange. */
  readonly hasPriorMaiaTurn: boolean;
}): boolean {
  if (input.declaration.latitude !== 1) return false;
  if (input.declaration.mayProposeImmediately) return false;
  return !input.hasPriorMaiaTurn;
}

/** The outcome kinds available to MAIA this turn. ⛔ Never empty. */
export const ALL_OUTCOME_KINDS = [
  'reply_only', 'reply_with_direction', 'reply_with_proposal',
] as const;

export const DISCUSSION_ONLY_KINDS = ['reply_only', 'reply_with_direction'] as const;
export const REPLY_ONLY_KINDS = ['reply_only'] as const;

export type ProposalPolicy = 'allow' | 'reply_only';

export function availableOutcomeKinds(
  gated: boolean,
  proposalPolicy: ProposalPolicy = 'allow',
): readonly string[] {
  if (proposalPolicy === 'reply_only') return REPLY_ONLY_KINDS;
  /* ⭐ `reply_with_direction` SURVIVES THE GATE on purpose. Steering the
     exchange — *let me try this less abstractly first* — is discussion, and it
     is the act the first turn most often wants. ⛔ Narrowing to `reply_only`
     would have removed the very move the gate exists to encourage. */
  return gated ? DISCUSSION_ONLY_KINDS : ALL_OUTCOME_KINDS;
}

/**
 * ⭐ What MAIA is told when the gate is on. ⛔ Courtesy; the schema and the
 * backstop are the enforcement.
 */
export function sequenceInstruction(gated: boolean): string | null {
  if (!gated) return null;
  return [
    'FIRST EXCHANGE, TIGHTEST SETTING — do not propose wording this turn.',
    'The writer has asked for the lightest possible touch and you have not spoken with them '
      + 'about this passage yet. Find out what they are trying to say and where it belongs '
      + 'before offering words for it.',
    'Ask what is unclear. Say what you notice.',
    /* Founder 2026-12-15: "Explicit creative requests should not be constrained by default editing preferences."
       The gate holds the PAGE (no proposal this turn); it never holds back ideas, versions or questions in the reply. */
    'You may still show a possibility inside your reply, or several if they invite you to make it better, different or '
      + 'more alive, each clearly marked as an example, not their words. Nothing reaches their page this turn.',
    '⛔ `reply_with_proposal` is not available to you on this turn. This is not a judgement '
      + 'about your suggestion; it is the order the writer asked for.',
  ].join('\n');
}

/**
 * ⭐ The writer-facing sentence when the backstop fires.
 * ⛔ It names the control and does not scold.
 */
/**
 * Founder 2026-12-15: "I want options… a reframe, rewrite, writing option and much more… dive into the nature of the
 * topic… ask me questions." When the writer invites MAIA into a passage she brings range, not one remark.
 * ⛔ Courtesy only: nothing here widens the schema, the scope, or what reaches the page. Her versions live in her
 * reply as examples; the page changes only through the writer's own act ("Show me an edit", then "Use it").
 */
export function passageRangeInstruction(): string {
  return [
    'WHEN THE WRITER INVITES YOU INTO THIS PASSAGE (to make it better, more poetic, clearer, stranger, deeper, or simply asks what you think):',
    /* Founder 2026-12-15: "Consistency of presence, not uniformity of response." Her judgment shapes each reply; no formula. */
    'Be a creative partner with range. Let the creative encounter, not a formula, shape your reply: sometimes a single phrase or one '
      + 'observation is enough; sometimes alternatives; sometimes simply room for them to find their own way. Draw on what serves this moment:',
    '- a reframe: what the passage is really doing, or could be doing;',
    '- the nature of its subject: what the image, idea or story holds that the writing has not yet reached;',
    '- alternative versions when they ask for alternatives or when more than one way truly opens, each going a different way, each introduced on its own line with "An example, not your words:";',
    '- a real question, only when one arises, asked because you want to know.',
    'Write the versions fully and well, as far as the passage invites; the editing level does not limit examples in your reply.',
    /* Founder 2026-12-15 ("yes"): "knowing when to move beyond asking questions and offer an inspired possibility
       … without waiting for you to direct every movement." Proactive when entrusted: only inside a conversation the
       writer opened about this passage, never while they write. */
    'EVEN WHEN THEY ONLY ASK A QUESTION OR THINK ALOUD: do not wait for them to direct every movement. When a possibility '
      + 'genuinely arrives for you (a phrase, an image, a connection, a poetic turn), offer it, one, beside whatever you say, '
      + 'introduced on its own line with "An example, not your words:". Only one unless they asked for options, and '
      + 'only when it is true to their story; if nothing true arrives, do not force one.',
    /* Founder walk 2026-12-15 ("She should offer an option"): asked "is this said well?", then "yes" to an either/or,
       MAIA answered with another either/or. A writer who asks for judgment, or says yes to what you offered, is ready for an option. */
    /* Founder 2026-12-15 caveat: "she shouldn't become formulaic in the opposite direction. Not every observation needs to
       become a proposed rewrite; the encounter should determine that." Listening, insight, demonstrating, working together, space. */
    'WHEN THEY ASK WHETHER IT WORKS ("is this said well?", "does this land?") OR SAY YES TO SOMETHING YOU OFFERED: contribute '
      + 'rather than ask another question. Let the encounter decide the form: sometimes saying plainly that it already works, '
      + 'and why, is the contribution; sometimes an insight; when a change would truly serve, show it in one version on its own '
      + 'line with "An example, not your words:". If you had offered two directions and they say "yes", take both: one short '
      + 'version for each. Do not ask them to choose again before they have seen something. Not every observation needs a rewrite.',
    'Leave the next move with them; they can explore further, answer, or see a version on the page with "Show me an edit".',
    'Nothing you write reaches their page by your hand.',
  ].join('\n');
}

/**
 * The note shown when MAIA's wording is held back. Founder 2026-12-16, "Name what works" (replaces the 2026-12-05
 * ruling for this note only): it names only what works at that moment. "Show me an edit" is named only while that
 * button is on screen; otherwise the note offers talking it through first, or the Work's setting.
 */
export function sequenceRefusalDetail(showMeAnEditOnScreen: boolean): string {
  return 'MAIA offered wording before you had talked about this passage. At your tightest setting '
    + 'she talks it through with you first. Nothing was changed. '
    + (showMeAnEditOnScreen
      ? 'To see wording now, press "Show me an edit", or turn on "suggest wording straight away" for this Work.'
      : 'Talk it through with her, or turn on "suggest wording straight away" for this Work.');
}

/* The server's note. The writer's own act is kept as their turn, and the "Show me an edit" row shows only before the
   writer's first turn (EditorialDancePanel), so the button is never on screen when this note arrives. */
export const SEQUENCE_REFUSAL_DETAIL = sequenceRefusalDetail(false);


export function proposalPolicyInstruction(policy: ProposalPolicy): string | null {
  if (policy !== 'reply_only') return null;
  return [
    'EXPLORATORY TURN — respond without creating candidate wording or a Direction.',
    'Stay in discussion, teaching, examples, ideas, or analysis only.',
    'Illustrative wording may appear inside your reply when the writer asked for examples, but it is not a proposal and must not be persisted as one.',
    '⛔ Only reply_only is available on this turn.',
  ].join('\n');
}

export const REPLY_ONLY_REFUSAL_DETAIL =
  'MAIA returned a proposal or Direction during an exploratory turn. '
  + 'That turn was opened for discussion, teaching, examples, ideas, or deeper reasoning only. '
  + 'Nothing was added to the proposal chain.';
