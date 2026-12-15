/**
 * Work-wide "MAIA asks, never rewrites" (founder authorization 2026-11-13, ledger #1938).
 *
 * Answers one question for an editorial turn: has the writer paused MAIA's revisions
 * on ANY of their Works that holds this manuscript (or this chain's recorded origin)?
 *
 * ⭐ Member-declared only (living_works.maia_revisions_paused, written solely by the
 *   member's PATCH). Never inferred from the Work's free-text form.
 * ⭐ A manuscript may belong to more than one Work (living_work_expressions is not
 *   unique on the expression). If any of the writer's Works holding it is paused,
 *   the writer's stated limit wins.
 * ⛔ Member-scoped in every predicate: another member's Work can never affect this.
 */
import { query } from '@/lib/db/postgres';
import {
  DEFAULT_EDITORIAL_LATITUDE, LATITUDE_BANDS, isEditorialLatitude, type EditorialLatitude,
} from '@/lib/manuscript/editorialScope/contract';
import { EXAMPLE_RULE_HEADER, WORK_EXAMPLE_LINE } from '@/lib/writersStudio/exampleLevel';

export const WORK_REVISION_PAUSE_SQL = `SELECT EXISTS (
    SELECT 1
      FROM living_work_expressions e
      JOIN living_works lw ON lw.id = e.living_work_id
     WHERE e.expression_type = 'manuscript'
       AND e.expression_id = $3
       AND lw.member_id = $2
       AND lw.maia_revisions_paused
  ) OR EXISTS (
    SELECT 1
      FROM writer_editorial_chain_origins o
      JOIN living_works lw ON lw.id = o.living_work_id AND lw.member_id = o.member_id
     WHERE o.proposal_chain_id = $1
       AND o.member_id = $2
       AND lw.maia_revisions_paused
  ) AS paused`;

export async function workPausesRevisions(
  memberId: string, chainId: string, manuscriptId: string,
): Promise<boolean> {
  try {
    const r = await query<{ paused: boolean }>(WORK_REVISION_PAUSE_SQL, [chainId, memberId, manuscriptId]);
    return r.rows[0]?.paused === true;
  } catch (error) {
    /* ⛔ Fail closed: if the writer's setting cannot be read, MAIA may still talk
       but may not propose wording. Never assume a pause was lifted. */
    console.error('[editorial] work revision pause unreadable; holding reply_only', error);
    return true;
  }
}

/**
 * The instruction MAIA is given on every turn of a Work the writer has set to
 * "MAIA asks, never rewrites" (live walk 2026-11-15). The server already withholds
 * proposals on such turns; this closes the remaining channel, wording inside the
 * reply itself, which the general reply-only instruction allows "as illustration".
 * A college essay must stay the writer's own words in every channel.
 */
export function workQuestionsOnlyInstruction(): string {
  return [
    'WORK-WIDE: THE WRITER HAS CHOSEN "MAIA ASKS, NEVER REWRITES" FOR THIS WHOLE WORK.',
    'This overrides any allowance for illustrative or example wording.',
    'Never write sentences, phrases, openings, endings, transitions or example wording that could be placed in this Work, not as a proposal, not as an illustration, not as "something like…", not even if the writer asks.',
    'Do not offer, promise or hint at rewriting, now or later.',
    'Reflect what you notice in the writer\'s own words (quote only their words), name what is working, and ask one or two questions that help them find their own next sentence.',
    'If the writer asks you to rewrite, say kindly that this Work is set to keep every sentence theirs, and ask a question that helps them write it themselves.',
    'If the writer asks for an example sentence, an opening, or "something like…", give none: say in one line that this Work keeps every sentence theirs, then ask one concrete question about the moment itself (what they saw, heard, did, or felt).',
    'Use quotation marks ONLY around the writer\'s own exact words from the passage. Never put any other wording in quotation marks.',
  ].join('\n');
}

