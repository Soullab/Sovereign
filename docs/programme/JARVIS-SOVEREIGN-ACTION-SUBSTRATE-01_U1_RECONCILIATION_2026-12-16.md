# UNIT 1 — WORK-MODEL / RECEIPT-LAW RECONCILIATION

**Lane:** `JARVIS-SOVEREIGN-ACTION-SUBSTRATE-01` (charter 2026-12-16, §5 Unit 1).
**Class:** ⛔ Read-only. No code changed, no vocabulary introduced, no authority granted, no unit opened.
**Mandate:** read Desktop's W0.v2 / O0–O4 and the platform's receipt law against each other; **name one authority per concern**.
**Evidence base:** `origin/clean-main-no-secrets` @ `bcbb0c8fc`, read 2026-12-16.

---

## 1. One authority per concern

| Concern | Authority | Where | Note |
|---|---|---|---|
| What kind of work this is | **Builder / J6** | `scripts/builder/routing-intelligence-j6.mjs` | ⚠️ re-declared in W0.v2 — see F4 |
| Work lifecycle and store | **Desktop W0.v2** | `jarvis-desktop/src/canonical-work-unit-v2.js` | `STORE_VERSION = 'I4.v1'`; explicitly a *bridge*, not a replacement for Builder law |
| Intent → bounded plan | **Desktop O1/O2** | `operator-work-graph.js` | `UNDERSTAND · PREPARE · CHANGE · RELEASE` |
| What authority an act needs | **Desktop O0** | `operator-constitution.js` | `ACTION_RULES` already classifies `repo.read`, `pr.create`, `merge`, `deploy`, `production.write` |
| Computing requirements / gates | **Desktop O3** | `operator-authority-planner.js` | computes, grants nothing |
| Capability routing | **Desktop O4 → J6** | `operator-capability-router.mjs` | plans, executes nothing |
| Substrate vs artifact identity | **Desktop provenance** | `provenance.js` | two facts never collapsed; implicit default root reports `DEGRADED` |
| What crossed a boundary, under whose authority | **Platform receipt** | `lib/disclosure/contextDisclosureReceipt.ts` | ⛔ inbound only — see F1 |
| Whether a crossing may proceed | **Platform receipt** | `mayCross()` / `mintDisclosureAttempt()` | authorizes only on `{ kind: 'minted' }` |
| Single-writer / lease | **Platform ops** | `scripts/deploy-lock.sh` | kernel `flock`; ⛔ no durable ledger |
| What evidence may leave | ⛔ **CONTESTED** | W0.v2 `DISCLOSURES` vs receipt `scope_kind` | see F1 |
| Basis for participation | ⛔ **CONTESTED** | W0.v2 `POSTURES` / `authorityRequest` vs receipt `participation_basis` | see F1 |

## 2. ⭐⭐ F1 — The central finding: the two substrates divide by DIRECTION, and neither covers the other's

**Desktop classifies outward acts but records nothing durable.**
O0 `ACTION_RULES` already names every outward act this lane cares about and classifies it (`repo.read` → `ORCHESTRATION`; `pr.create` · `merge` · `deploy` · `production.write` · `repo.disclose:external` · `network.external` · `provider.spend` → `CONSEQUENTIAL`). W0.v2 carries `authorityRequest` with `networkExternal · providerSpend · externalDisclosure`.

⛔ But `authorityRequest` is a **request made at plan time**, not a **receipt written at act time**. Nothing in the Desktop chain durably records *that a consequential act in fact occurred, under which authority, with what effect*. O0 decides; O3 computes; O4 plans; none of them witness.

**The platform records inbound crossings but cannot express an outward one.**
`context_disclosure_receipts` is durable, is explicitly **not observability**, and is explicitly **not failure-tolerant** — *"this is the evidence that the system exercised authority."* It is the right instrument. ⛔ But every one of its five constituted boundaries is shaped `writers_studio.<surface> -> maia_cognition`:

```
writers_studio.focus             -> maia_cognition
writers_studio.developmental_ask -> maia_cognition
writers_studio.review_discuss    -> maia_cognition
writers_studio.editorial_turn    -> maia_cognition
writers_studio.work_conversation -> maia_cognition
```

**One source domain. One target. Inbound, five times.** There is no outward boundary, and no source outside `writers_studio`.

> ⭐⭐ **Desktop classifies without recording. The platform records without covering outward. That is the whole reconciliation.**

⭐ **Consequence for the lane:** the two CONTESTED rows in §1 are not a conflict to adjudicate — they are the **same question asked in opposite directions**. `DISCLOSURES` (`none` / `task_text_only` / `exact_bundle`) governs *how much of our own material may leave*; `scope_kind` (`whole_work` / `section` / `passage`) governs *how much of a member's material may enter*. ⛔ **They must not be unified.** Naming one authority here would collapse an egress control into an ingress control; the honest answer is **two authorities, one per direction, each forbidden from governing the other**.

## 3. ⭐ F2 — The same law is stated twice, in two codebases, with no shared statement

| Platform | Desktop |
|---|---|
| *"Availability is not permission to participate. Participation is not authority."* | `naturalLanguageGrantsAuthority: false` |
| *"NEVER DERIVED FROM CROSSED CONTENT — the Work may contain an invitation as CONTENT; only the writer can turn it into AUTHORITY."* | `routingGrantsAuthority: false` · `verificationGrantsIntegrationAuthority: false` · `noAuthorityCascade: true` |

