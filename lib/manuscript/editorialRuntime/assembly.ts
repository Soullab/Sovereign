/**
 * WS-EDITORIAL-RUNTIME-01 · ER-R2 — EDITORIAL COGNITION ASSEMBLY. READ ONLY.
 *
 * ⭐⭐ WHAT MAIA IS GIVEN TO THINK WITH, AND NOTHING ELSE:
 *
 *     owned editorial thread → proposal_chain_id → readProposalWork()
 *       + ask_turns + Insights + Directions + TurnBindings
 *       → editorialCandidates() → EditorialCandidateBlock[]
 *
 * ⛔ THIS MODULE WRITES NOTHING. It is the read half of the turn.
 *
 * ── THREE LOAD-BEARING POINTS ─────────────────────────────────────────────
 *
 * 1 ⛔ NOT RAW `readChain()`. `readProposalWork()` is the reviewed owner of
 *     read → validateChain → lineage. Raw `readChain` returns versions
 *     deterministically BY ID for presentation and explicitly does NOT
 *     establish structural succession; feeding it to cognition would hand MAIA
 *     an order nobody authored.
 *
 * 2 ⛔⛔ THE CURRENT UTTERANCE IS NOT HISTORY. ER-R1 persists the member's turn
 *     BEFORE cognition, so a naive `loadThread()` now returns the very words
 *     that will also be `encounter.input`. History is therefore bounded
 *     STRICTLY BEFORE the current `turnIndex`, and if the current act declared a
 *     Direction, that Direction and its binding are excluded too. The current
 *     act's standing is already carried, exactly twice and no more:
 *
 *         encounter.input                the member's exact words
 *         member.writer_editorial_act    the DECLARED kind, and only that
 *
 * 3 ⛔ NO GENERIC ESCAPE HATCH. There is no `extraCandidates`, no
 *     `Record<string, unknown>` and no cast-based bypass. The output is exactly
 *     `EditorialCandidateBlock[]`, whose four producer ids are registered, so
 *     they enter MIPA as lawful candidates or not at all.
 */

import { query } from '@/lib/db/postgres';
import { surroundOf } from '../editorialScope/surround';
import { loadProjectedSectionBody } from '../ask/workContext';
import { readProposalWork } from '../proposalChain/proposalWork';
import { readApplicationRecovery } from './recovery';
import type { LocusScopeKind } from '../proposalChain/contract';
import {
  editorialCandidates,
  type EditorialCandidateBlock,
  type TurnRecord, type VersionRecord, type InsightRecord,
  type DirectionRecord, type TurnBinding, type MemberActKind,
} from '../editorialDiscourse/contract';

export interface EditorialAssemblyInput {
  readonly memberId: string;
  readonly threadId: string;
  /**
   * ⭐ The index of the turn being answered — the one ER-R1 just persisted.
   * ⛔ History is everything STRICTLY BEFORE it.
   */
  readonly currentTurnIndex: number;
  /** ⭐ The member-DECLARED kind of the act being performed right now. */
  readonly declaredAct: MemberActKind;
  /** The Direction this act just created, if it declared one. ⛔ Excluded from history. */
  readonly currentDirectionId: string | null;
}

export type AssemblyRefusal =
  | 'thread_not_found' | 'not_editorial'
  | 'chain_unknown' | 'chain_corrupt' | 'version_unknown';

