# Custody reconciliation — duplicate local copies (2026-12-07)

Founder-authorized (2026-12-07). Untracked duplicates in the main local checkout (on another session's branch `chore/lifecycle-relocated-roots`) were compared byte-for-byte with the pushed PR #2601 head `078ab7682` (`origin/chore/j3-rc-relational-correction-candidate-20261207`). Only the nine files below were removed. No reset, clean, stash or branch switch; no other file touched.

| Local file | sha256 (local) | Result |
|---|---|---|
| `docs/programme/RELATIONAL_CORRECTION_EVAL_FIXTURES_DRAFT_2026-12-07.json` | `a9dd322b3c09bbec98cf9b3c9f68427e7929b961e02638fed6a31c0c9442fc75` | identical to `078ab7682` |
| `docs/programme/RELATIONAL_CORRECTION_EVAL_SUITE_SPEC_DRAFT_2026-12-07.md` | `13a5b3be7147f19005c80f95b1c89ae0bb5440a22ca20878b85c79c76e5dce53` | identical to `078ab7682` |
| `docs/programme/RELATIONAL_CORRECTION_EVAL_TIER2_SCENARIOS_DRAFT_2026-12-07.json` | `0300c3f758fd5fadfcdb36a82694f6b9420285a65ec432ec7ba73e90d8a3a859` | identical to `078ab7682` |
| `docs/programme/RELATIONAL_FIDELITY_J3_RECONCILIATION_PROPOSAL_DRAFT_2026-12-07.md` | `b1ec47febd749924a56fc8d32d4d04e83252a238d52db3e999a96f8be8319307` | differs; see below |
| `docs/programme/evidence/RELATIONAL-CORRECTION-EVAL/offline_scorer_2026-12-07.mjs.txt` | `db37819cb67272ae85186de81c475fe5d32d60a15834d707dea2afb57fe99e97` | identical to `078ab7682` |
| `tests/constitutional/refusal-registry/fixtures/j3-rc/falsifiers.json` | `1a6f5ddd259b91dde9ffddf9c9fc639f36fcf3ef6d251c12f56ec9c9bb0bfd6c` | identical to `078ab7682` |
| `tests/constitutional/refusal-registry/fixtures/j3-rc/heldout.json` | `b6f769da35be4f74896a20dc4e9f1ae5d26f8a45c24af3df74a452232f455c18` | identical to `078ab7682` |
| `tests/constitutional/refusal-registry/fixtures/j3-rc/load.ts` | `b374f16715e93c89ced84b3dd64c3e290c901cd5628fce016cd360b7c7c7adaf` | identical to `078ab7682` |
| `tests/constitutional/refusal-registry/fixtures/j3-rc/offline-selfcheck.mjs` | `d24e565c42dc0e87a37b7ff1316b01b5f4ab2224b0aedc13a89740b78f3aa8bb` | identical to `078ab7682` |

## The one differing copy

The local proposal was the pre-commit version. It differs from `078ab7682` only in two lines edited immediately before commit. Its exact bytes are recoverable as `078ab7682`'s version with these two lines restored:

```
line 4:   **Status:** DRAFT · proposal only · ⛔ authorizes nothing · not committed
line 185: > **G1 offline acts done, 2026-12-07 (uncommitted):** `tests/constitutional/refusal-registry/fixtures/j3-rc/`
```

No unique work was present in any removed copy.

## Restricted custody

Reduced 2026-12-07 under the public-repository disclosure standard (founder ruling 2026-12-06, #1913): one local path was removed from this public record. The complete record is held in restricted custody, created before this reduction:

- `custody_reconciliation_2026-12-07.FULL.md`, SHA-256 `dbf4d004adef8f6b765918e9491941ca09fc039dff8f1bc23abac9f3c20c7607`
- This file before reduction (`15e8f8ae3`), SHA-256 `7faf0fbe21abfce8a6e097b66398e58c23ba590f4c3fa675d7909ca3ed56133a`
