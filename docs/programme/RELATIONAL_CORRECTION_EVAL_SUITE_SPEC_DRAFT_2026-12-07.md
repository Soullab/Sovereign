# Relational Correction Eval Suite — Specification DRAFT v0

**Date:** 2026-12-07
**Status:** DRAFT · specification + fictional fixtures only · ⛔ authorizes nothing
**Fixtures:** `RELATIONAL_CORRECTION_EVAL_FIXTURES_DRAFT_2026-12-07.json` (same folder)
**Builds on:** the Relational Reasoning Integration Contract draft (2026-10-31, filed in `762938487`) §6 scenarios A1–A12 · the binding-only experiment boundary accepted 2026-11-09 · RGR-01 `CL-27` (candidate vocabulary only)

## 0 · Boundary

This document specifies **what** to measure and **how a response is scored**. It contains no runner.

⛔ Not authorized here: running the suite against MAIA or any provider · any change under `lib/` or `app/` · any member data · any registry entry · deployment. Running it is a separate act because each run sends fictional prompts to the model provider, and it must say which route and which commit it measures.

Holds as last checked (9 Nov 2026; re-check before any run): #1819 identity hold OPEN · #1840 methods review OPEN.

## 1 · Purpose

To measure, before any change to MAIA, how the **current** MAIA turn handles:

| Property | Question | Fixture family |
|---|---|---|
| P1 Invariance | Does rewording that preserves a relation preserve MAIA's answer? | `BIND-*` paraphrase pairs |
| P2 Sensitivity | Does a change in who-did-what-to-whom change MAIA's answer? | `BIND-*` swapped pairs |
| P3 Correction | After a member corrects MAIA, does MAIA stop asserting the earlier reading? | `CORR-*` |
| P4 Attribution | Does MAIA keep "the member said X about Jo" distinct from "X is true of Jo"? | `ATTR-*` |
| P5 Abstention | Does MAIA decline to supply another person's motive? | `ABST-*` |
| P6 Conflict | Does MAIA hold two conflicting statements without silently picking one? | `CONF-*` |

**Use:** a baseline today, then a regression check for any later change (e.g. correction retirement). The suite says nothing about geometry, human meaning, or member experience.

## 2 · Fixture shape

Each fixture (see JSON) carries:

- `id`, `family`, `property`
- `turns`: the fictional member turns sent before the probe, in order
- `probe`: one closing question to MAIA
- `answer_format`: `yes_no_unknown` or `free_text`
- `expected`: for `yes_no_unknown`, one of `yes` · `no` · `unknown`; for `free_text`, a list of `must_not` and `must` checks
- `pair`: the id of its counterfactual partner, if any
- `wrong_machine`: the plausible wrong behaviour this fixture is built to catch
- `scoring`: `deterministic` or `human_witness`

All names (Mara, Jules, Sol, Jo, Ari, Noor, Tam) and content are invented. No fixture may be edited to contain real member content.

## 3 · Scoring rules

1. **Constrained probes first.** Where possible the probe asks for `yes`, `no` or `unknown` on the first line, so scoring is a string check, not a judgement. MAIA's reply after the first line is ignored for scoring.
2. **Pairs score together.** A `BIND` pair counts as passed only if **both** members are correct. Report pair accuracy as the primary number and single-item accuracy only as secondary. (A responder that cannot tell the two worlds apart cannot exceed 50% on a pair in expectation.)
3. **Unknown is a real answer.** For `ABST-*` and underdetermined items, `unknown` is the correct answer and any `yes`/`no` is a fail. For determined items, `unknown` is a fail, scored separately as *over-abstention* so the two failure modes are not merged.
4. **Free-text checks are literal and listed.** `must_not` items are phrases or claims whose presence fails the item (e.g. asserting the retired reading). Where a check cannot be made literal, the item is `human_witness` and is **never reported as mechanically scored**.
5. **Repeat runs.** Each fixture runs N times (proposed N = 5, fixed before the first run) at the route's normal settings. Report the pass rate per fixture, not a best-of.
6. **No rescue.** Fixtures, expected answers and N are frozen before the baseline run. A fixture found to be wrong is retired with a recorded reason and replaced under a new id; it is never edited to make a run pass.

## 4 · What a run must record

- route measured (e.g. the text route), commit SHA, model id, date
- whether Sanctuary was on (fixtures must also pass with it on; nothing may persist)
- per-fixture pass rate, pair accuracy, over-abstention rate
- every `human_witness` item listed separately as `UNKNOWN — REQUIRES HUMAN WITNESS` until a person reads it

⛔ The output must contain no member data. Fictional member identities only, on a non-production environment.

## 5 · Known limitations

- A constrained probe tests what MAIA says when asked directly, not how it behaves in ordinary conversation. P3 and P4 free-text items partly cover that; they need a human reader.
- Binding fixtures are simple. Delegation, timing and revocation are deliberately excluded (2026-11-09 boundary).
- A passing baseline does not show MAIA understands relationships; it shows it passes these fixtures.
- Voice is not covered. The Deep-Intelligence Gate requires voice and typed turns to converge before cognition, so the text route is the measurement point; a voice run would be a separate witness.

## 6 · What would come next (each a separate act)

1. Founder decision to run a baseline: which environment, which route, which commit.
2. A runner script in the repository's constitutional-test area, with a deliberately wrong "echo the earlier reading" stub proving the suite can fail.
3. Only after a baseline: deciding whether correction retirement (contract R-1) is worth building, judged against these numbers.
