# JARVIS-SOVEREIGN-ACTION-SUBSTRATE-01 — CHARTER

**Opened:** 2026-12-16, founder act.
**Class:** Jarvis infrastructure lane. ⛔ **Explicitly scoped so it cannot alter MAIA cognition** — and §4 makes that scope structural rather than declared.
**Predecessor evidence:** `JARVIS-SOVEREIGN-ACTION-SUBSTRATE-01_MCP_CENSUS_2026-09-13.md` (census + founder ruling + re-landed quarantine).
**Evidence base:** `origin/clean-main-no-secrets` @ `bcbb0c8fc`, read 2026-12-16.
**First specimen:** GitHub, read-only.

> **MAIA relates. Jarvis coordinates.** MAIA may help a human see. Jarvis helps the organism know what is happening and act without losing custody. *These are not the same architecture, and this lane is not licensed to blur them.*

---

## 1. What this lane is

Giving intelligence that already exists **hands, jurisdiction, shared state, and receipts** — not more intelligence.

⛔ **What it is not:** an integration project, a connector rollout, an agent-autonomy programme, or a reason to widen what any model may do unattended. Autonomy and maturity are separate variables (`JARVIS-COLLABORATION-ARCHITECTURE-CENSUS-01` §3); this lane raises maturity and is permitted to leave autonomy exactly where it is.

## 2. ⭐ The premise, corrected before opening

The proposal this lane grew from listed ten components to build. **Most of them already exist — in two places that do not know about each other.** The lane's real work is reconciliation under one authority, not invention.

### Desktop already carries a work model

| Proposed component | What exists | Where |
|---|---|---|
| **Living Work Model** | W0.v2 lifecycle with frozen `TASK_SHAPES`, `WORK_CLASSES`, `EVIDENCE_CLASSES` (E0_TASK_TEXT … E4_SENSITIVE_OR_PRODUCTION), `POSTURES`, `DISCLOSURES` (`none` / `task_text_only` / `exact_bundle`) | `jarvis-desktop/src/canonical-work-unit-v2.js` |
| Work decomposition | O1 intent → O2 bounded DAG of planned work units; `INTENT_LEVELS` = `UNDERSTAND · PREPARE · CHANGE · RELEASE` | `jarvis-desktop/src/operator-work-graph.js` |
| **Effect / authority classes** | O0 classification: `ORCHESTRATION · CONSEQUENTIAL · AUTHORITY_EXPANSION · HUMAN_JUDGMENT · UNRESOLVED_EVIDENCE · STOP_CONDITION`; decisions `CONTINUE · NEEDS_OPERATOR_AUTHORITY · …` | `jarvis-desktop/src/operator-constitution.js` |
| Authority routing | `operator-authority-planner.js` · `operator-intent-contract.js` · `operator-capability-router.mjs` |
| Provenance | Dual identity never collapsed (artifact vs substrate); an implicit default root reports **DEGRADED**, never clean green | `jarvis-desktop/src/provenance.js` |

⭐ **`INTENT_LEVELS` is already the read/prepare/mutate/release axis the proposal asked to "define", and `operator-constitution.js` is already the Action Policy Engine.** Writing new ones would fork the law, not establish it.

### ⭐⭐ The platform already has the Action Receipt

`lib/disclosure/contextDisclosureReceipt.ts` + `database/migrations/20260909000001_context_disclosure_receipts.sql`, contract `docs/programme/FOCUS-DISCLOSURE-RECEIPT_CONTRACT_2026-09-09.md` (**RATIFIED**), **generalized before first application** by founder act 2026-09-09 around the question:

> ⭐⭐ *What context crossed into cognition for this encounter, and under what authority?*

It already carries `boundary · source_class · participation_basis · source_ref · scope_kind · authorized_by · gesture · policy_version · state`, and its module is explicitly **not observability and must not be made failure-tolerant**.

⭐ **`state IN ('attempted','crossed')` already encodes two of the four states the proposal said agents confuse** — *I attempted it* versus *the world actually changed*. The instrument exists; it has simply never been pointed outward.

⛔ **The one thing genuinely missing is direction.** Every constituted `boundary` value is an **inbound** crossing — `writers_studio.{focus · developmental_ask · review_discuss · editorial_turn · work_conversation} -> maia_cognition`: one source domain, one target, five times. An action layer needs **outbound** boundaries (`jarvis.action->github`), which the CHECK constraint presently forbids.