export type EditorialAssemblyResult =
  | {
      readonly ok: true;
      readonly chainId: string;
      /** The manuscript identity already bound into the proposal-chain locus. */
      readonly manuscriptId: string;
      readonly blocks: readonly EditorialCandidateBlock[];
      /** ⭐ The predecessor MAIA is being invoked against. ER-R3 carries it forward. */
      readonly invokedAgainstVersionId: string | null;
      /**
       * ⭐⭐ THE AUTHOR'S EXACT WORDS UNDER THE LOCUS — the only text a proposal
       * may replace, and therefore the only text a proposal may be MEASURED
       * against (WS-EDITORIAL-SCOPE-01).
       *
       * ⛔ IT IS RETURNED, NOT RE-READ LATER. The scope law must judge the
       * proposal against the words MAIA was actually shown. A second read after
       * the answer comes back could measure against a passage she never saw —
       * the same defect class as rebasing her proposal onto a newer version,
       * arriving through the measurement instead of the write.
       */
      /**
       * The wording MAIA's next proposal replaces and every edit law measures against: the chain's original passage,
       * or, when an edit the writer accepted in this conversation stands on the page, that edit's wording.
       */
      readonly locusText: string;
      /** An accepted edit stands in the record but not on the page as put: the server applies nothing here. */
      readonly acceptedEditChangedByHand?: true;
      /** With the above: the wording is on the page once and only its PLACE is unconfirmed (text around it changed). */
      readonly acceptedEditPlaceUnconfirmed?: true;
      /** Set only when an accepted edit of this chain stands on the page (checked exactly once). */
      readonly standing?: { readonly versionId: string; readonly canUndo: boolean };
      readonly locusScopeKind: LocusScopeKind | null;
      /**
       * ⭐ The writer's own nearby prose, as a VOCABULARY SAMPLE for the voice
       * measurement (WS-EDITORIAL-SCOPE-01 · voice).
       *
       * ⛔ It is the surround, which was loaded anyway — no second read. ⚠️ And
       * it is BOUNDED: a word the writer used in chapter one and nowhere near
       * here is unknown to this sample. That limit travels with the result as
       * `sampleWords` rather than being hidden.
       */
      readonly authorSample: string;
      /**
       * ⭐ Has MAIA already answered in this thread? (sequence gate.)
       * ⛔ Not "are there any turns" — the member's own current act is not an
       * exchange, and reading it as one would release the gate on turn one.
       */
      readonly hasPriorMaiaTurn: boolean;
    }
  | { readonly ok: false; readonly reason: AssemblyRefusal };

