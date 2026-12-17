/**
 * WS-EDITORIAL-RUNTIME-01 · ER-R4 — THE CANONICAL STRUCTURED HANDOFF.
 *
 * ⭐⭐ THE WHOLE TURN, AND NO NEW SUBSTRATE:
 *
 *   member act already persisted (ER-R1)
 *        ↓  assembleEditorialCognition()            (ER-R2)
 *        ↓  freeze EditorialInvocation
 *        ↓  constructEditorialWriterTurn → MIPA → canonical renderer
 *        ↓  runStructured()  — forced tool contract
 *        ↓  admitEditorialToolEnvelope()
 *        ↓  ⭐ judgeProposalScope()                  (WS-EDITORIAL-SCOPE-01)
 *        ↓  persistMaiaEditorialOutcome()           (ER-R3)
 *
 * ── FOUR LAWS THIS FILE EXISTS TO KEEP ────────────────────────────────────
 *
 * 1 ⭐⭐ THE CURRENT UTTERANCE COMES FROM THE DURABLE TURN. The request body is
 *   never handed to cognition a second time. ER-R1 already wrote the member's
 *   words; this reads that exact `ask_turns` row back and uses its stored
 *   `body`. ⛔ Otherwise a caller could persist A and think with B, and
 *   `ask_turns` would stop being the authoritative conversation record.
 *
 * 2 ⛔ THE STRUCTURED SEAM, NEVER THE PLAIN TEXT ONE. `runStructured` owns
 *   sovereignty policy and is deliberately non-fallbackable. ⛔ No
 *   `getMaiaResponse`, no `generateText`, and NO FALLBACK TO EITHER when
 *   structured inference refuses — a refusal is the answer.
 *
 * 3 ⭐ EVERY SUPPLIED BLOCK MUST CROSS MIPA AND THE RENDERER. The required set
 *   is what the assembly actually produced, so a silently dropped block refuses
 *   the handoff rather than thinning the prompt.
 *
 * 4 ⭐⭐ THE INVOCATION IS FROZEN BEFORE THE PROVIDER CALL and the same value
 *   goes to persistence. ⛔ No assembly reread after the provider returns.
 *
 * 5 ⭐⭐ A PROPOSAL IS AN EDIT OF THE AUTHOR'S PASSAGE, NOT A REPLACEMENT OF IT.
 *   The author declares an editing latitude; MAIA is told it; and what comes
 *   back is MEASURED against the frozen locus before anything is written.
 *   ⛔ A proposal beyond the latitude refuses the whole turn — it is never
 *   trimmed, never downgraded to a reply, and never shown to the author as
 *   strike-through over their own words for them to police.
 */

import { KeepWitness } from '@/lib/sanctuary/studioPosture';
import { answerChoicesInstruction } from '@/lib/writersStudio/answerChoices';
import { randomUUID } from 'node:crypto';
import { query } from '@/lib/db/postgres';
import { runStructured } from '@/lib/writersStudio/meteredStructured'; // the structured seam, unchanged, plus the shadow MAIA meter
import { judgeEditorialQuotes, quoteCorrection, QUOTE_NOT_IN_TEXT_DETAIL, editorialQuoteDisciplineInstruction } from './editorialQuoteGate';
import type { DispatchObservation } from '@/lib/ai/structured/dispatch';
import { establishDisclosureBoundary, mayCrossBoundary } from '@/lib/disclosure/disclosureBoundary';
import { confirmDisclosureCrossed } from '@/lib/disclosure/contextDisclosureReceipt';
import { shouldConfirmCrossing } from '@/lib/disclosure/crossingConfirmation';
import { TurnPosture } from '@/lib/sanctuary/turnPosture';
import type { StructuredRequest } from '@/lib/ai/structured/types';
import { constructEditorialWriterTurn, renderEditorialTurn } from '@/lib/writers-studio/canonicalWriterTurn';
import { writerUnderstandingContextForManuscript } from '@/lib/writersStudio/writerUnderstandingServer';
import { decisionContextForManuscript } from '@/lib/writersStudio/decisionRecord';
import { writerCorrectionContextForManuscript } from '@/lib/writersStudio/writerCorrectionsServer';
import type { CandidateBlock, MemberIdentity, TierStrategy } from '@/lib/maia/canonical-turn';
import { buildTeachingRuntimeBridge } from '@/lib/maia/teaching/TeachingRuntimeBridge';
import { editorialDirective, type EditorialDepth, replyLengthInstruction, responsiveLengthDirective, type ReplyLength } from '@/lib/writersStudio/editorialDepth';
import { teachingTurnInstruction, type TeachingAnchor } from '@/lib/writersStudio/teachingTurn';
import { conversationTurnInstruction, type TurnShape } from '@/lib/writersStudio/conversationTurn';
import { passageActInstruction, type PassageAct } from '@/lib/writersStudio/passageActs';
import { arrivalOriginInstruction, type ArrivalOrigin } from '@/lib/writersStudio/arrivalOrigin';
import { exampleOriginInstruction } from '@/lib/writersStudio/exampleOrigin';
import { OPENING_STAND_IN, conversationOpeningInstruction, type OpeningGesture } from '@/lib/writersStudio/conversationOpening';
import { studioGuideInstruction } from '@/lib/writersStudio/studioGuide';
import { studioActionsInstruction } from '@/lib/writersStudio/studioActions';
import { relationalCraftSystemGuidance } from '@/lib/writersStudio/relationalCraftExchange';
import {
  admitEditorialToolEnvelope, EDITORIAL_TOOL_NAME, editorialToolSchemaForKinds,
  editorialTurnIdentity, priorRelationshipMaiaEditorialTurnCandidate,
  type EditorialInvocation, type MemberActKind, type OutcomeRefusal,
} from '../editorialDiscourse/contract';
import type { ResolvedPriorMaiaEditorialCarry } from '@/lib/writers-studio/relationshipCarriage';
import {
  DEFAULT_SCOPE_DECLARATION, LATITUDE_BANDS, judgeProposalScope, latitudeInstruction,
  type EditorialScopeDeclaration, type ScopeRefusal, type ScopeMeasure,
} from '../editorialScope/contract';
import { replacementIsWritersOwnWords } from '../editorialScope/writerAuthored';
import {
  UNFAMILIAR_BOUND, measureVoiceIntrusion, voiceNote,
} from '../editorialScope/voice';
import {
  REPLY_ONLY_REFUSAL_DETAIL,
  SEQUENCE_REFUSAL_DETAIL,
  passageRangeInstruction,
  availableOutcomeKinds,
  proposalPolicyInstruction,
  sequenceGateActive,
  sequenceInstruction,
  type ProposalPolicy,
} from '../editorialScope/sequence';
import { assembleEditorialCognition, type AssemblyRefusal } from './assembly';
import { workPausesRevisions, workQuestionsOnlyInstruction, workStudioProgram, workProgramUncertainInstruction } from './workRevisionPause';
import { studioPathById } from '@/lib/writersStudio/studioPaths';
import { persistMaiaEditorialOutcome, type MaiaOutcomeRefusal, type MaiaOutcomeResult } from './maiaOutcome';
import { detectNoopAdjustment, type NoopAdjustmentReason } from './noopProposal';
import { evaluateUnchangedProposal } from './unchangedProposal';
import { acceptedEditChangedInstruction, acceptedEditPlaceUnconfirmedInstruction, standingEditInstruction } from './appliedEditStands';

