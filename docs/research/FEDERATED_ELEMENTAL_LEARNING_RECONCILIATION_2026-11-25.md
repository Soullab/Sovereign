# Federated Elemental Learning: Reconciliation With Existing Mechanisms

**Date:** 2026-11-25 · **Status:** READ-ONLY RECONCILIATION · working note, uncommitted. The founder decides where it goes.
**Source custody:** every repository claim was read at canonical `origin/clean-main-no-secrets` = **`c758fa66f`** (2026-11-25 11:13 -0500, merge of #2407). The tree was extracted with `git archive` into a scratchpad. The shared checkout was not switched, and no tracked file was edited.
**Evidence class:** unless a line says otherwise, every claim here is a **code-read**. It says what the code says, not what production does. Nothing here was witnessed at runtime or in production. No member data, database, model or production host was touched.
**Owners named in the request:** AIN OS #1910 (`AI-NOS-OPEN-CORE-01`, OPEN), #1819, Cabin #1898 (`CABIN-LF-01`, OPEN, Class A hold). Repo `Soullab/Sovereign`.
⚠️ **Referent mismatch:** #1819's live title is *"MAIA–SEC–R5 — session-owner and voice-member authority acceptance [BETA HOLD]"*. It is not titled "MAIA intelligence". It does carry the SCP-01 / Class A cross-session record cited below. Before anyone binds the "MAIA intelligence owner" to #1819, the founder should confirm that #1819 is the right owner. #1903 (Sovereign Conversation Fabric) and #1974 (JARVIS) are named in the founder's later messages but were **not read** in this pass.

**Scope note.** The founder's directive for a "JARVIS Run" arrived while this pass was underway. This report answers the original read-only brief. It is organized so the run can use it as its **Recover** input. Topics the directive names that this pass did **not** cover are listed in §9. No JARVIS worker was dispatched.

---

## 0. Headline findings

1. **MAIA already has a lot of elemental machinery, but nearly all of it classifies text by pattern matching. Very little of it shapes responses, and none of it learns.** No element is a separately parameterized capacity. Where elements reach the model at all, they reach it as **prompt text** going to Claude.
2. **The conductor and the Bridge D spiral-state *writer* sit on `/api/oracle/conversation`. That is not the `/maia` serving route.** `app/maia/page.tsx:853,1551` serves turns through `/api/sovereign/app/maia/list`. That route never imports the conductor, and nothing on it writes `member_spiral_state`. The CLAUDE.md wire-point line numbers (~415/~1049/~1067) are stale. The real lines are 653, 1590 and 1616.
3. **A training pipeline already exists in dormant form.** `scripts/training/lora-finetune.py` uses HF `transformers` + `peft`. When it has fewer than 100 rated turns, its fallback selects **up to 5,000 member turns from `maia_turns` with no consent filter** (lines 107–125). It loads models with `trust_remote_code=True`. Nothing in the tree shows it has ever run, and I cannot verify that it hasn't. **Proposed classification: HELD.** It conflicts directly with *"permission to remember is never permission to train"* and with the 2026-11-19 founder ruling.
4. **A "Learning Spine" is on by default.** The default can only be turned off with `MAIA_SHADOW_MODE=0`. On every non-Sanctuary turn it runs the member's input through local `deepseek-r1:8b` and stores the comparison output for later "graduation training" (`lib/learning/shadowModeRunner.ts:1-20`, `maiaService.ts:4241-4260`). Sanctuary turns are correctly excluded (`maiaService.ts:4203-4210`). **Nowhere in the tree is there a training-consent field** (searched for `training_consent`, `consent_to_train`, `allow_training`, `learning_consent` and similar).
5. **The proposal's "elemental modes of attention" already has a constitutional home: `ECA-01 — MAIA ATTENTIONAL ARCHITECTURE`.** That lane is **not opened.** ECA-00 has been frozen since 2026-11-15, and its next step is a founder act that opens ECA-01 as *design only*.
6. **Names are not identity.** `docs/canon/FEDERATED_RELATIONAL_ARCHITECTURE.md` is about plural *gravitational centers* in the ecosystem. It is not about federated learning. Even so, it applies, because a collective learning tier is exactly the centralization pull that canon was written to resist.

---

## 1. Inventory of existing elemental mechanisms

The three status columns are kept separate on purpose:
- **Impl** means the code exists.
- **Live route** means it is wired into `/api/sovereign/app/maia/list`, the `/maia` serving route.
- **Shapes response** means its output enters the prompt or changes the path. "Trace-only" means it is logged or stored but never reaches the model.

| # | Mechanism | Impl | Live route (`/list`) | Shapes response? | Evidence |
|---|---|---|---|---|---|
| 1 | **Conductor** (`lib/voice/conductor.ts`): `scoreRoute` :160 and `createVoiceIntent` :256, a heuristic element/phase state machine with hysteresis | Yes | **No.** Its only importer is `app/api/oracle/conversation/route.ts:8` | On the oracle route it sets **voice/TTS affect** (`voiceHint` → mood/archetype at :1738) and seeds an I Ching mapping that is only logged (:1685–1694). The text response is not shown to depend on it. | code-read |
| 2 | **Bridge D spiral state** (`lib/consciousness/spiralStatePersistence.ts`, `upsertSpiralState` :148) | Yes | **Read only, indirectly.** `buildMemberLiveContext` loads it (`lib/memory/MemberLiveContext.ts:390`). The only writer is `oracle/conversation/route.ts:1616` | **No** on `/list`. `formatMemberWebForPrompt` (:436–520) never renders `spiralState`. It does render on the living-field encounter routes (`lib/maia/living-field/encounterContext.ts:195-197`) | code-read. On `/list` it is a loaded but unused value, and it can only change when the oracle route runs |
| 3 | **ElementalOracleBridge** (`lib/bridges/elemental-oracle-bridge.ts`, 883 lines), with five "elemental agents" | Yes | Yes. `maiaService.ts:1011` (FAST), :1887 (CORE), :2522 (DEEP), always called with `fastMode: true`, which is pattern matching with no LLM calls (`:1020`, bridge :214/:328) | **Trace-only.** Stored "for corpus callosum logging" (:1030, :2545, :2949–2954). Its only non-log consumers are `dominant` passed into the field-context builder (:2212) and a silent I Ching mapping | code-read. **This is the closest thing to "elemental specialists" that exists today, and the specialists never run as models.** |
| 4 | **conversationElementalTracker** (`lib/consciousness/conversation-elemental-tracker`) | Yes | Yes (`maiaService.ts:1967, 2479`) | Partly. `dominantElement` feeds `routePanconsciousField` (:2488–2497). The resulting `meta.fieldRouting` is read only in logs inside maiaService. The route-level field-safety decision is computed separately (`list/route.ts:681-722`) | code-read |
| 5 | **Talk-mode field intelligence** (`lib/maia/talkModeFieldIntelligence`): element and phase detection | Yes | Yes (dialogue mode, on unless `TALK_MODE_FIELD_INTELLIGENCE=false`) | **No.** `fieldAwareness` is built at `maiaService.ts:1276` and deliberately never appended (:1380, *"intentionally NOT appended - too diagnostic"*) | code-read. Computed and thrown away |
| 6 | **Field orchestrator** (`lib/field/fieldOrchestrator.ts`): PFI, unified and resonance element pressure | Yes | Yes (CORE path, `maiaService.ts:2199-2217`, and FAST :1711) | **Yes, as prompt text.** `adaptivePrompt += formatFieldAddendum(...)` (:2217) when sources are non-empty (`fieldOrchestrator.ts:383-388`) | code-read. Whether the sources are actually non-empty in production is **not witnessed** |
| 7 | **Wu Xing / BaZi / Da Yun** (`lib/consciousness/wuxingSnapshot`) | Yes | Yes (`list/route.ts:184, 796-896, 1731`) | **Yes, as prompt text.** `wuxingSnapshotAddendum` is concatenated into the system prompt (`maiaService.ts:1537, 1697`). It is held under `SYMBOLIC_LENS_BOUNDARY` (`list/route.ts:295`) | code-read |
| 8 | **Spiral snapshot addendum** (`spiralSnapshotAddendum`) | Yes | Registered for room `between` only (`producerRegistry.ts:257-262`) | It sits in the prompt template (`maiaService.ts:1697`). Whether it is populated on `/list` was not confirmed | code-read, partial |
| 9 | **Aether** (`lib/consciousness/aether/AetherConsciousnessInterface.ts`, one file) | Yes | **Type-only import** (`list/route.ts:195`, `sovereign/app/maia/route.ts:46`). No runtime instance on `/list` | **No** on `/list`. It is used by `/api/consciousness/{collective,transpersonal,ceremonial}` | code-read |
| 10 | **Canonical-turn producer registry** (`lib/maia/canonical-turn/producerRegistry.ts`) | Yes (551 lines) | Constructed on `/list` **in shadow mode** while the legacy assembly still produces the response (`list/route.ts:1564-1571`, ruling 2026-09-03) | Governance, not cognition. It classifies `computed.wuxing_snapshot` (:158) and `computed.spiral_snapshot` (:257) as `participationClass: 'computed', authority: 'compute'`. It states the governing line *"Elemental and field intelligence may enlarge perception, not relocate the centre"* (:368) | code-read |
| 11 | **Per-turn element label** stored in `maia_turns.element` | Yes | Yes (via `logMaiaTurn`, non-Sanctuary only) | Not a response shaper. It is a **training-data column** that `lora-finetune.py:87,115` reads | code-read |

**Net picture:** elemental signal enters MAIA's live cognition in only two ways: (a) symbolic-lens prompt addenda (Wu Xing, the field orchestrator), and (b) heuristic labels used for routing and logging. Architecture **B** in the proposal ("existing MAIA elemental architecture") is therefore **prompt-level elemental framing**, not elemental specialists. Every link in the table needs runtime witness before anyone claims it participates: a `/list` turn trace showing which addenda were non-empty and what the conductor and oracle logs recorded.

---

## 2. Collisions with canon and standing rulings

| Instrument | What collides |
|---|---|
| **Sanctuary invariants** (CLAUDE.md §Sanctuary 1–2, 6) | "Sanctuary content never enters any model training pipeline." The live turn logger honors this (`maiaService.ts:4203-4210`). Any federated client on a Cabin device would need the same structural exclusion **before** anything is collected, not as a filter applied afterward. |
| **Founder ruling 2026-11-19** (PRIORITY_THREAD_LOG:24) | *"Soullab may learn from a MAIA exchange only when the writer shares it, one at a time"*: an explicit share for each exchange, never in Sanctuary, withdrawable. **The standing research opt-in "stays closed", and default access "is not open."** The ruling was made in the Studio Academy lane, but it is the nearest binding instrument on learning from exchanges. Treat it as governing until the founder rules otherwise. |
| **Proposal's own principle** | "Permission to remember is never permission to train." The dormant LoRA fallback (§0.3) and the default-on shadow comparison store (§0.4) both treat *logged* as *trainable*. Neither carries a separate training consent. |
| **Sovereignty Invariants** (`docs/canon/MAIA_SOVEREIGNTY_INVARIANTS.md`) | Inv 3 Dependency Resistance (:69) and Inv 4 No Emotional Capture Optimization (:90): any objective trained on felt-seen or attunement scores (as `lora-finetune.py:91-101` does) is optimization for emotional capture unless explicitly constrained. Also Inv 5 Uncertainty Honesty (:109), Inv 8 Conductor Authority (:147), Inv 14 Cultural Sovereignty (:262; an elemental vocabulary must not be imposed on the member's meaning), Inv 15 Authored Adaptation (:281) and Inv 16 Recognition Integrity (:305). |
| **Constitutional Direction of Authority** (:42, :103, :116) | Authority moves only upward through authored experience. A *collective* plasticity tier that learns patterns across members and returns them is the textbook way to "manufacture higher-order meaning" and skip layers. Per :116, wiring a dormant pattern capability to surface outside a member-occasioned encounter "requires a new constitution". |
| **ECA-00** (frozen 2026-11-15, blob `3ceb9863…`) | **Orthogonality Law (§II):** every element has a presencing mode and a representational mode; "affinity shall never be converted into identity". The founder's adapter table ("Air = reasoning", "Water = emotional nuance") assigns each element *one* capacity, which ECA-00 forbids. **§VIII:** "There appears to be a Fire movement here", not "You are Fire". **§XI:** "person → understanding → person, never person → model → prediction → control". **§XIV:** "ECA-00 authorizes no implementation by itself". ECA-01 is not opened (PRIORITY_THREAD_LOG:30). |
| **Federated Relational Architecture** (canon 2026-05-19) | A shared foundation plus "selective knowledge exchange" across Cabins and practitioners is a coherence-flavored consolidation. The canon names that as "the most common collapse vector". Any collective tier must first name its gravitational center. |
| **Growth-obligation check** (`RECIPROCAL_SOVEREIGNTY_INTENTION_2026-08-04.md:290, :355`) | "Every increase in capability must produce a matching increase in provenance, restraint, and transparency." Learned elemental capacities increase capability on every axis the check names: memory, personalization, pattern recognition and autonomy. The proposal has to answer the three questions in writing: what uncertainty this introduces, what provenance and ownership it requires, and what new responsibility it creates. |
| **SCP-01 / Class A cross-session hold under #1819** | The decision of 2026-10-25 ([#1819 comment 6399639506](https://github.com/Soullab/Sovereign/issues/1819#issuecomment-6399639506)) is a fail-closed disposition with **"NO ADMITTED CROSS-SESSION CONTEXT ROUTE"**. Cabin ordinary chat is limited to the current message plus already-authorized same-session turns. Learning across sessions is a strictly stronger cross-session use than context retrieval, so it cannot pass while that hold stands. I read the comment headings through 2026-11-19, but did not exhaustively confirm that no later comment lifts the hold. Cabin #1898 is separately under Class A hold. |
| **Sovereignty stack** (CLAUDE.md §MAIA Sovereignty) | "Never use OpenAI or other cloud AI providers." Local open-weight models (Qwen, MLX) fit. The founder's proposed role split ("ChatGPT: research, synthesis, evaluation") is outside MAIA's runtime, but it raises a question the founder should answer explicitly: may repository source, canon or experimental outputs be sent to OpenAI? This is flagged only. No ruling is inferred. |

---

## 3. Present infrastructure reality

- **Inference:** Claude via `ANTHROPIC_API_KEY` is primary, with local Ollama as fallback (CLAUDE.md). On this Mac Studio (live read, 2026-11-25): **Apple M4 Max, 48 GB unified memory, about 56 GiB free on `/`.** Installed Ollama models include `deepseek-r1:8b`, `qwen2.5:7b`, `llama3.1:8b`, `gpt-oss:20b`, `maia-content`, `maia-coder` and `nomic-embed-text`. That is a **host fact about this Mac**, not about production minisforum, which was not inspected.
- **Learning-adjacent code that exists:** `lib/learning/` (16 files: turn logging, gold responses, Claude-teacher, engine comparison, misattunement, shadow runner); migration `database/migrations/022_maia_training_tables.sql`; `scripts/training/lora-finetune.py` (default base model Mixtral-8x7B, CUDA or MPS); `docs/training/lora-finetune-data-format.md`; `docs/MAIA_RELATIONAL_TRAINING_CHARTER.md` (2025-12-14); `training-data/` (3 files, including the gold-canon template `GC-001`).
- **Is there a running training pipeline?** **There is no evidence of one.** No adapter weights (`*.safetensors`, `*.gguf`, `adapter_model*`) exist in the tree. `package.json` declares no ML dependencies. Nothing schedules `lora-finetune.py`. *Absence from the tree is evidence about the tree.* Whether the script was ever run by hand, and what `maia_turns` and `maia_engine_comparisons` contain in production, is **unverified** and must not be checked without separate authorization, because doing so means reading member data.

## 4. What the proposal assumes but the repo lacks

| Assumed | Present? |
|---|---|
| Local *trainable* elemental models or adapters | No. There is one generic LoRA script and no elemental adapters. |
| Federated coordination (Flower or similar) | No. No dependency, no code. |
| Secure aggregation | No. |
| Differential privacy (accounting, ε budgets) | No. |
| Training-consent ledger, separate from memory consent | **No. Most foundational gap.** |
| Withdrawal and unlearning (removing a member's contribution from trained weights) | No. The 2026-11-19 ruling requires shares to be *withdrawable*, and no machine-unlearning path exists. Removing rows from a table does not remove what weights have already learned. |
| Data provenance per training example (who, consent basis, when, revocation) | No. `maia_turns` has no consent-basis column visible in the training SQL. |
| Evaluation harness for relational discernment | Partial. Field-study method, the Co-Lab gate and fictional LF30 checks exist, but there is no comparison harness across architectures. |
| Catastrophic-forgetting and capability-preservation tests | No. |
| Energy measurement | No. |

## 5. Smallest first step that needs no member data

**Experiment 0: compare the four architectures on fictional encounters, run only after authorization.** Everything below is a design proposal (PROPOSED). Nothing is authorized.

1. **Corpus:** 30–60 authored *fictional* encounters, 6–12 turns each. Each includes a scripted mid-conversation **correction** by the fictional member, an ambiguity that should stay open, and a return visit. Written fresh, or drawn from licensed or public-domain material. No `maia_turns`, no Sanctuary content, no tester transcripts.
2. **Conditions:**
   - A: base local model (for example Qwen2.5-1.5B-Instruct or the installed `qwen2.5:7b`).
   - B: the same model given MAIA's **actual** elemental prompt addenda from §1 rows 6–7. Not a newly written "elemental prompt": B must be the existing architecture.
   - C: per-element LoRA adapters trained only on synthetic, fictional data. Each element gets both its presencing and representational modes, to satisfy ECA-00 §II.
   - D: C plus selective exchange between adapters (FedWeIT-style shared/specific decomposition, simulated on one host).
3. **Criteria**, taken from the founder's list: contextual awareness; relational discernment; responsiveness to correction; developmental continuity across the return visit; holding ambiguity; human agency (Authority Return, Inv 1); integration without homogenization (do the adapters stay distinguishable?); preservation of existing capability (a general benchmark before and after); resistance to catastrophic forgetting; compute and energy.
   **Explicit non-criterion:** perceived empathy, persuasive language and anthropomorphism are not success signals. Score them as a **risk** column, in line with Inv 4.
4. **Scoring:** blind, by humans the founder authorizes, with Claude only as a **labelled secondary** rater. Pre-declare the pass and fail thresholds before running, per `CLAIM_STATE_AUTHORITY.md`.
5. **Order:** run A vs B first, which needs no training at all. Train C/D only if A vs B shows a gap that training could plausibly close.

**Authority still needed before even Experiment 0:**
- ECA-01 opened (design only).
- An owner bound (this report recommends the founder confirm #1910 as primary, #1819 only for the consent and hold surface, and no Cabin #1898 involvement while Class A holds).
- Authorization to download open-weight models and packages (a file download, with `trust_remote_code` reviewed).
- An isolated experiment directory **outside** the MAIA runtime.

---

## 6. Founder-cited sources: verification

| Source | Verdict |
|---|---|
| "Learning in Symbiosis" / **HNFL** | **UNVERIFIED.** No paper by that name or acronym was found (one standard web search). Related real work: Skatchkovsky et al. 2019 (arXiv:1910.09594), Yang et al. 2022 *Nat. Commun.* LFNL, Motta & Nanni 2026 (arXiv:2603.13037). The founder's second message also says no implementation was located. Do not cite it until it is located. |
| "**September 2026** federated continual learning survey" | **UNVERIFIED as stated.** One 2026 FCL survey was found, but it is dated **June 2026** (arXiv:2606.11272; its journal header looks like a template artifact). Earlier surveys: arXiv:2502.07059 (2025), 2411.13740 (2024), 2312.16475 (2023). |
| **NIST** guidance | **VERIFIED, assuming the proposal meant NIST SP 800-226** *Guidelines for Evaluating Differential Privacy Guarantees* (final, March 2025, csrc.nist.gov/pubs/sp/800/226/final). The proposal's exact citation was not seen. |
| GFedCL "ICML 2026", iP-FedLoRA "SIGKDD 2026", FedWeIT "ICML 2021" venue claims | Repos exist (below). **Venues not verified.** |

### Repositories named in the founder's second message

Verified live via GitHub API on 2026-11-25: existence, license and last push. **Maturity, Apple Silicon compatibility and reproducibility were not tested.** That needs a sandboxed install, which needs authorization.

| Repo | License | Last push | Note |
|---|---|---|---|
| flwrlabs/flower | Apache-2.0 | 2026-11-25 | Active |
| huggingface/peft | Apache-2.0 | 2026-11-25 | Active. **Already used by `lora-finetune.py`** |
| huggingface/trl | Apache-2.0 | 2026-11-25 | Active |
| ml-explore/mlx-lm | MIT | 2026-11-24 | Active. Native to Apple Silicon |
| rui-ye/OpenFedLLM | Apache-2.0 | 2024-12-12 | **Stale for about 2 years.** Likely CUDA-bound |
| IntelliSys-Lab/GFedCL | MIT | 2026-08-04 | Classification and regression benchmarks only |
| lunan0320/iP-FedLoRA | **CC-BY-4.0** | 2026-08-29 | Code under a content license. Clarify before reuse |
| wyjeong/FedWeIT | **none** | 2021-06-02 | **No license means all rights reserved. The method may be reimplemented; the code may not be reused.** |
| diogenes0319/FedMD_clean | **none** | 2021-06-03 | Same restriction as FedWeIT. Image classification only |
| jeshraghian/snntorch | MIT | 2026-10-30 | Active |
| fangwei123456/spikingjelly | Apache-2.0 | 2026-11-23 | Active |

Qwen2.5-1.5B-Instruct's Apache-2.0 license was **not checked** in this pass.

## 7. What is original Soullab research, and what is reuse

- **Reuse:** federated orchestration, LoRA/PEFT, MLX training, DP accounting.
- **Original, and needing canon first:**
  - a training-consent and withdrawal constitution (no instrument exists);
  - an ECA-01-conformant definition of "elemental capacity" that keeps both modes of each element;
  - evaluation measures for relational discernment and correction;
  - "integration without homogenization" as a measurable property.

## 8. Proposed item states (for the founder)

| Item | Proposed state |
|---|---|
| This reconciliation | DISCOVERED → handed to the founder |
| Experiment 0 (A vs B, no training) | PROPOSED · needs ECA-01 opened and an owner bound |
| Experiment 0 (C/D, synthetic training) | PROPOSED · additionally needs download and compute authorization |
| Any learning from member exchanges | **PROHIBITED under current rulings** (2026-11-19 ruling; SCP-01 Class A) |
| Federated or Cabin tier | RULING_REQUIRED (Class A hold #1898; Federated Relational Architecture gravitational-center decision) |
| `scripts/training/lora-finetune.py` unconsented fallback | DISCOVERED · recommend **HELD**. Not fixed here, because a discovered gap is not homework. Route to the #1819/#1910 owner |
| Default-on shadow comparison store with no training consent | DISCOVERED · RULING_REQUIRED (whether "logged for graduation training" survives the 2026-11-19 ruling) |

## 9. Not covered by this pass (inputs the JARVIS Run still needs)

- Living Context Atlas and semantic continuity.
- Sovereign Intelligence Mesh.
- Cabin local intelligence and model portability. The Cabin owner is under Class A hold. Not read.
- AIN intelligence orchestration beyond `maiaService`.
- Issues #1903 and #1974, which were not read.
- Runtime witness of any row in §1.
- Apple Silicon reproducibility of any repository.
- The Qwen license.