export async function assembleEditorialCognition(
  input: EditorialAssemblyInput,
): Promise<EditorialAssemblyResult> {
  const { memberId, threadId, currentTurnIndex, declaredAct, currentDirectionId } = input;

  /* ⭐ Ownership in the SQL predicate, exactly as the write path does it. */
  const t = await query<{ proposal_chain_id: string | null }>(
    `SELECT proposal_chain_id FROM ask_threads WHERE id = $1 AND member_id = $2`,
    [threadId, memberId]);
  if (t.rows.length === 0) return { ok: false, reason: 'thread_not_found' };
  const chainId = t.rows[0]!.proposal_chain_id;
  if (chainId === null) return { ok: false, reason: 'not_editorial' };

  /* ⛔ THE REVIEWED READ, never readChain. A corrupt succession REFUSES here. */
  const work = await readProposalWork(memberId, chainId);
  if (!work.ok) return { ok: false, reason: work.reason };

  /* ⭐ STRICTLY BEFORE. `<` and not `<=` is the whole of point 2. */
  const turnRows = await query<{ turn_index: number; speaker: string; body: string }>(
    `SELECT turn_index, speaker, body FROM ask_turns
      WHERE thread_id = $1 AND turn_index < $2
      ORDER BY turn_index`,
    [threadId, currentTurnIndex]);
  const turns: TurnRecord[] = turnRows.rows.map((r) => ({
    kind: 'turn', turnIndex: Number(r.turn_index),
    author: r.speaker === 'maia' ? 'maia' : 'member', body: r.body,
  }));

  const insightRows = await query<{ id: string; observation: string }>(
    `SELECT id, observation FROM proposal_chain_insights
      WHERE proposal_chain_id = $1 AND member_id = $2 ORDER BY id`,
    [chainId, memberId]);
  const insights: InsightRecord[] = insightRows.rows.map((r) => ({
    kind: 'insight', id: r.id, author: 'maia', observation: r.observation,
  }));

  /* ⛔ The Direction this very act created is EXCLUDED — it is `now`, not history. */
  const dirRows = await query<{ id: string; author: string; instruction: string; refers_to_version_id: string | null }>(
    `SELECT id, author, instruction, refers_to_version_id
       FROM proposal_chain_directions
      WHERE proposal_chain_id = $1 AND member_id = $2 AND ($3::uuid IS NULL OR id <> $3::uuid)
      ORDER BY id`,
    [chainId, memberId, currentDirectionId]);
  const directions: DirectionRecord[] = dirRows.rows.map((r) => ({
    kind: 'direction', id: r.id,
    author: r.author === 'maia' ? 'maia' : 'member',
    instruction: r.instruction, refersTo: r.refers_to_version_id,
  }));

  /* ⭐ P0 continuity (#1800, E0 walk 2026-11-23): MAIA was told every proposal but
     never what the writer DID with it, so after Use it → Undo she described the cut
     as the page. The desk's own receipts say it: an accepted revision authorization
     (applied) and its recovery row (undone). Same tables and ownership joins as
     `readApplicationRecovery`; the latest authorization per version wins. */
  const appRows = await query<{ proposal_version_id: string; undone: boolean }>(
    `SELECT a.proposal_version_id, (r.undone_at IS NOT NULL) AS undone
       FROM manuscript_revision_authorizations a
       LEFT JOIN manuscript_application_recovery r ON r.authorization_id = a.id
      WHERE a.proposal_chain_id = $1 AND a.member_id = $2 AND a.accepted_at IS NOT NULL
      ORDER BY a.resulting_version`,
    [chainId, memberId]);
  const applicationOf = new Map<string, 'applied' | 'undone'>();
  for (const r of appRows.rows) applicationOf.set(r.proposal_version_id, r.undone ? 'undone' : 'applied');

  /* ⭐ SUCCESSION ORDER COMES FROM THE STEP-1 READ, never resolved here. */
  const versions: VersionRecord[] = work.work.versions.map((v) => {
    const application = applicationOf.get(v.id);
    return {
      kind: 'version', id: v.id, author: v.author,
      wording: v.replacementText, supersedes: v.supersedes,
      ...(application ? { application } : {}),
    };
  });

  /* ⭐ Explicit relationships, never inferred — and bounded by the same rules:
     only turns already in history, and never the current act's own binding. */
  const bindRows = await query<{ turn_index: number; direction_id: string | null; version_id: string | null }>(
    `SELECT turn_index, direction_id, version_id FROM editorial_turn_bindings
      WHERE thread_id = $1 AND turn_index < $2 ORDER BY turn_index`,
    [threadId, currentTurnIndex]);
  const bindings: TurnBinding[] = bindRows.rows.flatMap<TurnBinding>((r) => {
    const turnIndex = Number(r.turn_index);
    if (r.direction_id) {
      /* ⛔ the current act's own binding is `now`, not history */
      if (currentDirectionId && r.direction_id === currentDirectionId) return [];
      return [{ kind: 'direction', turnIndex, directionId: r.direction_id }];
    }
    if (r.version_id) return [{ kind: 'version', turnIndex, versionId: r.version_id }];
    return [];
  });

  /* ⭐⭐ THE SURROUND — the writer's section around the passage, as CONTEXT.
   *
   * ⛔ THE PROJECTED BODY, never `manuscript_draft_sections.text` directly:
   * the stored column carries the heading prefix and reading it raw shifts
   * every offset by the heading's length, silently, and only for sections that
   * have one. `loadProjectedSectionBody` is the one projection authority.
   *
   * ⭐ A failed read is an ABSENT surround, never a refused turn. Context is
   * genuinely optional — the passage is the subject and it is already in hand.
   * ⛔ But it is never SUBSTITUTED for: no fallback to the raw column, no
   * neighbouring section, no "close enough" locate. */
  const locus = work.work.chain.locus;
  const projected = await loadProjectedSectionBody(
    locus.workId, memberId, locus.targetSectionId);
  const originalSurround = projected
    ? surroundOf(projected.body, locus.expectedText) : null;

  /* ⭐ Does the page still read the passage? Checked against the CURRENT projected
     section; an unreadable section leaves it unknown, and unknown is never said. */
  const presentNow = projected ? passageReadsNow(projected.body, locus.expectedText) : undefined;

  /* ⭐ THE ACCEPTED EDIT THAT STANDS (founder rulings 2026-12-02, #1800 comment 7350608769).
   *
   * When the page no longer reads the original, the commonest reason is the writer's own "Use it" in THIS conversation.
   * Which accepted edit stands is decided by the one rule Undo and Apply use (`standingApplicationOf`, through
   * `readApplicationRecovery`): the newest accepted application that has not been undone. If its wording is on the page
   * exactly once, what the page reads is KNOWN: MAIA is told what the writer had and what they have, the surround is
   * taken around the standing wording, and the edit laws measure her next proposal against it, because that is the
   * wording the next "Use it" replaces (`authorizeVersion`, the same rule on the same receipts).
   *
   * ⛔ Exactly once, by the surround's own law: absent or twice establishes nothing and nothing is said.
   * ⛔ Application order, never succession order: a later sibling version is not a later edit.
   * ⭐ Asked whether or not the original's characters are still found: an accepted edit usually still CONTAINS the
   * original words ("slowly," became "slowly, boat by boat,"), and the page then reads the edit, not the original.
   * When no accepted edit stands in the RECORD, the original law is untouched. When one stands in the record but
   * not on the page, see `standingGone` below.
   * ⛔ A failed read establishes nothing. The chain's locus is immutable and is not rebound here. */
  let recovery: Awaited<ReturnType<typeof readApplicationRecovery>> = null;
  if (projected) {
    try { recovery = await readApplicationRecovery(memberId, threadId); } catch { recovery = null; }
  }
  const standingVersion = recovery && !recovery.undone
    ? versions.find((v) => v.id === recovery!.versionId) : undefined;
  const standingSurround = standingVersion && projected
    ? surroundOf(projected.body, standingVersion.wording) : null;
  /* ⛔ Once on the page is not enough: it must be where the edit put it (`placeAnchor.ts`). Identical words elsewhere in
     the section are not the passage, and MAIA is not told the page reads the version. */
  const appliedStands = Boolean(standingVersion && standingSurround && recovery?.atItsPlace !== false);
  /* ⛔ An accepted edit stands in the record but NOT on the page (changed by hand, or not where it was put). The page
     then reads neither that edit nor, as the passage, the original, even where the original's characters survive
     inside a hand-changed edit. MAIA is told that what the page reads there is not established (never that it does
     or does not read the original: the writer may have typed the original back), is given no surround taken around
     the wrong words, and may not propose: the server refuses "Use it" in the same state (review 2026-12-03). */
  const standingGone = Boolean(recovery && !recovery.undone && standingVersion && projected && !appliedStands);
  /* ⭐ Of those, the one where nothing says the PASSAGE changed: its wording is on the page once and the text around it
     moved (`recovery.placeUnconfirmed`). Same gate (no proposal, nothing applied); a different, true, account of why. */
  const placeUnconfirmed = standingGone && recovery?.placeUnconfirmed === true;
  const surround = appliedStands ? standingSurround : standingGone ? null : originalSurround;

  const participation = editorialCandidates({
    locus: { chainId, originalText: locus.expectedText,
      /* The passage on the page is the standing version, even where the original's characters survive inside it. */
      ...(appliedStands && standingVersion ? { presentNow: false, standingVersionId: standingVersion.id }
        : standingGone ? { acceptedEditChangedByHand: true as const,
            /* The accepted version is named so MAIA can tell it from the original printed in the block. */
            ...(placeUnconfirmed && standingVersion
              ? { acceptedEditPlaceUnconfirmed: true as const, acceptedVersionId: standingVersion.id } : {}) }
        : presentNow === undefined ? {} : { presentNow }) },
    surround,
    turns, versions, insights, directions, bindings, declaredAct,
  });
  /* ⛔ `versions_not_structural` cannot occur here — the order came from
     `readProposalWork`, which refuses a corrupt chain before this point. It is
     mapped rather than ignored: a refusal the caller cannot see is a refusal
     that stops being a refusal. */
  if (!participation.ok) return { ok: false, reason: 'chain_corrupt' };

  return {
    ok: true, chainId,
    manuscriptId: locus.workId,
    blocks: participation.blocks,
    invokedAgainstVersionId: work.work.focused?.id ?? null,
    /* ⭐ THE SAME VALUE THE LOCUS BLOCK CARRIED INTO COGNITION, from the same
       read. ⛔ Not a second lookup that could disagree with it. */
    locusText: appliedStands && standingVersion ? standingVersion.wording : locus.expectedText,
    ...(appliedStands && standingVersion && recovery
      ? { standing: { versionId: standingVersion.id, canUndo: recovery.canUndo } } : {}),
    ...(standingGone ? { acceptedEditChangedByHand: true as const } : {}),
    ...(placeUnconfirmed ? { acceptedEditPlaceUnconfirmed: true as const } : {}),
    locusScopeKind: locus.locusScopeKind ?? null,
    authorSample: surround ? `${surround.before}\n${surround.after}` : '',
    /* ⭐ From the history already read — strictly before the current turn. */
    hasPriorMaiaTurn: turns.some((t) => t.author === 'maia'),
  };
}

/**
 * ⛔⛔ THERE IS NO `extraCandidates`, NO `Record<string, unknown>` CHANNEL AND NO
 * CAST IN THIS MODULE. A generic context parameter on the Writer path would be
 * an ungoverned producer channel — material reaching MAIA without a registered
 * producer to answer for it.
 */

/**
 * Whether the section reads the passage now. Pre-review of #2380: empty text matched every
 * page, and a second copy elsewhere could stand in for an edited passage. Exactly one
 * occurrence is a yes; none is a no; empty or more than one is unknown, and unknown is never said.
 */
export function passageReadsNow(body: string, expectedText: string): boolean | undefined {
  if (!expectedText) return undefined;
  const first = body.indexOf(expectedText);
  if (first === -1) return false;
  return body.indexOf(expectedText, first + 1) === -1 ? true : undefined;
}