/**
 * The Studio program (path) of the Work this turn's manuscript belongs to (founder 2026-11-15, ledger #1938), so MAIA
 * coaches in that program's own posture. Member-declared on the Work; looked up server-side by id; member-scoped.
 *
 * Review F3 (2026-11-15): the answer is explicit, never a silent pick.
 *   'one'        exactly one program among the writer's Works holding this manuscript;
 *   'none'       no program: the ordinary Studio;
 *   'ambiguous'  Works holding it belong to DIFFERENT programs, or to a program AND the ordinary Studio: no program's
 *                posture is applied;
 *   'unknown'    the lookup failed.
 * 'ambiguous' and 'unknown' receive a conservative instruction (workProgramUncertainInstruction), never the ordinary
 * posture by default. The questions-only enforcement is a separate, fail-closed check and is never relaxed here.
 */
export const WORK_STUDIO_PATH_SQL = `SELECT DISTINCT lw.studio_path AS studio_path
    FROM living_works lw
   WHERE lw.member_id = $2
     AND (lw.id IN (SELECT e.living_work_id FROM living_work_expressions e
                     WHERE e.expression_type = 'manuscript' AND e.expression_id = $3)
       OR lw.id IN (SELECT o.living_work_id FROM writer_editorial_chain_origins o
                     WHERE o.proposal_chain_id = $1 AND o.member_id = $2))
   ORDER BY 1 NULLS FIRST
   LIMIT 2`;

export type WorkProgram =
  | { kind: 'one'; id: string }
  | { kind: 'none' }
  | { kind: 'ambiguous' }
  | { kind: 'unknown' };

export async function workStudioProgram(
  memberId: string, chainId: string, manuscriptId: string,
): Promise<WorkProgram> {
  try {
    const r = await query<{ studio_path: string | null }>(WORK_STUDIO_PATH_SQL, [chainId, memberId, manuscriptId]);
    /* Review F3 (shared manuscripts): an ordinary Work (NULL) counts as an answer too. A manuscript held by an ordinary
       Work AND a program's Work, or by two programs' Works, is ambiguous: no program is assumed for it. */
    if (r.rows.length === 0) return { kind: 'none' };
    if (r.rows.length > 1) return { kind: 'ambiguous' };
    const only = r.rows[0]!.studio_path;
    return typeof only === 'string' ? { kind: 'one', id: only } : { kind: 'none' };
  } catch (error) {
    console.error('[editorial] work studio program unreadable; holding the conservative program posture', error);
    return { kind: 'unknown' };
  }
}

/** When the Work's program cannot be determined (ambiguous or unreadable): the safe common ground of every program. */
export function workProgramUncertainInstruction(): string {
  return [
    'PROGRAM UNCERTAIN: this Work\'s Studio program could not be determined for this turn.',
    'Call it the writer\'s Work. Stay with what is on the page and the writer\'s own words.',
    'Do not tell the writer what their writing means about them, and do not write it toward any outside reader\'s approval.',
    'Keep it plain and brief: one or two observations and one question.',
  ].join('\n');
}

/* ── The Work conversation ("Talk about the whole essay", Ask) ─────────────────────────────────────────────────────────
   Founder 2026-11-16 ("Yes, build it"), from the live College Essay case study (#2305, F3): the Work conversation routes
   (/api/sovereign/manuscripts/[id]/ask and /api/sovereign/living-works/[id]/ask) applied neither "MAIA asks, never
   rewrites" nor the Work's program posture; both were wired only into the editorial turn. These give the conversation
   exactly the same two rules, with the same semantics:
   - questions-only if the writer set it on THIS Work or on any of their Works holding this manuscript; unreadable ⇒ on;
   - the program is 'one' / 'none' / 'ambiguous' / 'unknown' over this Work and any of their Works holding the manuscript,
     and only 'one' with a registered id applies that program's posture; anything uncertain gets the conservative one.
   ⛔ Member-scoped in every predicate. Read-only. Never inferred from a title, form or anything the writer wrote. */

export const CONVERSATION_PAUSE_SQL = `SELECT EXISTS (
    SELECT 1 FROM living_works lw
     WHERE lw.member_id = $1
       AND lw.maia_revisions_paused
       AND (lw.id = $2::uuid
         OR ($3::uuid IS NOT NULL AND lw.id IN (SELECT e.living_work_id FROM living_work_expressions e
                                                 WHERE e.expression_type = 'manuscript' AND e.expression_id = $3::uuid)))
  ) AS paused`;

