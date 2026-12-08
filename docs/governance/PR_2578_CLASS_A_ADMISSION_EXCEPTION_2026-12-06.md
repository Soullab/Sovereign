# PR #2578 — Class A Admission Exception

**Date:** 2026-12-06
**PR:** #2578 — `fix(astro): M8 clearing — accurate method copy, phone answer in view, quieter dock`
**Head:** `6481f9a3c45ac19d0963b44b114ca2e4744cc83b`
**Merge commit:** `477081792b690650a34255800f92718fbfe40004`
**Standing:** CANONICAL ADMISSION OCCURRED · CUSTODY CHAIN NOT SATISFIED AT MERGE · FAIL-CLOSED EXCEPTION RECORDED

## Established facts
- On 2026-12-06 the PR body declared **Class A**, because the change rewrites the member-facing consent and memory disclosure (the Keep switch, and what MAIA reads). The founder's decision to keep that disclosure visible is recorded on the PR (comment 7458442050).
- No commit in merge-base..head carried a `Canonical-Class` trailer. The changed paths (`app/astrology/pro-preview/*`, `jest.config.js`, a test) sit below Class A in `CANONICAL_ADMISSION_CLASSIFICATION_CONTRACT.json`, so the effective, commit-bound class was not A. The verifier's chain result is therefore `REFUSAL · DECLARATION_NOT_HEAD_BOUND`.
- The Custody App is unconfigured (`CUSTODY_APP_UNCONFIGURED`).
- Author `Soullab`; merged by `Soullab` at `2026-12-06T14:27:29Z`; 0 GitHub reviews; no class labels.
- The verifier comment on #1913 is 7459013523, raised automatically by `canonical-custody-verify`.
- The session that authored the PR (Claude Code) wrote the Class A declaration into the body but added no commit trailer. The custody gap therefore originates partly in the authoring lane, not only at merge.

## Adjudication
> **Canonical admission occurred without a satisfied, head-bound custody chain.**

This is a governance admission exception. It implies no bad faith and no engineering defect. Technical evidence (CI green, 8 regression tests, local E1 probe, security-auditor review) does not retroactively satisfy the custody law.

## Consequence
- M8's code is in canonical. Production is unaffected: M8 is **not deployed** (production `9fdf339a8`).
- No deployment of M8 is authorized by this record.
- Follow-on PRs from this lane now bind their class to commits: #2580 carries `Canonical-Class: A` (its paths also floor at A via `lib/security/phiAccessors/`), and #2581 carries `Canonical-Class: B`.

## Remediation (proposed)
1. The founder adjudicates continued fail-closed operation, or constitutes the custody chain (Custody App or a distinct human custodian), under the existing CAE-01 design.
2. Post-facto review of the exact admitted head `6481f9a3c` under that custody.
3. Keep #2580 and #2581 unmerged until their custody chain is satisfied or explicitly excepted by the founder.

## What this record does not claim
- No rollback is prescribed.
- No deployment consequence is inferred.
- No approval is invented from bot comments, the merge actor or account names.
