# PR #2585: Class A Admission Exception

**Date:** 2026-12-06 (recorded 2026-12-07)
**PR:** #2585, `governance(cae-01): A7 — activate founder-interim custodian record (SoullabCovenant)`
**Head:** `d475b88fee57d5d5146a63e444b1ef2193f67eb2`
**Merge commit:** `d7a9c61dd2ac19d2591000e2fb8c0573e938187d`
**Standing:** CANONICAL ADMISSION OCCURRED · CUSTODY CHAIN NOT SATISFIED AT MERGE · EXCEPTION RECORDED (not a bootstrap admission)
**Owner:** #1913 (CAE-01)

## Established facts
- Merged at `2026-12-06T20:10:41Z` by the shared `Soullab` account, with 0 GitHub reviews. Labels: `class-a`, `requires-founder`, `requires-council`. (GitHub API)
- **Attribution:** the founder answered "Yes, I merged it" (#1913 comment 7467160734).
- The verifier comment on #1913 is 7464057135:
  - reasons `CUSTODY_APP_UNCONFIGURED` and `CHAIN_NOT_SATISFIED_AT_MERGE`;
  - custody chain at merge `REFUSAL · CUSTODIAN_RECORD_ABSENT`.
- E3 B4 required the custodian's APPROVED review on the exact head before the merge. No review from `SoullabCovenant` exists on any head, so B4 was not satisfied (#1913 comment 7467160734).
- **The two verifier reasons have different causes:**
  - `CUSTODY_APP_UNCONFIGURED` was expected, because the App identity was not yet on the base.
  - `CHAIN_NOT_SATISFIED_AT_MERGE` reflects the missing custodian review.

## Adjudication
> **CAE-01 ADMISSION EXCEPTION, not a CAE-01 bootstrap admission.**

## Subsequent state
- The record this PR activated, `cae-founder-interim-01` (`SoullabCovenant`), is now `superseded` on canonical by `cae-founder-interim-gate-01`. The stated reason is that the founder holds no credentials for `SoullabCovenant` (`docs/canon/CANONICAL_ADMISSION_CUSTODIANS.json`).
- The cure named on #1913 was a confirmation posted as `SoullabCovenant`. It cannot now be given. This record therefore stands on the founder's attribution and the supersession, not on that cure.
- The `exclusive_control_assertion` text in the superseded record refers to a review that does not exist. The record is no longer active, so it grants no authority.

## Consequence
- No deployment is authorized by this record. The #1938 HOLD is unchanged.

## What this record does not claim
It does not claim that the superseded record's activation assertion was ever satisfied.