export const CONVERSATION_PROGRAM_SQL = `SELECT DISTINCT lw.studio_path AS studio_path
    FROM living_works lw
   WHERE lw.member_id = $1
     AND (lw.id = $2::uuid
       OR ($3::uuid IS NOT NULL AND lw.id IN (SELECT e.living_work_id FROM living_work_expressions e
                                               WHERE e.expression_type = 'manuscript' AND e.expression_id = $3::uuid)))
   ORDER BY 1 NULLS FIRST
   LIMIT 2`;

/** `stage`: THIS Work's declared stage in its program (null = not declared: the program's first stage applies). */
export type ConversationProgram = { questionsOnly: boolean; program: WorkProgram; stage?: string | null };

export const CONVERSATION_STAGE_SQL = `SELECT studio_stage FROM living_works WHERE id = $2::uuid AND member_id = $1`;

export async function conversationProgram(
  memberId: string, workId: string, manuscriptId: string | null,
): Promise<ConversationProgram> {
  let questionsOnly = true;
  try {
    const r = await query<{ paused: boolean }>(CONVERSATION_PAUSE_SQL, [memberId, workId, manuscriptId]);
    questionsOnly = r.rows[0]?.paused === true;
  } catch (error) {
    /* ⛔ Fail closed, as on the editorial turn: an unreadable setting is never taken as lifted. */
    console.error('[ask] work revision pause unreadable; holding questions-only', error);
    questionsOnly = true;
  }
  let program: WorkProgram;
  try {
    const r = await query<{ studio_path: string | null }>(CONVERSATION_PROGRAM_SQL, [memberId, workId, manuscriptId]);
    /* #2398 review (Low 2): no Work found for this member is not "a Work with no program". The routes have already scoped
       the Work to the member, so this should not happen; if it does, it is uncertain, and uncertain never allows examples. */
    if (r.rows.length === 0) program = { kind: 'unknown' };
    else if (r.rows.length > 1) program = { kind: 'ambiguous' };
    else program = typeof r.rows[0]!.studio_path === 'string' ? { kind: 'one', id: r.rows[0]!.studio_path } : { kind: 'none' };
  } catch (error) {
    console.error('[ask] work studio program unreadable; holding the conservative program posture', error);
    program = { kind: 'unknown' };
  }
  /* The stage is THIS Work's own (founder 2026-11-16: all College Essay stages). Unreadable ⇒ no stage posture (the program
     posture and questions-only still hold). */
  let stage: string | null = null;
  if (program.kind === 'one') {
    try {
      const r = await query<{ studio_stage: string | null }>(CONVERSATION_STAGE_SQL, [memberId, workId]);
      stage = r.rows[0]?.studio_stage ?? null;
    } catch (error) {
      console.error('[ask] work stage unreadable; no stage posture', error);
    }
  }
  return { questionsOnly, program, stage };
}

/**
 * Founder ruling 2026-11-24 ("Yes, as examples"), from the storyteller-elder walk: asked to make her told story
 * "sound more like a book", MAIA explained how to reach "Show me an edit" instead of letting the writer hear one.
 * In the Work conversation she may now show an example, under three conditions:
 *   1. only when the writer asks to see a change, never volunteered;
 *   2. it stays in the conversation and is never placed: the page changes only through the writer's own act;
 *   3. she says what the example gains and what it costs.
 * The example is set off by a fixed line and never put in quotation marks: quotation marks stay the writer's own words,
 * and the quote-fidelity guard (lib/manuscript/ask/quoteFidelity.ts) refuses an invented span inside them.
 *
 * ⛔ OPT-IN, decided here on the server: only an ordinary Work (no program) whose writer has not chosen "MAIA asks,
 * never rewrites". Not a college essay or any other program (the ruling was not made for them), and not where the
 * setting or the program could not be read (fail closed).
 */
