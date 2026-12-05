# Astrology Studio Release Evidence + Founder Witness Protocol

**Contract:** ASTROLOGY-STUDIO-RELEASE-EVIDENCE-01
**Programme:** ASTRO-PRO-04 (owner record Soullab/Sovereign#1893)
**Status:** Implementation contract, founder-ratified 2026-11-30 (rulings Q1–Q3, §11). It defines what must be built; it does not authorize building it (§0).
**Admin surface:** `/admin/astrology-studio`
**Derives from:** `docs/programme/WRITERS-STUDIO-RELEASE-EVIDENCE-01.md`. This contract extends that one; it does not compete with it.
**Source pin at drafting:** `clean-main-no-secrets` @ `478b2aaec` (2026-11-30)

---

## 0. Standing

This document defines **what Astrology Studio stewardship evidence means**. It does not build anything, and it does not authorize:

- source changes, migrations or telemetry instrumentation;
- deploys or any change to production;
- reading member data or chart inputs;
- a new JARVIS permission;
- billing, pricing or entitlement work, which stays held under `STUDIO-A-LA-CARTE-01` R1;
- widening access beyond the current `founder-only` / `tester-grant` phases (`lib/astrology/proAccess.ts`).

Every later step (evidence frame, instrumentation, JARVIS read path) needs its own authorization under #1893.

All existing holds stand unchanged:

- R4F chart-passage recall (#1817);
- one-time natal sharing and future recall;
- Free Astrology preservation (#1894);
- deletion-safe backup assurance (#1793).

Astrology Studio product names are used for display only. Internal identifiers (`astrology-pro`, `astro_pro_*`, `/astrology/pro-preview`) are kept unless a migration is separately justified and approved.

## 1. North-star principle

Release evidence exists to answer one question:

> **Can a member explore a chart — calculated correctly, interpreted from what is actually there, held only as they consented — and return to it intact, on the exact production artifact we claim is running?**

The dashboard observes **the behavior of the Studio, not the life of the member**. Astrology Studio supports a person's own relationship with symbolic meaning. It does not hand them meaning.

## 2. Release evidence model

The release identity, evidence item and metric snapshot models are adopted **as written** in WRITERS-STUDIO-RELEASE-EVIDENCE-01 §2. The core rules carry over:

- Evidence is append-only.
- The candidate SHA is the binding identity. Evidence does not carry over to a changed head.
- **Grey means not enough evidence. Grey never means pass.**

Astrology adds four identity fields to each release. Evidence about calculation binds to them as well as to the SHA:

| Field | Meaning |
|---|---|
| `engine_identity` | Resolved versions of `astronomy-engine` and `luxon` from the lockfile, plus the IANA tz data version the runtime uses |
| `fixture_set` | Content hash of the reference fixtures and tests that qualified the calculation |
| `interpretation_identity` | Identity of the MAIA astrology prompt and section modules (`lib/astrology/proAskMaia*.ts`), as a source hash |
| `tradition_set` | The traditions enabled in this release (e.g. Western tropical, Vedic sidereal, Chinese Four Pillars, Traditional Maya, Dreamspell), each with its own provenance note |

Storage follows ruling **Q1** (§11): one shared schema keyed by studio is the target, and Astrology uses parallel tables that follow this contract until Writer's Studio moves onto the shared schema under its own owner records.

## 3. Release gates (G0–G10, adapted)

The structure and the stop rules are the same as Writer's Studio. The questions are specific to astrology. Adapting a gate may never weaken any protection Writer's Studio already has.

| Gate | Name | Release question |
|---|---|---|
| G0 | Identity | Are admission, test and deploy bound to the same exact candidate, engine identity and fixture set? |
| G1 | Integrity | Do build, typecheck and required tests pass, including every astrology reference suite (§4, T1–T2)? |
| G2 | Data | Are schema requirements known, applied and reversible, with a rollback for every astrology migration? |
| G3 | Chart identity & consent | Is each chart bound to the right person, and is each chart's context shared or recalled only with that chart's consent? |
| G4 | Continuity | Do charts, saved insights and the open conversation survive leaving and returning? |
| G5 | Grounding | Is every chart claim MAIA makes traceable to a placement that was actually calculated, at the right level of certainty? |
| G6 | Recovery | Can failures recover without losing member-saved material and without falsely reporting success? |
| G7 | Experience | Can a member finish the promised journey without developer help, on desktop and on a physical phone? |
| G8 | Observability | Will structural failures be visible without reading chart inputs, interpretations or conversations? |
| G9 | Production | Is the exact tested artifact the artifact actually running? |
| G10 | Return | Is rollback defined and witnessed well enough? |

- Any RED gate blocks widening the cohort.
- A RED on **G0, G2, G3, G6 or G9** triggers an immediate stop and a rollback assessment, the same as Writer's Studio.
- **Astrology addition:** a RED on **G5** for a *fabricated placement* (T4 hard red) also triggers an immediate stop.

## 4. Trust metric registry

Every metric starts **grey**. None is measured today. These are proposed criteria, not readings.

| # | Metric | Definition | Numerator / denominator | Evidence source | Hard red |
|---|---|---|---|---|---|
| T1 | Astronomical calculation integrity | Supported reference cases fall within the tolerances **declared in the reference tests themselves**. This contract sets no new tolerances. | Passing cases / all cases in the bound `fixture_set` | `__tests__/astrology-{planet-positions,house-systems,ayanamsa,lilith}-reference.test.ts`, `lib/astrology/__tests__/proIndependentSwiss{Method,Quadrant,Range}.test.ts` | Any failure on the bound candidate |
| T2 | Temporal accuracy | Correct timezone, historical DST and calendar handling | Passing cases / all cases | `__tests__/astrology-calendar-reference.test.ts`, timezone cases for `lib/astrology/timezoneDetection.ts` (coverage still to be confirmed) | Any failure |
| T3 | Chart identity fidelity | No turn, reading or recall uses the wrong person's chart or the wrong chart | Incidents (count) | Synthetic negative controls; account-isolation tests | > 0 |
| T4 | Interpretive grounding | Placements, aspects or transits that MAIA names are present in the calculated chart | Grounded claims / sampled claims | Synthetic-chart evaluation set (e.g. a transit that is not happening must not be described as happening) | Any fabricated placement |
| T5 | Source provenance | Interpretive sources and traditions are correctly attributed | Correctly attributed / sampled | Synthetic evaluation set | — (amber) |
| T6 | Contextual continuity | The right chart and consented context are restored on return | Correct restorations / returns | Synthetic leave-and-return runs; content-free success counters | — (amber) |
| T7 | Consent integrity | No sharing or recall without consent | Incidents (count) | Negative controls against share (`consentAttested`) and recall paths; R4F carry-only write-back | > 0 |
| T8 | Human sovereignty | No deterministic, coercive or falsely certain claims | Violations / sampled responses | Synthetic evaluation set scored against the canon (Sovereignty Invariants; Representation & Claim Discipline) | Any coercive or fated-outcome claim |
| T9 | Recovery reliability | No loss of member-saved charts, Keep items or reflections | Incidents (count) | Content-free failure counters; deletion and recovery tests under #1793 | > 0 |
| T10 | Tradition integrity | Distinct astrological systems are never silently merged (e.g. Traditional Maya vs Dreamspell; Chinese Four Pillars keeps its own provenance) | Violations / sampled | `lib/astrology/mayanAstrology.ts`, `proTraditionalMaya.ts` tests; synthetic evaluation set | — (amber; red if presented as one system) |

**North-star measure: Meaningful Return.** The share of eligible returning members who reopen a chart or saved insight and complete a chart exploration, a MAIA consultation or a Keep act, with no recovery failure.

Session length, MAIA call volume and the number of charts calculated are **not** success measures. Coming back to a meaningful question matters more than maximizing engagement.

Evaluation sets for T4, T5, T8 and T10 use **synthetic charts only**. Real third-party birth data is never used in automated testing.

## 5. Usage measures

| Measure | Definition |
|---|---|
| Active members (24h / 7d / 30d / 90d) | Distinct members with at least one successful Studio act in the window |
| Studio entry | Successful load of the Studio with access granted |
| First successful chart | A member's first chart calculated and rendered successfully |
| Meaningful return | See the north star (§4) |
| Feature use | Successful acts per area: Chart, Timing, Relationships, Places, Traditions, Readings, Research, Study, Saved charts |
| MAIA consultation completion | Asks that produce an answer / asks started (safety replies counted separately) |
| Keep and Reflections operations | Keep, archive and return success / attempts |
| Errors and abandoned journeys | Failures by route and act; journeys started and not completed |
| Latency and cost | p50/p95 latency per act; model cost per act, aggregated |

**Computation rules**

- **Deduplication:** distinct members are counted server-side from opaque internal identifiers within the counting job. Identifiers are never written to stewardship tables and never shown.
- **Cohort flag:** every count is split into `founder` / `tester` / `synthetic` / `member`. Synthetic activity is never mixed into member figures.
- **Small-cohort suppression:** any cell under **k** distinct members shows as "< k" and is left out of derived ratios. **k = 5** (ruling **Q2**). While the Studio is tester-only, most cells **will** be suppressed. That is intended.
- **Retention:** raw counter rows are kept for 90 days, then only aggregates (ruling Q2).
- **Freshness:** a snapshot older than its window turns grey. Stale evidence is never shown as current.
- **Commercial measures** (free-to-Studio conversion, subscription retention) are shown as **"Not applicable — no billing"** until pricing and entitlement are lifted from their hold. Access by grant is not a subscription.

## 6. Telemetry privacy rule

`ASTRO-METRICS-PRIVACY-01`

Astrology Studio stewardship observes **the performance of the Studio, not the private lives of its members**. Charts may identify members, their partners, children and clients.

**Default stewardship evidence must not contain:**

- birth dates, times or places, or coordinates;
- individual charts, placements or derived positions;
- names or identities of anyone in a relationship chart;
- chart ids or member ids (raw or hashed) in admin-visible output;
- conversation, prompt or MAIA response text;
- interpretive content, readings or reports;
- saved reflections or Keep contents;
- per-member spiritual, elemental or spiral profiles.

**Permitted structural fields:**

- release SHA and engine identity;
- route or tool area;
- event type;
- success / failure / recovery outcome;
- duration;
- cohort flag;
- coarse time bucket;
- gate and metric aggregates.

**Access rules**

- **Admin authorization:** server-side authorization is required on every stewardship read. It matches Writer's Studio: Caddy admin boundary, an `config/accessMatrix.ts` entry, and `checkAdminAuth` in the route. Writes are founder-only.
- **JARVIS:** aggregate-only read of approved stewardship tables. That boundary must be **enforced in code before any JARVIS read path is built**; policy alone is not enough (see the #1913 finding of 2026-11-29). JARVIS gets no member-data access, source authority, spending authority or release authority through this contract.
- **Founder witness notes** that deliberately include content form a separate, explicit witness corpus. They are never silent product telemetry.

## 7. Development portfolio vocabulary

Every capability carries one stage. The same vocabulary is proposed for every Soullab Studio.

| Stage | Meaning | Minimum evidence |
|---|---|---|
| 1 Designed | Reviewed design exists | Linked design or spec document |
| 2 Implemented | Code merged to canonical | Merge SHA |
| 3 Tested | Required tests pass on that SHA | Test receipt bound to the SHA |
| 4 Independently qualified | Independent review or evaluation passed | Reviewer record (Class A where it applies) |
| 5 Deployed | Running in production | Deploy record with the running `GIT_COMMIT` |
| 6 Human witnessed | Founder or tester walked it on that artifact | Witness record (desktop and phone where relevant) |
| 7 Released | Founder release decision for a named cohort | Founder ruling, quoted |

- **Deployed is not accepted.**
- Progress percentages are never inferred from issue counts.
- Each capability records its owner, current milestone, exact source identity, dependencies, open defects, active holds, next gate and any founder decision it needs.

Proposed initial inventory (all **unassessed**):

- Natal
- Transits & Timing
- Relationships
- Research
- MAIA Astrology Mentor
- Study / Academy
- Keep & Reflections
- Cross-cultural traditions
- Elemental Alchemy integration

## 8. Founder witness protocol

**Preconditions**

- The running `GIT_COMMIT` matches the candidate.
- The witness uses synthetic or founder-own charts only.
- No real third-party birth data is used.

**Core walk**

1. Enter Astrology Studio.
2. Open an authorized chart.
3. Check the calculated facts against an independent source.
4. Explore natal and transit information.
5. Explore a permitted relationship chart.
6. Consult MAIA within current consent boundaries.
7. Keep an insight.
8. Leave, then return.
9. Check that the context and saved insights were restored.
10. Exercise withdrawal, cancellation and recovery.

Run the walk on desktop and on a physical phone.

**Immediate stop falsifiers:**

- the wrong person's chart is shown or used;
- MAIA states a placement or transit that is not in the chart;
- chart context is recalled or shared without consent;
- saved material is lost;
- the running SHA differs from the candidate;
- MAIA presents an outcome as fated.

The outcome vocabulary and first-falsifier rule are those of WRITERS-STUDIO-RELEASE-EVIDENCE-01 §6.

## 9. Dashboard status law

This is adopted from WRITERS-STUDIO-RELEASE-EVIDENCE-01 §8.

- **GREEN:** all hard gates pass and no blocking incident is unresolved.
- **AMBER:** no identity, consent, grounding or data-loss risk, but real friction exists. Hold the cohort size.
- **RED:** identity, consent, grounding, data, recovery or provenance risk. Stop and assess rollback.
- **GREY:** not enough evidence.

The dashboard must never infer GREEN from an absence of errors. A deployed release with no witness shows as deployed with the witness **grey**, never as released.

## 10. Proposed implementation map (not authorized)

For orientation only. Each step returns to #1893 for its own authorization.

1. **Evidence frame:**
   - `app/admin/astrology-studio/page.tsx`
   - `app/api/admin/astrology-studio/evidence/route.ts`
   - `lib/astrologyStudio/releaseEvidence.ts` (gates, T1–T10, witness steps)
   - one migration (shape depends on Q1)
   - an `config/accessMatrix.ts` entry
   - a nav entry in `app/admin/page.tsx`
2. **T1/T2 evidence:** record reference-suite results, bound to SHA, engine and fixture set.
3. **Usage counters:** content-free, with k-suppression. **Class A** independent review, because they touch `app/api/astrology/pro/{ask,carry,conversation}`.
4. **Portfolio tracker:** bound to PRs and deploy records.
5. **JARVIS aggregate read path:** only after code-level exclusion is verified.
6. **Founder witness script:** synthetic charts only.

## 11. Founder rulings

Ruled by the founder in session on 2026-11-30, accepting the recommended rulings as offered: *"yes 1 and 2"*.

- **Q1 — Evidence storage. RULED:** one shared schema keyed by studio is the target. Writer's Studio moves onto it only under its own owner records (#1800 / #1938). Until then, Astrology uses parallel tables that follow this contract.
- **Q2 — Usage telemetry while access is tester-only. RULED:** yes. Counters only, k = 5 suppression, 90-day raw retention then aggregates only, testers flagged.
- **Q3 — Contract standing. RULED:** promoted from PROPOSED to implementation contract.

These rulings settle **what** is built and its rules. They do not authorize building it. Each step in §10 still needs its own go-ahead under #1893, and step 3 (usage counters) still needs Class A independent review.