⚠️ **Superseded wording, kept rather than deleted:** this paragraph first read *"`boundary` admits exactly one value — `'writers_studio.focus->maia_cognition'`."* That was true of migration `20260909000001` alone; four further boundaries had since been constituted, which Unit 1 found by reading the live type and CHECKs (`…_U1_RECONCILIATION_2026-12-16.md` §4, §8). ⭐ The load-bearing claim — **no outward boundary exists** — is unaffected and was confirmed. The error is corrected here and named, because a charter that quietly fixes itself teaches nothing about how it was wrong.

> **The first unit of work is therefore to extend a ratified instrument to a new direction, not to invent an Action Receipt.**

### What is genuinely absent

- ⛔ **Shared programme state.** The 2026-09-05 census found programme state recoverable only *by a human reading prose*; that remains true. Desktop's work model is **local to one machine**, so it is a work model, not a *shared* one. This is the actual Living Work Model gap — not the schema, the **custody**.
- ⛔ **No durable ledger of completed deploys** (deploy-lane finding, 2026-09-07): `scripts/deploy-lock.sh` overwrites holder metadata on every acquisition and announces only to stderr.
- ⛔ **No permission propagation for Team Library.** `TEAM_LIBRARY_AUDIENCE` is admin-only and nothing outside the admin surface reads it (`JARVIS-GANESHA-EXECUTIVE-SUPPORT_CLAIM_VERIFICATION_2026-12-16` §3).

## 3. Law this lane inherits (not re-litigated here)