export { WORK_EXAMPLE_LINE };
/**
 * Founder 2026-11-24 ("it should stay in alignment with what level of intervention they asked for and that should be
 * clearly selected"): the example keeps to the writer's own Revision latitude, the same setting that bounds passage
 * edits (lib/manuscript/editorialScope/contract.ts). The writer sees and changes it under the example (Lighter / Deeper).
 * ⛔ An absent or invalid level is the smallest (Touch), never a guess. ⛔ This is an instruction, not a measurement: a
 * passage edit is diffed against its band; a conversation example is not.
 */
export function workExampleWordingInstruction(latitude: EditorialLatitude = DEFAULT_EDITORIAL_LATITUDE): string {
  const band = LATITUDE_BANDS[isEditorialLatitude(latitude) ? latitude : DEFAULT_EDITORIAL_LATITUDE];
  return [
    EXAMPLE_RULE_HEADER,
    'If the writer asks you to rewrite, polish, extend or add to their writing, or asks what a change would look like, you may show them one short example in your reply, so they can judge it by ear instead of from a description. Only when they ask: never volunteer one.',
    `THE WRITER HAS CHOSEN HOW MUCH AN EXAMPLE MAY CHANGE THEIR WORDS: ${band.label}. ${band.description}`,
    /* Founder 2026-12-15: "Explicit creative requests should not be constrained by default editing preferences." The level
       bounds how far an example rewrites words the writer already has; it never limits new writing they ask for. */
    'WHEN THEY ASK YOU TO CREATE (an opening, a line, a passage, a scene, a draft, another version of their own): write it fully and imaginatively, as well as you can. The level above does not limit new writing, and do not mention it.',
    `WHEN THEY ASK YOU TO CHANGE WORDS THEY ALREADY HAVE: keep the example within ${band.label}. If what they asked for needs more change than that, give the ${band.label} example anyway and say in one plain sentence that a deeper example would change more of their words, and that they can press "Deeper" under it. Never go beyond their choice on your own.`,
    'If they ask for a lighter or a deeper example, give a new one at the level they have now chosen.',
    `Put the example on its own lines, after a line that reads exactly: ${WORK_EXAMPLE_LINE}`,
    'Never put example wording in quotation marks. Quotation marks are only for the writer\'s own exact words.',
    'Keep it short and as close to their own voice as the change allows. Afterwards, say in a sentence or two what it gains and what it costs them.',
    'Never add a fact the writer has not given you: no season, place, name, number, event or detail of their life that is not already in their words. If a change would need one, leave a gap or say what kind of detail it would need, and ask them for it.',
    'It goes onto their page only if they put it there themselves: say so once, and never present it as their words or as already in the Work.',
  ].join('\n');
}

/**
 * The instructions MAIA is given in the Work conversation, in order: questions-only (if on), then the program's posture
 * (or the conservative one when the program is uncertain or not registered). For an ordinary, unpaused Work: only the
 * asked-for example allowance (founder 2026-11-24).
 */
export function conversationProgramInstructions(
  c: ConversationProgram,
  postureOf: (id: string) => string | null,
  /** The stage's coaching for this program and declared stage (null stage = the first), or null. */
  stagePostureOf?: (programId: string, stageId: string | null) => string | null,
  /** The writer's chosen Revision latitude, as sent with this turn; absent ⇒ the smallest. Used only where examples are allowed. */
  exampleLatitude: EditorialLatitude = DEFAULT_EDITORIAL_LATITUDE,
): string[] {
  const out: string[] = [];
  if (c.questionsOnly) out.push(workQuestionsOnlyInstruction());
  if (c.program.kind === 'one') {
    const posture = postureOf(c.program.id);
    out.push(posture ?? workProgramUncertainInstruction());
    // A stage's coaching only on top of a known program's own posture, never on an uncertain one.
    const stagePosture = posture && stagePostureOf ? stagePostureOf(c.program.id, c.stage ?? null) : null;
    if (stagePosture) out.push(stagePosture);
  }
  else if (c.program.kind === 'ambiguous' || c.program.kind === 'unknown') out.push(workProgramUncertainInstruction());
  else if (c.program.kind === 'none' && !c.questionsOnly) out.push(workExampleWordingInstruction(exampleLatitude));
  return out;
}