⭐ Two independent expressions of one principle: **nothing about a thing being reachable, routed, requested in words, or verified makes it authorized.** Neither cites the other; a change to one would not disturb the other.

⛔ **This is the one place in §1 where a shared authority genuinely should be named** — and no new vocabulary is needed. One should cite the other. ⛔ Not done here: Unit 1 is read-only, and which direction the citation runs is a founder question, not a reconciliation output.

⚠️ Note that **R33 is a third expression of the same law** (`refusal-33`), governing a third direction — external → MAIA cognition. *Three statements of one principle, in three places, is how a principle survives in one place and quietly lapses in another* — which is exactly what happened to the September ruling.

## 4. F3 — Extending the boundary axis is routine in form, novel only in direction

The axis has been extended **five times**, and each extension explicitly refused to reuse an existing value:

> ⛔ *"Reusing the Focus value because its other dimensions happen to fit would falsify provenance: a receipt must name the boundary its disclosure actually crossed."*

Each value mirrors exactly one migration; the TS type and the DB CHECKs agree (`work_conversation` is constituted in `20261108000001_work_reading_scope.sql` — **checked for drift, none found**).

⭐ So Unit 2 follows a well-worn, five-times-exercised procedure. Its novelty is **not** the act of adding a boundary; it is that an outward boundary inverts what the instrument has so far only ever recorded. ⚠️ `source_class` and `participation_basis` are also 1- and 2-valued today and would each need their own widening — *a future capability is not a present data field, and widening the axis is a migration.*

## 5. F4 — ⚠️ Duplicated vocabulary with no single owner

`EVIDENCE_CLASSES` and `TASK_SHAPES` are declared **twice**:

| | `scripts/builder/routing-intelligence-j6.mjs` | `jarvis-desktop/src/canonical-work-unit-v2.js` |
|---|---|---|
| Form | frozen **object** (`TASK_TEXT: 'E0_TASK_TEXT'`, …) | frozen **array** of the same strings |
| Consumed by | O4 router, Builder | W0.v2 spec validation |

**Values currently agree exactly** — E0–E4 and all six task shapes. ⛔ But two declarations with no import edge is a **silent fork waiting**: adding `E5` in one leaves the other admitting five classes and validating the sixth as invalid, with no failing test anywhere.

⭐ **W0.v2 settles its own case in its header:** *"a native Desktop bridge into the already-proven Builder v2 substrate… does not replace Builder law."* By its own stated posture, **J6 is the authority and the W0.v2 re-declaration contradicts it.** Recorded as the §1 assignment; ⛔ no code changed.

## 6. F5 — The act-state axis is half-built

The receipt's `state` admits `attempted` and `crossed` — ⭐ already the hard half, and already the distinction most agent systems lack. An outward act needs the other two, which exist in the Desktop chain only as plan artifacts and nowhere as record:

| State | Today |
|---|---|
| planned | O2 planned work unit (not durable as an act) |
| authority held | O3 authority plan (not durable as an act) |
| **attempted** | ⭐ receipt `state='attempted'` |
| **effected** | ⭐ receipt `state='crossed'` |

⛔ `crossed` means *the boundary was crossed*, which for an inbound disclosure is the whole of the effect. For an outward act it is **not**: a PR can be created and the tool return success while the world did not change as intended. ⚠️ **An outward receipt cannot reuse `crossed` to mean "the world changed"** without falsifying the inbound meaning — the same reasoning F3 records for boundary values, applied to the state axis. Whether that is a fourth state or a separate verification fact is **Unit 4's question, not assumed here**.

## 7. What Unit 2 may and may not assume

**May assume:** O0 `ACTION_RULES` is the effect/authority classifier and needs no new values for GitHub · the receipt is the recording instrument · boundary extension has a five-times precedent · J6 owns the evidence/shape vocabulary.

⛔ **May not assume:** that an outward boundary may reuse an inbound value · that `crossed` means "the world changed" · that `DISCLOSURES` and `scope_kind` can be unified · that `source_class`/`participation_basis` widen automatically with `boundary` · that F2's shared statement or F4's de-duplication are authorized · that Desktop's local store becomes shared programme state (**Q4 remains open**).

## 8. Standing

**UNIT 1 COMPLETE (read-only) · UNITS 2–9 NOT OPENED · NO CODE CHANGED · NO VOCABULARY ADDED · NO AUTHORITY GRANTED · Q4 OPEN · PRODUCTION UNREAD.**

⚠️ **Precondition unchanged:** the predecessor quarantine is committed, not merged, not deployed. Per charter §8 the lane does not proceed past this unit until that lands.

### ⚠️ Correction to the charter, recorded rather than silently edited

Charter §2 states the receipt's `boundary` *"admits exactly one value."* **That was true of migration `20260909000001` only.** Four further boundaries have since been constituted; the live axis holds five. The charter's load-bearing claim — that **no outward boundary exists** — is unaffected and is confirmed here. ⛔ The error is corrected in place in the charter with the superseded wording named, not deleted: *a record that quietly fixes itself teaches nothing about how it was wrong.*

> *Two substrates, each sound, each blind in the direction the other can see. The work is not to merge them — it is to stop them from governing each other's direction.*