- **R33** — `refusal-33-external-member-context-admission.ts`: no externally acquired member-specific context may be **acquired for, attached to, or admitted into** MAIA cognition without an authorized acquisition/admission path. **ACQUISITION** and **ADMISSION** stay separate.
- **Disclosure receipt law** — *disclosure without accountability is not authorized; accountability without a disclosure must never pretend one occurred.*
- **ADR-010** — Personal Field is the universal base; Co-Lab is additive. Personal and shared do not merge.
- **Claim discipline** — Live / Designed / Vision, per `MARKETING_CLAIM_DISCIPLINE.md`.
- **Invariant 16** — authority moves upward only through authored experience.
- **Deep-Intelligence Gate** — sensory infrastructure may change freely; the mind may not be substituted. (⚠️ The December draft's "George distinguishes thinking aloud from a commitment" was that line crossed in prose; a TTS voice is not a faculty.)

## 4. ⛔ The containment this lane must make structural

The September ruling established that a scope clause cannot be satisfied by declaration: *dormancy is not sovereignty.* This lane is a **standing temptation to recreate the exact crossing it just quarantined** — a GitHub reader that feeds Jarvis is external context acquisition, and one convenience read would make it an MAIA ingress with no architectural decision required.

**Therefore, binding on every unit of this lane:**

1. ⛔ **No module of this lane may be imported by any cognition-assembly module.** R33's `COGNITION` list is the boundary; a violation is a visible diff and a red refusal.
2. ⛔ **No Jarvis action output may reach a member-facing MAIA turn**, by any path, in any unit, without a separate founder act that is not this charter.
3. ⛔ **Jarvis reads about work; it does not read about people.** Repository state, CI, branches, programme records — yes. Member-specific context — no, under any framing, including "it would help the brief."
4. ⭐ **Every consequential outward act carries a receipt, or does not happen.** Per §2, by extending the ratified instrument.

> *The lane that gives Jarvis hands is the lane most likely to hand MAIA something it must not hold.*

## 5. Sequence

Founder order, revised against §2:

| # | Unit | Status |
|---|---|---|
| 0 | **Census existing MCP/tools** | ✅ **COMPLETE** (2026-09-13) + quarantine re-landed 2026-12-16 |
| 1 | **Reconcile the two work models** — read Desktop's W0.v2 / O0–O2 and the platform's receipt law against each other; name one authority per concern. ⛔ Read-only; no new vocabulary | ✅ **COMPLETE** (2026-12-16) — `…_U1_RECONCILIATION_2026-12-16.md` |
| 2 | **Outward boundary class** on `context_disclosure_receipts` — a second `boundary` direction, `source_class`, and the missing act states | not opened |
| 3 | **Effect/authority classes** — adopt `operator-constitution.js`, do not re-declare | not opened |
| 4 | **Action Plan / Receipt** for outward acts | not opened |
| 5 | **Single-writer / lease semantics** — `scripts/deploy-lock.sh` is the precedent, including its append-only-ledger gap | not opened |
| 6 | ⭐ **One read-only GitHub adapter** (first specimen) | not opened |
| 7 | **Falsify it** | not opened |
| 8 | One **reversible** write adapter | not opened |
| 9 | Witness · internal deployment | not opened |

⛔ **Unit 1 does not open Unit 2.** Each unit opens on an explicit founder act. *Jarvis does not open a stage on a run it has not seen.*

## 6. First specimen — GitHub, read-only

**Why GitHub:** Jarvis already performs substantial work there, the failure modes are known, the actions are observable, history is preserved, rollback is comparatively tractable, and it attacks the programme-custody bottleneck directly.

⚠️ **A finding that sharpens the choice.** This session could not reach the GitHub API at all: the repository was **transferred** (`SoullabTech` → `Soullab`) and every call to the old name redirects to a numeric-ID path the proxy refuses; `add_repo` could not attach the new name. Consequences already observed, not hypothesised:

- Five GitHub artifacts cited by the December draft went **unverified**.
- ⛔ **A founder ruling silently reverted** — the September quarantine sat on a branch orphaned by the history rewrite, un-mergeable, for three months, while the census recording the problem landed.

> ⭐ **The first specimen's real justification is not convenience. It is that Soullab has already been harmed by having no machine-readable account of its own repository state** — and the harm took the specific form of *a decision that was made, recorded, and then quietly undone by maintenance.*

### Predeclared falsifiers (must all hold before Unit 6 is accepted)

| # | Obligation |
|---|---|
| **A1** | The adapter **cannot write** — no token with push scope reaches it; attempting a mutation fails structurally, not by policy text |
| **A2** | No cognition-assembly module imports it (**R33 green**) |
| **A3** | Every read it performs is attributable: what was read, when, under whose authority, against which SHA |
| **A4** | It distinguishes *not found* from *not permitted* from *not reachable* — ⭐ the distinction this very session needed and did not have |
| **A5** | A repository rename or transfer is **detected and reported**, never silently followed into a wrong answer |
| **A6** | It reports a stale or orphaned branch **as such**, with the merge-base fact — the condition that hid the reverted ruling |
| **A7** | Its output is advisory: it closes no thread, approves nothing, merges nothing |
| **A8** | With the API unreachable it returns a named **GAP**, never an inferred answer |

⭐ **A4, A5, A6 and A8 are drawn from this session's own failures**, not from a vendor's feature list. *An action layer earns its first adapter by surviving the failure that motivated it.*

## 7. ⛔ Explicitly NOT authorized by this charter

Composio or any hosted tool aggregator · Gmail · Calendar · Drive · Slack · any write adapter · any member-facing surface · any MCP server registration · un-quarantining `lib/mcp/**` · inverting the four default-on integration flags (**Q2, still open**) · re-baselining typecheck · touching `FOUNDER_MEMBER_IDS` · any Dream Team or teammate-facing executive assistance · any claim-state movement.

⚠️ **On aggregators, recorded for when it is considered:** if one is ever used it sits **behind** the Sovereign Action Gateway, never in front — a hosted MCP endpoint called directly bypasses SDK-level `beforeExecute`/`afterExecute` hooks. For most products that is a detail; here it is constitutional. ⛔ Not authorized, not evaluated.

## 8. Standing

**LANE OPENED · UNIT 1 NEXT · UNITS 2–9 NOT OPENED · NO ADAPTER BUILT · NO TOOL REGISTERED · NO WRITE AUTHORITY ANYWHERE · NO MEMBER SURFACE · NO DEPLOY · PRODUCTION UNREAD.**

⚠️ **Standing caveat on the predecessor:** the re-landed quarantine is **committed, not merged, and not deployed**. Production still runs the crossing until that patch is applied and shipped. ⛔ *This lane does not proceed past Unit 1 while its own predecessor's fix is unlanded* — the September lesson was precisely that a ruling recorded is not a ruling in force.

### Open questions carried in

- **Q2** — Do the four `!== 'false'` default-on MCP integrations become explicit opt-in? (R33 emits a standing NOTE so it cannot go quiet.)
- **Q4 (new)** — Where does shared programme state live: extend Desktop's W0.v2 into a shared substrate, or build platform-side and treat Desktop as a client? ⛔ **Not decided here; it is Unit 1's output, not its premise.**
- **Q5 (new)** — Does the deploy lane get the append-only acquisition ledger this incident argued for? Still not authorized.

> *Giving the intelligence hands is the easy half. The hard half is that every hand must leave a receipt, and no hand may reach into the mind.*