/** ⭐ The capability owns its model pin. ⛔ Never chosen by HTTP. */
export const EDITORIAL_MODEL = process.env.MAIA_EDITORIAL_MODEL || 'claude-opus-5';
const MAX_TOKENS = 4096;

/** ⛔ VERIFIED ONLY. An editorial act has no anonymous or guest form. */
export type VerifiedIdentity = Extract<MemberIdentity, { status: 'verified' }>;

/**
 * ⭐⭐ THE CAPABILITY OWNS ITS COGNITION TIER.
 *
 * ⛔ Not a parameter. HTTP cannot select it — but more importantly no later
 * SERVER caller can either, without deliberately editing this file. A tier
 * accepted from a caller is a tier some caller will eventually choose.
 */
const EDITORIAL_STRATEGY: TierStrategy = { tier: 'CORE' };

export interface EditorialTurnInput {
  /**
   * ⭐⭐ ONE IDENTITY, NOT TWO. The member id is DERIVED from the minted
   * identity below.
   *
   * ⛔ An earlier cut took `memberId` AND `identity`, which is two potentially
   * divergent answers to *who is acting* — the same defect class as the second
   * succession resolver and the duplicated act vocabulary, at the identity
   * boundary. ⭐ There is now no parallel identity truth to disagree with.
   */
  readonly identity: VerifiedIdentity;
  readonly threadId: string;
  readonly relationshipId?: string;
  /** A2-11 server-resolved carry only. Raw HTTP carry requests never cross here. */
  readonly carry?: ResolvedPriorMaiaEditorialCarry;
  /** The turn ER-R1 just persisted. ⛔ Its BODY is read from the database, not passed. */
  readonly currentTurnIndex: number;
  readonly declaredAct: MemberActKind;
  readonly currentDirectionId: string | null;
  readonly exchangeId: string;
  readonly sanctuary: boolean;
  /**
   * ⭐⭐ THE AUTHOR'S DECLARED EDITING LATITUDE for this exchange.
   *
   * ⛔ Absence is not permission: it resolves to `DEFAULT_SCOPE_DECLARATION`,
   * which is the most protective setting available. A caller that forgets the
   * field gets "Touch" and no paragraph removal — never the other way round.
   */
  readonly scope?: EditorialScopeDeclaration;
  /**
   * ⭐ The writer's PER-WORK release of the sequence gate.
   * ⛔ Absence is not release. It defaults to `false`, so a caller that forgets
   * the field gets the discussion-first order rather than losing it.
   */
  readonly mayProposeImmediately?: boolean;
  /** Turn-local outcome permission. ⛔ Defaults to allow; exploratory surfaces
   * may close the proposal/direction vocabulary to reply_only. */
  readonly proposalPolicy?: ProposalPolicy;
  /** Explicitly selected response register; NEVER inferred from the writer. */
  readonly responseDepth?: EditorialDepth;
  /** The writer's own length choice (Shorter / Say more). ⛔ A closed value, never text. */
  readonly replyLength?: ReplyLength;
  /** The teaching button the writer pressed (F1). Its shape is added here,
   *  server-side; the writer's turn holds only the button's words. */
  readonly teachingAnchor?: TeachingAnchor;
  /** The free Ask box (Design 3C). Its shape is added here, server-side;
   *  the writer's turn holds only what they typed or said. */
  readonly turnShape?: TurnShape;
  /** The card the writer pressed (conversation-first Focus, step 1). Its instruction is
   *  added here, server-side; the writer's turn holds only the button's words. */
  readonly passageAct?: PassageAct;
  /** Where the writer arrived from (F1), resolved by the route from the member's own
   *  frozen reading. Its framing is added here; ⛔ never stored as the writer's turn. */
  readonly arrivalOrigin?: ArrivalOrigin;
  /** "Try this on my page" (founder 2026-11-24): MAIA's own earlier Work-conversation reply holding an example, resolved
   *  by the route from the member's own conversation. Its framing is added here; ⛔ never stored as the writer's turn, and
   *  never applied as it stands: her new proposal is what the latitude check judges. */
  readonly exampleOrigin?: string;
  /**
   * R2: MAIA speaks first. The writer's gesture is a typed event, never a turn: there is
   * NO author row to read, `currentTurnIndex` must be 0, and the outcome is forced to
   * reply_only whatever the caller sent.
   */
  readonly opening?: { readonly gesture: OpeningGesture };
}

