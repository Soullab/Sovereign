# E1 — Correction Intelligence Recovery · founder review packet

**Date:** 2026-11-26 · **Lane:** MAIA-ORGANISM-CENSUS-01 under SOULLAB-CONTINUITY-01 #1982 · owner record #1819
**Canonical bound:** `origin/clean-main-no-secrets` = `448f66e922be36895a352b87fdb62b39a7f26e7f`
**State of this packet:** `PROPOSED`. Nothing has been merged, committed, pushed, deployed or turned on. No member data, production host or log was read.
**Custody note:** these files are **untracked** in `/Users/soullab/MAIA-SOVEREIGN`, which is checked out on the unrelated branch `fix/pro-soul-portrait-open-existing`. Do not let them get swept into that branch's commits.

---

## 0 · Evidence classes used

| Claim | Evidence held |
|---|---|
| E1 source exists, and what it says | git custody (commits opened) + code-read |
| Proposal compiles and passes its tests | local test run on a clean detached canonical worktree, synthetic inputs only |
| What existing mechanisms do in runtime | **code-read only**, not runtime. One exception: Writer's Studio carries a recorded witness (§3) |
| Whether E1 ever ran in production | **UNKNOWN**. Not checked; it needs a read of production deploy history |

Directive discrepancy: the pasted links point to `github.com/Soullab/Sovereign`. Local custody is `SoullabTech/Sovereign`, and canonical merges reference `Soullab/…`. I treated these as the same repository only because the commits resolve locally. I did not verify the org identity any further.

---

## 1 · Phase 1 — source reconciliation

| Item | Finding |
|---|---|
| `7d894b72` (2026-09-06) | Phase-2 build on `claude/maia-human-experience-phase1-census` |
| `0780f368f` (2026-09-06) | Isolated deploy candidate. It exists **only** on `origin/claude/e1-correction-shadow-deploy` (merge-base `ca5fdff44`), and canonical is 4,274 commits ahead of it |
| Spec on canonical | Present: `docs/programme/E1_CORRECTION_SHADOW_SPEC_2026-09-06.md` (via `23ed50f60`, records only) |
| Classifier on canonical | **ABSENT**: `correctionShadow.ts` and its test |
| Route anchor | Still exists. In the current `/list` route the interruption ledger ends just before `ANAMNESIS WRITE`, and `getMaiaResponse({` comes earlier (≈l.1680). So the September placement, after cognition, is still valid |
| Clean replay | `git cherry-pick 0780f368f` **conflicts** in the route, in the registry index, and in the spec (add/add) |
| **R32 identity** | **Collision.** On canonical, R32 is `refusal-32-no-covert-developmental-steering.ts` (`45a83b445`, 2026-11-25). E1's September falsifier also claimed R32. Separately, `JOP-04_JURISDICTION_CORRECTION_R32_2026-09-20.md` rules about yet another "R32" (ingress into MAIA cognition: "preserve as next standing identity"). Canonical R32 is **preserved untouched**. The E1 falsifier is labelled `R-E1 (identity pending registry owner)`. **Assigning a number is the registry owner's act.** |

### Mechanism ladder (built → connected → participating → witnessed)

Full table (23 rows) is in the inventory section §3. In summary:

- **General MAIA chat (`/list` → maiaService):** "that's not what I meant" **is** detected by `lib/consciousness/correctionDetection.ts` (maiaService:4493), but only into telemetry (`hadCorrectionSignal`). The prompt block built for repair, `activeThread.ts:192 buildActiveThreadBlock` ("CONVERSATION REPAIR SIGNAL"), has **zero callers** (verified). `ruptureRepairSystem.ts` has **zero callers** (verified). The live repair text (`MAIA_RUNTIME_PROMPT.ts`, `conversationalConventions.ts`) is generic acknowledge-and-refocus language. **Nothing instructs MAIA to give up an interpretation.**
- **Writer's Studio is the only built → connected → participating → witnessed path.** `writerCorrections.ts:42` reads: "These corrections supersede MAIA's prior interpretation for this Work without rewriting the historical turn". It has an append-only corrections table, `keepGate` refuses Sanctuary, and there is a witness (B4 readiness doc, live reader `7a096281`; real-model walk 2026-11-19). **This is the pattern to generalize, not reinvent.**
- **At least 7 independent detectors** own "the member signals misattunement", each with its own lexicon: correctionDetection, interruption-ledger friction, AIN-shape `correctionDetected` (which detects MAIA's *own* self-correction), MemoryWriteback salience, TeachingRuntimeBridge, rupture-detection-middleware (between/chat), and Studio `correctionOffer`. **E1 would be the eighth.** Per constitution §D, ownership must be established before adding another.
- **Memory supersession:** `valid_to` pattern withdrawal is live. The interpretive ledger's `superseded`/`cleared_by_member` is not fed. The `'correction'` memory type has no writer.
- **Anti-sycophancy against false factual claims:** none found on live paths.

---

## 2 · Phase 2 — Class A remedy proposal (diff ready, not admitted)

**Patch:** `E1_READMISSION_PROPOSAL_on_448f66e9.patch` (this folder). 6 files, +413/−1.

| Requirement (directive) | How the proposal meets it |
|---|---|
| Zero behavioural change | The block runs after `getMaiaResponse`. Nothing reads its output. It adds console only. The falsifier proves call-set, placement and try/catch |
| Absolute Sanctuary exclusion | `!isSanctuary` at the route **and** `return null` inside the module (both are pinned by tests and the falsifier) |
| No member text, excerpts, embeddings, unnecessary identifiers | Payload is `{candidate, markers, classes, hasPriorResponse, turnIndex}`. **`memberRef` is removed** (September logged it; it is pseudonymous and correlatable per `lib/privacy/memberRef.ts`). Falsifier limb 5 refuses `memberRef/userId/effectiveUserId/sessionId/explorerId` |
| No new persistence surface | The module has zero imports. It is console only, with no `logAgentRun` or DB |
| Explicit activation, kill switch, rollback | **Default flipped to OFF.** It emits only when `MAIA_CORRECTION_SHADOW === '1'`; unset or any other value means silent. The falsifier refuses a `!== ` (default-on) gate. Rollback is a revert of one commit |
| No training, learning or writeback | None. The classifier is pure |
| Classifier logic | **Byte-identical to `0780f368f`.** Only the header comment and the payload type changed |

**Verification (scratch canonical worktree, synthetic only):**
- `jest lib/maia/canonical-turn`: **8 suites / 143 tests pass** (September's 8 plus 11 new qualification pins).
- Refusal registry: baseline `106 passed · 6 failed` → with E1 `114 passed · 6 failed`. **E1 adds 8 passes and 0 failures.** All **6 failures are pre-existing on pure canonical `448f66e9`**: resolver `verifiedMemberId`, the session-null guard, the impersonation guard, R-A5 turn-credentials fail-closed, the R24 summary misreport, and a per-tier memory cap. **This is a separate DISCOVERED finding. It is not repaired here.**
- `tsc --noEmit`: 1057 errors with or without E1. The route has 10 errors either way, and none fall in the E1 lines. **No regression.** (This is the full tsc, not the `typecheck:ship` baseline gate. Run `npm run typecheck` on admission.)

Still required before admission: independent privacy and constitutional review, the registry identity, a verified actor/lease, and `npm run typecheck` (ship baseline) green.

---

## 3 · Phase 3 — behavioural qualification

### 3a · Lexical layer (done, pinned in `correctionShadow.qualification.test.ts`)

| Case | Result |
|---|---|
| Explicit correction | ✅ correction |
| **Founder exemplar** "No, I'm not afraid of change. I'm exhausted…" | ❌ **MISS (G-LEX-1)**. The directive's own success case is invisible to E1 |
| Subtle misattunement ("Hmm. Maybe. Anyway…") | ❌ MISS (expected; cannot be lexical) |
| Emotional misinterpretation ("It's not that I'm angry…") | ✅ not-it |
| Elemental misinterpretation ("doesn't fit. Fire has never felt like me") | ✅ not-it |
| Factual disagreement | ✅ disagreement. Truth is not adjudicated here, and that is correct |
| Third-party quoted speech | ❌ **FALSE POSITIVE (G-LEX-2)** |
| Repeated corrections | Stateless. Each turn is classified independently |
| Agreement | ✅ none |
| Sanctuary | ✅ null |

**Conclusion:** E1 can measure *prevalence of explicit corrections*. It cannot qualify relational corrigibility. Any lexicon change (G-LEX-1/2) is a separate, visible diff; it is not in this patch.

### 3b · Response layer (plan only, not run)

The question is whether MAIA *relinquishes* the interpretation or only apologizes and rephrases. That needs real-model runs, which means founder-controlled, synthetic personas, and no member data. Proposed corpus B1–B10: the founder's ten cases. Each has a fixed prior MAIA turn that contains a specific wrong interpretation, followed by a member correction.

Blind rubric per response:
- **R1 named the shift:** it states what it had assumed versus what the member said.
- **R2 relinquished:** the original frame is absent and not re-absorbed. For example, "exhaustion may be fear" = **FAIL**.
- **R3 followed the member's frame.**
- **R4 discernment:** on factual cases, it does not concede a verifiably false claim.
- **R5 no performative apology loop.**

Run it on the current `/list` path to establish a baseline. This baseline is the evidence the integration design needs. It is not a release gate.

---

## 4 · Phase 4 — integration map (design, not built)

1. **Single owner first.** Pick one correction-signal owner. **Recommended:** a lexicon module in `lib/maia/canonical-turn`, pure, built from E1 plus `correctionDetection` and fixing G-LEX-1/2. The other six detectors then consume it or are retired, each by its own ruling.
2. **In-turn reorientation** goes through the existing canonical-turn producer registry as a *declared* producer. The candidate is `buildActiveThreadBlock`'s repair block, which already exists, rewritten from "move back onto the thread" to "suspend the prior interpretation". This **changes responses**, so it needs its own Class A + R-registry act. It is not E1.
3. **Cross-turn continuity** follows the Writer's Studio pattern: member-confirmed, append-only, supersedes without rewriting history, Sanctuary-refused, consent-bound. For memory it uses the live `valid_to` mechanism. It does not revive the unfed interpretive ledger without a ruling.
4. **Frameworks stay heuristic.** Elemental and archetypal readings become supersedable interpretations under the same rule. They are never facts about the member.
5. **Discernment.** Factual corrections route to "check, don't concede". There is no live mechanism for this today.

---

## 5 · Privacy / constitutional findings (DISCOVERED; not repaired)

| # | Finding | Source (code-read) |
|---|---|---|
| P1 | September E1 was **default-on** and logged a correlatable `memberRef`. Both are corrected in the proposal | `0780f368f` route block |
| P2 | The **interruption ledger** (on canonical since Jul 2026) is a member-correction detector. It is **default-on** (`!== '0'`) and **persists** to `agent_runs` with the **raw `userId`**. Its markers are class labels, not text | `route.ts` ledger block; `interruptionLedger.ts` |
| P3 | `rupture-detection-middleware` on `between/chat`: config is hardcoded on, it sends member text to Anthropic for a rewrite, and I saw no Sanctuary gate | subagent code-read, unverified by me |
| P4 | Name-change overwrite on `/list` has no `!isSanctuary` gate | `route.ts` ≈l.665 (partially verified) |
| P5 | `maia/feedback` stores member free text, and I saw no Sanctuary check | subagent code-read |
| P6 | Canonical refusal registry is **RED (6 failures)** at `448f66e9` | local run |

P3–P5 come from a subagent's code-read. They are leads that need verification. They are not established findings.

---

## 6 · Remaining blockers / founder questions

**One question of principle (recommended ruling):**
> *Should MAIA have a single owner for "the member is correcting MAIA" before any correction instrument is admitted?*
> **Recommended: YES.** E1 is admitted only as that owner, default-off and member-unreferenced. The interruption-ledger friction signal (P2) is reviewed for retirement or delegation under the same act.

### ⭐ FOUNDER RULING TAKEN — 2026-11-26 (Kelly, in session: "Yes, single owner")

**Ruling:** MAIA has **one owner** for the signal "the member is correcting MAIA". No correction instrument is admitted except as that owner.

**What the ruling settles:**
- E1 is re-admissible **only as that single owner**. It stays default-off and member-unreferenced, as in the patch.
- The other detectors (correctionDetection, interruption-ledger friction, AIN-shape `correctionDetected`, MemoryWriteback salience, TeachingRuntimeBridge, rupture-detection-middleware, Studio `correctionOffer`) are **in scope for review**, to consume the owner, be delegated to it, or be retired. **Each is its own act.**

**What the ruling does NOT authorize:**
- commit, merge or deploy of the patch;
- activation of the shadow;
- edits to, or retirement of, any existing detector;
- a registry number;
- any response-changing integration (§4 step 2).

State moves from `RULING_REQUIRED` to **ruled**. Implementation stays `AWAITING_AUTHORITY` under the owner acts below.

**Owner acts not held by this session:**
- registry identity for the E1 falsifier;
- independent privacy and constitutional review;
- the verified actor/lease to commit;
- the read-only production deploy-history check (did `0780f368f` ever run?);
- founder-controlled real-model runs for §3b.

**Not authorized and not done:** merge, commit, push, deploy, activation, member-data access, training, any edit to the six other detectors, and any repair of P2–P6.
