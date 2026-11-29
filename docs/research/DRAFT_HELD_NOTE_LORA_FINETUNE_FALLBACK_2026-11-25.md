<!-- POSTED 2026-11-25 to https://github.com/Soullab/Sovereign/issues/1819#issuecomment-7168244896 — the posted text is everything below this line. -->
<!-- MAIA-LEARNING-LORA-FALLBACK-HELD-20261125 -->

### HELD — dormant LoRA fine-tune path can select member turns without training consent (25 Nov 2026 ET; read-only finding)

**State:** DISCOVERED → proposed **HELD**. This note records the finding only. It authorizes no change, deletion, migration, database read or training run.

**Source custody:** canonical `origin/clean-main-no-secrets` = `c758fa66f`. The file was last changed in `0f726b4db` (2026-10-26).
**Evidence class:** code-read only. Nothing about runtime or production is known. It is not known whether the script was ever run, or what `maia_turns` contains in production. Neither was checked, because checking would mean reading member data.

**What the code says** (`scripts/training/lora-finetune.py`):
- `:82-102`: the primary data source is `maia_turns` joined to `maia_turn_feedback`. It selects turns by `felt_seen_score` and `attunement_score`.
- `:106-125`: **if fewer than 100 rated turns exist, it falls back to up to 5,000 recent `maia_turns` rows where `used_claude_consult = true`**. These are member `user_text` and `maia_text` with **no consent, share or withdrawal filter**.
- `:201, :215, :222`: it loads the base model with `trust_remote_code=True`. The default base model at `:48` is `mistralai/Mixtral-8x7B-Instruct-v0.1`.
- No scheduler, route or package dependency invokes it. The tree contains no adapter artifacts.
- Nothing in the tree records a training-consent field (searched for `training_consent`, `consent_to_train`, `allow_training`, `learning_consent` and similar).

**Why HELD:**
- **Founder ruling 2026-11-19 (PRIORITY_THREAD_LOG):** Soullab may learn from a MAIA exchange only when the writer shares it, one at a time. The share is never made in Sanctuary and can be withdrawn. The standing research opt-in stays closed, and default access is not open. The fallback is default access.
- **Principle:** permission to remember is never permission to train. `maia_turns` holds memory and logging consent only.
- **Sovereignty Invariant 4 (No Emotional Capture Optimization):** the primary selection optimizes for felt-seen and attunement scores, with no stated constraint.
- **Withdrawal:** once member text is in adapter weights, there is no unlearning path. Deleting rows does not remove what the weights learned.
- Sanctuary is honored upstream, because Sanctuary turns are never logged (`lib/sovereign/maiaService.ts:4203-4210`). That protects Sanctuary. It does not supply training consent for ordinary turns.

**Hold terms (proposed):**
1. Do not run `lora-finetune.py`, or any derivative of it, against any database that holds member turns.
2. Do not adapt this path for the federated elemental learning research. That research is limited to fictional or licensed data, per the reconciliation report.
3. Lifting the hold needs a founder ruling on a training-consent instrument that is per-exchange, provenance-bearing and withdrawable, and that answers the growth-obligation questions. A code change alone does not lift it.

**Related, separate item (RULING_REQUIRED, not held here):** shadow mode runs by default (`MAIA_SHADOW_MODE !== '0'`, `lib/learning/shadowModeRunner.ts`). It stores local-model comparisons on non-Sanctuary turns "for graduation training". The open question is whether that collection purpose survives the 2026-11-19 ruling.

**Not done:** no file edited or deleted, no flag changed, no database read, no runtime witness taken.
Reference: `docs/research/FEDERATED_ELEMENTAL_LEARNING_RECONCILIATION_2026-11-25.md` §0.3–0.4, §2, §8 (uncommitted working note).