export type EditorialTurnRefusal =
  | AssemblyRefusal
  | 'relationship_scope_unmeasured'
  | 'current_turn_not_found'
  /** ⛔ A supplied candidate did not survive MIPA or the renderer. */
  | 'handoff_unproven'
  | OutcomeRefusal
  | MaiaOutcomeRefusal
  /**
   * ⭐⭐ THE PROVIDER DID NOT SAY WHICH MODEL ANSWERED, or said a different one.
   * ⛔ Writer's Studio will not attribute authorship it cannot name.
   */
  | 'model_unattributable'
  /** The structured seam refused. ⛔ There is no fallback below this. */
  | 'structured_refused'
  /**
   * ⭐ Authorization or accountability for the crossing could not be
   * established. ⛔ NOTHING was sent — the refusal happens before the author's
   * words enter cognition, which is the whole point of putting it here.
   */
  | 'disclosure_unavailable'
  /** A provider response may already have crossed, but the durable crossing
   * receipt could not be confirmed. Never retry or describe this as unsent. */
  | 'disclosure_confirmation_unresolved'
  /**
   * ⭐⭐ THE PROPOSAL IS IN SOMEONE ELSE'S VOCABULARY, far past what the
   * writer's latitude could plausibly mean. ⛔ Below the bound this is REPORTED
   * and nothing is blocked — a studio that teaches shows the writer the thing.
   */
  | 'voice_intrusion'
  /**
   * ⭐ MAIA proposed wording on a turn where proposing was not available.
   * ⛔ A BACKSTOP, not the mechanism: the schema already withheld the kind.
   * Schema enforcement is a request to a provider, not a guarantee, and a law
   * that exists only in a schema holds until a provider disagrees.
   */
  | 'sequence_discussion_first'
  /** ⛔ Exploratory reply-only turn returned a Direction or proposal anyway. */
  | 'proposal_policy_reply_only'
  /**
   * ⭐⭐ THE PROPOSAL EXCEEDED THE AUTHOR'S DECLARED LATITUDE.
   * ⛔ Nothing was written, and the wording is not shown.
   */
  | ScopeRefusal
  /**
   * ⭐⭐ THE PROPOSAL REPEATS MAIA'S OWN IMMEDIATELY PRECEDING WORDING,
   * BYTE-IDENTICAL, AT THE EXACT FROZEN PREDECESSOR THIS TURN WAS INVOKED
   * AGAINST (EA-NOOP-ADJUSTMENT-01). ⛔ Nothing was written.
   */
  | NoopAdjustmentReason
  /**
   * ⭐ MAIA's reply put a long span in quotation marks that is not in the text she was given for this turn
   * (WS-WORK-CONTINUITY A2). ⛔ Nothing was written; the whole turn is refused, never repaired.
   */
  | 'quote_not_in_text';

export type EditorialTurnResult =
  | {
      readonly ok: true;
      readonly invocation: EditorialInvocation;
      readonly request: StructuredRequest;
      readonly persisted: Extract<MaiaOutcomeResult, { ok: true }>;
      /**
       * ⭐ What the suggestion brought in that is not the writer's, or `null`.
       * ⛔ Present on SUCCESS — it is a thing to notice, not a thing to fail.
       */
      readonly voice: {
        readonly note: string; readonly unfamiliar: readonly string[];
        readonly sampleWords: number;
      } | null;
    }
  | {
      readonly ok: false;
      readonly reason: EditorialTurnRefusal;
      readonly detail?: string;
      /**
        * ⭐ Present only on `structured_refused`: whether a provider response was
        * observed. ⛔ This is what lets a disclosure receipt say whether the
        * crossing happened, since `reason` alone cannot — an HTTP error and a
        * refused connection are the same refusal with different `detail`.
        * ⚠️ `unknown` is a real answer, not a missing one.
        */
      readonly dispatch?: DispatchObservation;
      /** ⭐ Present only on a scope refusal, so the writer can be told in counts. */
      readonly scope?: { readonly measure: ScopeMeasure; readonly wouldPassAtLatitude: number | null };
      /** ⭐ Present on a voice refusal, so the writer sees WHICH words. */
      readonly voice?: {
        readonly note: string; readonly unfamiliar: readonly string[];
        readonly sampleWords: number;
      };
    };

export async function runEditorialTurn(
  input: EditorialTurnInput,
): Promise<EditorialTurnResult> {
  /* ⭐ DERIVED, never accepted. */
  const memberId: string = input.identity.memberId;
  const { threadId, currentTurnIndex } = input;

  /* 1 ⭐⭐ THE DURABLE TURN IS THE UTTERANCE. */
  let utterance: string;
  if (input.opening) {
    /* R2 / O1(a): no writer words exist. ⛔ Nothing is read from ask_turns and nothing
       stands in as the writer's speech in storage; this bracketed line is model input only. */
    if (currentTurnIndex !== 0) return { ok: false, reason: 'current_turn_not_found' };
    /* An opening is recorded in relationship custody or not at all. */
    if (input.relationshipId === undefined) return { ok: false, reason: 'relationship_scope_unmeasured' };
    utterance = OPENING_STAND_IN;
  } else {
    const t = await query<{ body: string }>(
      `SELECT body FROM ask_turns tu
         JOIN ask_threads th ON th.id = tu.thread_id
        WHERE tu.thread_id = $1 AND tu.turn_index = $2
          AND tu.speaker = 'author' AND th.member_id = $3`,
      [threadId, currentTurnIndex, memberId]);
    if (t.rows.length === 0) return { ok: false, reason: 'current_turn_not_found' };

    /* 2 · assemble */
    utterance = t.rows[0]!.body;
  }

  const assembly = await assembleEditorialCognition({
    memberId, threadId, currentTurnIndex,
    declaredAct: input.declaredAct, currentDirectionId: input.currentDirectionId,
  });
  if (!assembly.ok) return { ok: false, reason: assembly.reason };
  if (input.relationshipId !== undefined && assembly.locusScopeKind === null) {
    return { ok: false, reason: 'relationship_scope_unmeasured' };
  }

  // 🎓 T8A — teaching is a named, governed participant in the existing Writer cognition seam.
  // It is computed only from this durable current utterance and expires with this turn.
  const teaching = buildTeachingRuntimeBridge({
    surface: 'writers_studio',
    route: 'writers_studio_editorial',
    context: 'writers_studio',
    audience: 'writer',
    domainKey: 'writing_rhetoric',
    message: utterance,
    interactionId: threadId,
    turnId: input.exchangeId,
  });
  const teachingBlocks: CandidateBlock[] = teaching.active
    ? [{ producerId: 'computed.teaching_intelligence', text: teaching.directive }]
    : [];
  /* ⭐⭐ THE BOUNDARY — authorization AND accountability, before the author's
   * words become part of what MAIA is given.
   *
   * Founder ruling 2026-09-21: external editorial processing requires
   * authorization before dispatch AND a durable record naming destination and
   * disclosed context. `establishDisclosureBoundary` does both in that order —
   * consent first and fail-closed, then an `attempted` receipt — and returns
   * permission only when both hold.
   *
   * ⭐ WHY HERE AND NOT IN THE ROUTE, where every other boundary is established.
   * The identities a receipt must name — the Work and the section — are derived
   * from the thread's locus, which is resolved by `assembleEditorialCognition`.
   * ⛔ The route does not hold them, and a receipt naming coordinates the caller
   * supplied rather than the ones the crossing used would be evidence of the
   * wrong thing.
   *
   * ⚠️ AND THE NARROWING, STATED RATHER THAN PAPERED OVER. Assembly has already
   * read the locus text into this process. The boundary therefore precedes prose
   * entering COGNITION — which is what `->maia_cognition` names and what a
   * refusal here prevents — ⛔ but it does NOT precede prose being read from the
   * database. Making authority precede the read as well requires splitting the
   * locus read so identity resolves before text, which would touch the frozen
   * locus the scope law measures against. ⭐ That is the stronger ordering and it
   * is OWED; it is not what this repair does.
   */
  const disclosureId = randomUUID();
  const boundaryRequest: Parameters<typeof establishDisclosureBoundary>[0] = {
    requestId: input.exchangeId,
    posture: TurnPosture.resolve({ sanctuary: false }),
    memberId,
    sessionId: threadId,
    disclosure: {
      disclosureId,
      boundary: 'writers_studio.editorial_turn->maia_cognition',
      sourceClass: 'work',
      participationBasis: 'member_invoked',
      sourceRef: assembly.manuscriptId,
      /* ⭐ `passage`, and therefore ⛔ NO `sectionRef`. The disclosed thing is the
         locus, not the section; naming the containing section would materially
         narrow reconstruction, which the receipt type and a CHECK both refuse. */
      scopeKind: 'passage',
      gesture: 'work_with_this',
    },
  };
  const boundary = await establishDisclosureBoundary(boundaryRequest);
  if (!mayCrossBoundary(boundary)) {
    /* ⛔ Nothing assembled into cognition, nothing dispatched. The member's act
       stands; only the crossing was refused. */
    return {
      ok: false, reason: 'disclosure_unavailable',
      detail: boundary.kind === 'consent_unavailable' ? boundary.reason : boundary.outcome.kind,
    };
  }


  /* ⭐ WS-DECISION-CONTINUITY — the writer's settled decisions, via the ONE shared read; Sanctuary reads nothing. */
  const declaredWriterContext = [
    await writerUnderstandingContextForManuscript(memberId, assembly.manuscriptId),
    input.sanctuary ? '' : await decisionContextForManuscript(memberId, assembly.manuscriptId),
    /* E0 walk 2026-11-23: corrections the writer KEPT (in either conversation) reach this room too. */
    input.sanctuary ? '' : await writerCorrectionContextForManuscript(memberId, assembly.manuscriptId),
  ].filter(Boolean).join("\n\n");
  const intentionBlocks: CandidateBlock[] = declaredWriterContext
    ? [{
        producerId: 'member.writer_intention',
        text: [
          declaredWriterContext,
          'Use these declarations to preserve what the writer explicitly intends.',
          'They may explain an unusual choice or establish a requested challenge area.',
          'They do not override the writer’s current ask and do not authorize editing on their own.',
        ].join('\n'),
      }]
    : [];
  const carryBlocks: CandidateBlock[] = input.carry
    ? [priorRelationshipMaiaEditorialTurnCandidate({
        sourceEpisodeSequence: input.carry.sourceEpisodeSequence,
        sourceScope: input.carry.sourceScope,
        body: input.carry.sourceBody,
      })]
    : [];
  const cognitionBlocks: CandidateBlock[] = [
    ...assembly.blocks,
    ...intentionBlocks,
    ...carryBlocks,
    ...teachingBlocks,
  ];

  /* ⭐ The author's declaration, resolved ONCE and used for both the
     instruction MAIA is given and the law her answer is judged by. ⛔ Two
     resolutions could disagree, and the one that governs must be the one she
     was told about. */
  const scope: EditorialScopeDeclaration = input.scope ?? DEFAULT_SCOPE_DECLARATION;
  /* ⭐ WORK-WIDE "MAIA asks, never rewrites" (founder authorization 2026-11-13,
     ledger #1938). The writer's own durable setting on the Work outranks any
     per-turn declaration: a client cannot send 'allow' past it. Read on every
     non-opening turn: it also decides MAIA's no-wording instruction, which a client
     that already sent reply_only still needs (2026-11-15). Fails closed (see
     workRevisionPause.ts). */
  const workPaused = !input.opening
    && await workPausesRevisions(memberId, assembly.chainId, assembly.manuscriptId);
  /* The Work's Studio program (2026-11-15): MAIA coaches in that program's posture, looked up by id. */
  const workProgram = input.opening ? { kind: 'none' as const }
    : await workStudioProgram(memberId, assembly.chainId, assembly.manuscriptId);
  const workPath = workProgram.kind === 'one' ? studioPathById(workProgram.id) : null;
  /* Ambiguous, unreadable, or a stored id the registry no longer knows: the conservative common ground (review F3). */
  const workProgramUncertain = workProgram.kind === 'ambiguous' || workProgram.kind === 'unknown'
    || (workProgram.kind === 'one' && workPath === null);
  /* An accepted edit of this conversation stands on the page (assembly established it, exactly once). The conversation
     continues and MAIA may propose again: her proposal replaces the standing wording, which is what `assembly.locusText`
     now is, so every edit law below measures against it. This changes no policy: it is an instruction, not a gate. */
  const standing = input.opening ? undefined : assembly.standing;
  /* An accepted edit was changed by hand since: the server applies nothing here, so no proposal is offered (a card
     would describe a change "Use it" refuses). This one IS a gate, and a client cannot send 'allow' past it. */
  const editChangedByHand = !input.opening && assembly.acceptedEditChangedByHand === true;
  const proposalPolicy: ProposalPolicy = input.opening || workPaused || editChangedByHand
    ? 'reply_only' : (input.proposalPolicy ?? 'allow');

  /* ⭐⭐ THE SEQUENCE GATE (founder ruling, 2026-09-20): at latitude 1, and only
     there, MAIA discusses before offering wording — unless the writer has
     flipped it for this Work. Resolved ONCE, like the scope, so the schema she
     is given and the backstop she is judged by cannot disagree. */
  const gated = sequenceGateActive({
    declaration: {
      latitude: scope.latitude,
      mayProposeImmediately: input.mayProposeImmediately === true,
    },
    hasPriorMaiaTurn: assembly.hasPriorMaiaTurn,
  });

  /* 3 ⭐⭐ FREEZE. Everything after this uses THIS object. */
  const invocation: EditorialInvocation = {
    chainId: assembly.chainId,
    threadId,
    authoredAgainstVersionId: assembly.invokedAgainstVersionId,
    /* ⭐⭐ The words the scope law will measure against. ⛔ Never re-read. */
    locusText: assembly.locusText,
  };

  /* 4 · canonical turn → MIPA → renderer, proving every supplied block crossed */
  /* ⭐ `constructCanonicalTurn` adjudicates internally — MIPA runs inside the
     constructor, so the turn that comes back already carries its admitted
     membership. ⛔ Calling `adjudicateParticipation` again here would be a
     second adjudication of the same turn. */
  /* ⭐ THE RULED HELPER decides thread identity — `sessionRef = threadId`,
     `turnId = exchangeId`. ⛔ Not an equivalent value handed in by a caller. */
  const ids = editorialTurnIdentity(threadId, input.exchangeId);
  const turn = constructEditorialWriterTurn({
    identity: input.identity, sessionRef: ids.sessionRef, exchangeId: ids.turnId,
    ask: utterance, sanctuary: input.sanctuary,
  }, cognitionBlocks);
  const proof = renderEditorialTurn(turn, EDITORIAL_STRATEGY, cognitionBlocks.map((b) => b.producerId));
  if (!proof) return { ok: false, reason: 'handoff_unproven' };

  /* 5 ⛔ THE STRUCTURED SEAM. No fallback exists below this call. */
  const request: StructuredRequest = {
    model: EDITORIAL_MODEL,
    /* ⭐ THE LATITUDE IS STATED TO HER, as a courtesy so a refusal is the
       exception rather than the routine. ⛔ It is NOT the enforcement — every
       sentence of it is also a bound checked below on what actually comes
       back, and deleting this line would not change what is permitted. */
    system: [
      proof.systemPrompt,
      // Server-owned fixed editorial register, not author-authored speech.
      // Both derive from the exact durable utterance and chosen depth only.
      // No new context, corpus, or identity crosses this instruction.
      editorialDirective(input.responseDepth ?? 'guided'),
      // Founder 2026-11-05: length follows the request in front of her (not Learning,
      // which keeps its own one-idea rule).
      responsiveLengthDirective(input.responseDepth ?? 'guided'),
      // Server-owned teaching shape (F1): how to answer a Teach me, never a
      // sentence stored as the writer's.
      input.teachingAnchor ? teachingTurnInstruction(input.teachingAnchor) : '',
      // Server-owned conversational shape for the free Ask box (Design 3C).
      input.turnShape === 'conversation' ? conversationTurnInstruction() : '',
      // Server-owned instruction for the card the writer pressed (step 1).
      input.passageAct ? passageActInstruction(input.passageAct) : '',
      // Server-owned arrival framing (F1), from the member's own saved reading.
      input.arrivalOrigin ? arrivalOriginInstruction(input.arrivalOrigin) : '',
      // Server-owned: the example she showed in the Work conversation, from the member's own conversation.
      input.exampleOrigin ? exampleOriginInstruction(input.exampleOrigin) : '',
      // R2: the opening's shape is server-owned too.
      input.opening ? conversationOpeningInstruction() : '',
      // Server-owned map of the Studio's real controls (Design 1A), so "how do I"
      // gets the actual tool instead of a workaround. Names only; she presses nothing.
      // In Sanctuary it leaves out every tool that reads, keeps or plans (walk 2026-11-09, defect 5).
      studioGuideInstruction({ sanctuary: input.sanctuary }),
      // Design 1B: MAIA may offer one control as a marker; the writer clicks it.
      studioActionsInstruction('passage-focus'),
      // Founder 2026-11-05: a closed question may carry two or three one-click answers.
      input.teachingAnchor ? '' : answerChoicesInstruction(),
      relationalCraftSystemGuidance(utterance),
      latitudeInstruction(scope),
      sequenceInstruction(gated),
      proposalPolicyInstruction(proposalPolicy),
      // Founder 2026-12-15: range when invited (reframes, versions, the subject's nature, questions). Never on a Work that
      // keeps every sentence the writer's (paused or under a program), where the questions-only posture stands alone.
      !workPaused && !workPath && !workProgramUncertain && !input.teachingAnchor ? passageRangeInstruction() : '',
      /* ⭐ EVERY turn, because `judgeEditorialQuotes` refuses every turn by it.
         Unconditional on purpose: the conditional version of this discipline
         (below, for a paused Work) left an ordinary Work judged by a rule it was
         never told — the founder walk of 2026-11-23. The 2026-12-14 retry
         (`quoteCorrection`) recovers from a miss; this is what stops her missing,
         so the second send and its second boundary crossing stay rare. */
      editorialQuoteDisciplineInstruction(proposalPolicy !== 'reply_only'),
      // Work-wide "MAIA asks, never rewrites": no wording in any channel (2026-11-15).
      workPaused ? workQuestionsOnlyInstruction() : '',
      // The writer's own "Use it" stands on the page: stay in the conversation; a further edit replaces it (2026-12-02).
      standing && !workPaused ? standingEditInstruction(standing.canUndo) : '',
      /* Same gate, two true accounts: the passage was changed, or only the text around it was (walk 2026-12-04). */
      editChangedByHand && !workPaused
        ? (assembly.acceptedEditPlaceUnconfirmed === true
          ? acceptedEditPlaceUnconfirmedInstruction() : acceptedEditChangedInstruction())
        : '',
      // The Work's Studio program, in its own posture (registry by id; never client-supplied text).
      workPath ? workPath.studioPosture : workProgramUncertain ? workProgramUncertainInstruction() : '',
      // Last, so the writer's own length choice outranks every default shape.
      input.replyLength ? replyLengthInstruction(input.replyLength) : '',
    ].filter(Boolean).join('\n\n'),
    /* Founder ruling 2026-12-15 ("Yes, skip caching"): a Sanctuary turn sends no cache marker at all. */
    ...(input.sanctuary ? { noCache: true } : {}),
    messages: [{ role: 'user', content: utterance }],
    maxTokens: MAX_TOKENS,
    /* ⭐ THE SCHEMA IS BUILT FOR THIS TURN. When the gate is on,
       `reply_with_proposal` is simply not among the kinds. */
    tools: [{ name: EDITORIAL_TOOL_NAME, inputSchema: editorialToolSchemaForKinds(availableOutcomeKinds(gated, proposalPolicy)),
      schemaEnforcement: 'required',
      description: 'Return exactly one editorial outcome. For a proposal use this nested shape: '
        + '{"kind":"reply_with_proposal","reply":"Your explanation","proposal":{"replacementText":"Exact candidate wording","rationale":"Editorial purpose: Short name. Reason"}}. '
        + 'proposal is an OBJECT, never a string. replacementText and rationale belong INSIDE proposal, never at the top level. '
        + 'For discussion without wording use {"kind":"reply_only","reply":"Your answer"}. '
        + 'Omit unused proposal/direction fields entirely; do not send null or both adjuncts.' }],
    toolChoice: { type: 'tool', name: EDITORIAL_TOOL_NAME },
  };
  /* One send to MAIA: dispatch, receipt confirmation, attribution and admission, in that order. Both attempts below use exactly this. */
  const sendOnce = async (sent: StructuredRequest, receiptId: string): Promise<Extract<EditorialTurnResult, { ok: false }> | {
    ok: true; structured: Extract<Awaited<ReturnType<typeof runStructured>>, { ok: true }>;
    admission: Extract<ReturnType<typeof admitEditorialToolEnvelope>, { ok: true }>;
    reportedModel: string; modelAgreement: 'agreed';
  }> => {
  const structured = await runStructured(sent);
  if (!structured.ok) {
    /* ⭐ `detail` stays the refusal CLASS, unchanged — the caller's contract is
       not rewritten here. ⛔ What is added is the delivery fact, which the class
       cannot carry: `provider_unavailable` covers both a request that arrived
       and was rejected and one that never left. */
    /* ⭐⭐ CONFIRM FROM ARRIVAL, NOT FROM SUCCESS — founder ruling 2026-09-21.
     * A provider that answered received the words, whatever it answered. ⛔ A
     * refusal is not evidence of non-arrival.
     *
     * ⚠️ `unknown` does NOT confirm. A timeout may have arrived and been lost,
     * and the receipt stays `attempted`, which the table defines as *a crossing
     * MAY have occurred and was not confirmed* — ⛔ never as nothing crossed.
     * That is the honest state and it needs no new vocabulary. */
    if (shouldConfirmCrossing({ kind: 'refusal', dispatch: structured.dispatch })) {
      let confirmed = false;
      try { confirmed = await confirmDisclosureCrossed(receiptId); } catch { confirmed = false; }
      if (!confirmed) {
        return {
          ok: false,
          reason: 'disclosure_confirmation_unresolved',
          detail: 'provider_disclosure_confirmation_unresolved',
          dispatch: structured.dispatch,
        };
      }
    }
    return {
      ok: false, reason: 'structured_refused', detail: structured.refusal,
      dispatch: structured.dispatch,
    };
  }
  /* ⭐ A result came back, so the words demonstrably arrived.
   * ⛔ Confirmation is part of accountability, not telemetry. A failed receipt
   * confirmation may never be followed by admission/persistence and a 200. */
  if (shouldConfirmCrossing({ kind: 'result' })) {
    let confirmed = false;
    try { confirmed = await confirmDisclosureCrossed(receiptId); } catch { confirmed = false; }
    if (!confirmed) {
      return {
        ok: false,
        reason: 'disclosure_confirmation_unresolved',
        detail: 'provider_disclosure_confirmation_unresolved',
        dispatch: 'response_observed',
      };
    }
  }

  /* 6 ⛔ ADMISSION. A refusal here reaches no transaction, and prose is never
     inspected afterwards to rescue it. */
  /* ⭐⭐ ATTRIBUTION BEFORE ADMISSION — the Writer's Studio acceptance rule.
   *
   * The shared seam REPORTS the facts (`model` requested/sent · `reportedModel`
   * as the provider named it · `modelAgreement` derived). ⭐ It does not judge
   * them, and it should not: other callers may lawfully tolerate a substitution.
   *
   * ⛔ THIS CAPABILITY DOES NOT. A durable MAIA turn is an attribution of
   * authorship, and an editorial act attributed to a model the provider did not
   * name — or named differently — is an attribution nobody can stand behind.
   * ⛔ Refused BEFORE admission, so nothing is admitted and nothing is written.
   */
  const { reportedModel, modelAgreement } = structured.result.provenance;
  if (reportedModel === null || modelAgreement !== 'agreed') {
    return {
      ok: false, reason: 'model_unattributable',
      detail: 'model_attribution_unverified',
    };
  }

  const admission = admitEditorialToolEnvelope(structured.result.content);
  if (!admission.ok) return { ok: false, reason: admission.reason };
  return { ok: true, structured, admission, reportedModel, modelAgreement };
  };
  let answered = await sendOnce(request, disclosureId);
  if (!answered.ok) return answered;

  /* 6-A2 ⭐ MECHANICAL QUOTE FIDELITY, before any other judgement of the content and before anything is written.
     P0 2026-12-14: one miss used to cost the writer the whole answer. As in the Work conversation, she is now asked ONCE more, told which
     quotation failed. ⛔ The gate is unchanged: the second answer is judged by the same law against the ORIGINAL request, never against the
     correction (which repeats the failed wording and must not ground it), and a second miss is refused whole.
     ⛔ A second send is a second crossing: it needs its own permission and its own receipt, or it does not happen. */
  const quotes = judgeEditorialQuotes(request, answered.admission.outcome as never);
  if (!quotes.ok) {
    const againId = randomUUID();
    const againBoundary = await establishDisclosureBoundary({ ...boundaryRequest, disclosure: { ...boundaryRequest.disclosure, disclosureId: againId } });
    if (!mayCrossBoundary(againBoundary)) return { ok: false, reason: 'quote_not_in_text', detail: QUOTE_NOT_IN_TEXT_DETAIL };
    answered = await sendOnce({ ...request, system: `${request.system}\n\n${quoteCorrection(quotes.ungrounded)}` }, againId);
    if (!answered.ok) return answered;
    if (!judgeEditorialQuotes(request, answered.admission.outcome as never).ok) {
      return { ok: false, reason: 'quote_not_in_text', detail: QUOTE_NOT_IN_TEXT_DETAIL };
    }
  }
  const { structured, admission, reportedModel, modelAgreement } = answered;

  /* 6b ⭐⭐ THE SCOPE LAW — WS-EDITORIAL-SCOPE-01.
   *
   * ⛔ A SECOND ADMISSION CONDITION, DELIBERATELY ITS OWN GATE. The first proved
   * the ENVELOPE was well formed; this proves the PROPOSAL is an edit of the
   * author's passage rather than a replacement of it. They are different
   * questions with different inputs — the first needs only MAIA's answer, this
   * one needs the author's words — and merging them would have made the
   * envelope admitter depend on the Work.
   *
   * ⭐ MEASURED AGAINST THE FROZEN LOCUS, so she is judged against exactly what
   * she was shown.
   *
   * ⛔⛔ AND THE WHOLE TURN IS REFUSED, NOT REPAIRED. It would be easy here to
   * keep `reply` and drop the proposal — and that would be the system authoring
   * MAIA's act, which is the member-side anti-classification law read from the
   * other end. She proposed; the proposal was not permitted; nothing of hers is
   * kept and nothing of the author's is shown struck through. The member's own
   * act already persisted and still stands.
   */
  /* 6a ⭐ THE SEQUENCE BACKSTOP. ⛔ Reached only if a provider returned a kind
     the schema withheld — rare by construction, and never the ordinary path,
     which is why this lane narrows the vocabulary instead of refusing. */
  if (proposalPolicy === 'reply_only' && admission.outcome.kind !== 'reply_only') {
    return { ok: false, reason: 'proposal_policy_reply_only', detail: REPLY_ONLY_REFUSAL_DETAIL };
  }

  if (gated && admission.outcome.kind === 'reply_with_proposal') {
    return { ok: false, reason: 'sequence_discussion_first', detail: SEQUENCE_REFUSAL_DETAIL };
  }

  let voice: {
    note: string; unfamiliar: readonly string[]; sampleWords: number;
  } | null = null;

  /* What is persisted. It is `admission.outcome` unless the unchanged-proposal law below
     withholds the proposal and keeps the reply. */
  let outcome: typeof admission.outcome = admission.outcome;
  let withheld = false;

  if (admission.outcome.kind === 'reply_with_proposal') {
    /* 6a1 ⭐⭐ THE UNCHANGED-PROPOSAL LAW (founder rulings 2026-12-01 and 2026-12-02).
     *
     * A candidate byte-identical to the passage this conversation is about is not an
     * edit. ⛔ Measured against `invocation.locusText`, so it holds for a FIRST proposal,
     * where the no-op law below has no predecessor and stays silent.
     *
     * ⭐ THE EDIT IS WITHHELD; THE CONVERSATION IS KEPT. The proposal is not persisted, so
     * no "No change to your words" card can stand under a reply that describes a change.
     * MAIA's reply IS persisted, as a reply, with a Studio note appended to the stored
     * turn itself saying no edit was added. The note is IN the turn, not beside it, so it
     * is there after a reload, on every surface that shows the conversation, and in the
     * history MAIA is given next time (third independent review: a note held only on
     * screen left the stored reply claiming an edit that did not exist). Founder, 2026-12-02: "reject the invalid editorial
     * operation while preserving any valid and useful conversation… distinguish the
     * integrity of an editorial action from the continuity of a relationship."
     *
     * ⛔ THIS IS THE ONLY LAW HERE THAT KEEPS THE REPLY. The no-op, scope and voice laws
     * below still refuse the whole turn, by their own rulings; nothing about them changes.
     * It applies whether or not the page still reads the passage: the card diffs the same
     * frozen text, so a "restoration" would render as no change too.
     * Pure: no read, no model.
     */
    const unchanged = evaluateUnchangedProposal(
      invocation.locusText, admission.outcome.proposal.replacementText);
    if (unchanged.isUnchanged) {
      outcome = { kind: 'reply_only', reply: `${admission.outcome.reply}\n\n${unchanged.note}` };
      withheld = true;
    }
  }

  if (admission.outcome.kind === 'reply_with_proposal' && !withheld) {
    /* 6a2 ⭐⭐ THE NO-OP LAW — EA-NOOP-ADJUSTMENT-01.
     *
     * ⛔ Measured against the EXACT frozen predecessor this turn was invoked
     * against (`invocation.authoredAgainstVersionId`), re-read fresh through
     * the reviewed proposal-work model — never the chain's current head,
     * which may have moved since invocation, and never any other version in
     * the lineage. ⭐ Exact byte equality only; a member-authored predecessor
     * with identical wording, or a candidate that merely matches an older,
     * non-immediate version, is not this law's business.
     *
     * ⛔⛔ REFUSES THE WHOLE TURN, same as the scope law below — never
     * downgraded to `reply_only`, never repaired by keeping `reply` alone.
     */
    const noop = await detectNoopAdjustment({
      memberId, chainId: invocation.chainId,
      authoredAgainstVersionId: invocation.authoredAgainstVersionId,
      candidateReplacementText: admission.outcome.proposal.replacementText,
    });
    if (noop.isNoop) return { ok: false, reason: noop.reason, detail: noop.detail };

    /* ⭐ Founder 2026-12-17: the writer's OWN verbatim words are not MAIA rewriting them. Lifts only the two SIZE refusals;
       the paragraph-removal permission is decided first inside `judgeProposalScope` and stays exactly as it was. */
    const writersOwn = replacementIsWritersOwnWords(
      invocation.locusText, admission.outcome.proposal.replacementText, utterance);
    const judged = judgeProposalScope(
      invocation.locusText, admission.outcome.proposal.replacementText, scope);
    const verdict = !judged.ok && writersOwn
      && (judged.reason === 'scope_removes_too_much' || judged.reason === 'scope_removes_contiguous_passage')
      ? { ok: true as const, measure: judged.measure } : judged;
    if (!verdict.ok) {
      return {
        ok: false, reason: verdict.reason, detail: verdict.detail,
        scope: { measure: verdict.measure, wouldPassAtLatitude: verdict.wouldPassAtLatitude },
      };
    }

    /* 6c ⭐⭐ VOICE — whose words the replacement is in.
     *
     * ⛔ A SEPARATE QUESTION FROM SIZE, and the reason it is separate is that
     * a proposal can satisfy every size bound and still not be the writer's
     * book. Nine words for nine, in a vocabulary they have never used.
     *
     * ⭐ DISCLOSURE FIRST. Below the bound the count is carried forward and the
     * proposal stands — introducing a word is half of what editing is for.
     * Refusal is only for the case where *a bounded edit* and *a passage in
     * someone else's vocabulary* have stopped being the same thing.
     */
    const measure = measureVoiceIntrusion(
      assembly.authorSample, invocation.locusText,
      admission.outcome.proposal.replacementText);

    if (measure.unfamiliar.length > UNFAMILIAR_BOUND[scope.latitude] && !writersOwn) {
      return {
        ok: false, reason: 'voice_intrusion',
        detail: `This suggestion brings in ${measure.unfamiliar.length} words you haven't `
          + `used nearby — more than "${LATITUDE_BANDS[scope.latitude].label}" allows. `
          + 'Nothing was changed. Ask MAIA to work with your own words, or widen how much '
          + 'she may change.',
        voice: {
          note: voiceNote(measure) ?? '', unfamiliar: measure.unfamiliar,
          sampleWords: measure.sampleWords,
        },
      };
    }

    const note = voiceNote(measure);
    if (note) voice = { note, unfamiliar: measure.unfamiliar, sampleWords: measure.sampleWords };
  }

  /* 7 · persist, with the provenance of the answer that ACTUALLY came back */
  const persisted = await persistMaiaEditorialOutcome({
    keep: KeepWitness.fromDeclaration(input.sanctuary),
    memberId, invocation, outcome,
    ...(input.opening ? {} : { answersMemberTurnIndex: input.currentTurnIndex }),
    ...(input.relationshipId !== undefined
      ? { relationshipAdmission: input.opening
          ? {
              relationshipId: input.relationshipId,
              manuscriptLocusScope: assembly.locusScopeKind!,
              opening: { gesture: input.opening.gesture },
            }
          : {
              relationshipId: input.relationshipId,
              memberTurnIndex: input.currentTurnIndex,
              manuscriptLocusScope: assembly.locusScopeKind!,
            } }
      : {}),
    /* ⭐ ALL THREE FACTS, and `model` keeps its governed meaning:
       requested and SENT. ⛔ It is not redefined to mean "what answered" — that
       is `reportedModel`, and their relation is `modelAgreement`. */
    answerProvenance: {
      provider: structured.result.provenance.provider,
      model: structured.result.provenance.model,
      reportedModel,
      modelAgreement,
      latencyMs: structured.result.provenance.latencyMs,
      usage: structured.result.usage,
      runtime: 'ws-editorial-runtime-01/er-r4',
      ...(input.opening ? { opening: { gesture: input.opening.gesture } } : {}),
    },
  });
  if (!persisted.ok) return { ok: false, reason: persisted.reason, detail: persisted.detail };

  return { ok: true, invocation, request, persisted, voice };
}
