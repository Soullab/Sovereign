# PR #2583: Class A Admission Exception

**Date:** 2026-12-06 (recorded 2026-12-07)
**PR:** #2583, `fix(writers-studio): gate starting a Work through Press under Writer admission (#1800 W1)`
**Head:** `8ae28c9091467bc045b80e05d5451c606dd48ab6`
**Merge commit:** `28c85a0e02cbdcd049434afc5b85ab510b30e9a7`
**Standing:** CANONICAL ADMISSION OCCURRED · CUSTODY CHAIN NOT SATISFIED AT MERGE · EXCEPTION RECORDED
**Owner:** #1913 (CAE-01)

## Established facts
- Merged at `2026-12-06T23:29:38Z` by the shared `Soullab` account, with 0 GitHub reviews. Labels: `class-a`, `requires-founder`, `requires-council`. (GitHub API)
- **Attribution:** the founder, asked "Did you merge #2583 yourself?", answered "Yes, I merged it" (#1913 comment 7467873562).
- The verifier comment on #1913 is 7467058871:
  - reasons `NOT_ADMITTED_BY_CANONICAL_ADMIT` and `CHAIN_NOT_SATISFIED_AT_MERGE`;
  - custody chain at merge `REFUSAL · APPROVED_REVIEW_ABSENT`.
- The independent human security acceptance named on #1800 as outstanding was not given before the merge (#1913 comment 7467840198).
- **Code reconciliation (#1913 comment 7467840198):**
  - All five files the PR changed are byte-identical at the runtime-tested head `b869f0f50`, the merged head and the merge commit.
  - The runtime witness on #1800 therefore describes the merged gate code.
  - It does not stand in for the missing security acceptance.

## Adjudication
> **Canonical admission occurred without a satisfied, head-bound custody chain.**

This is a founder-attributed governance admission exception recorded under E1 §4.2. It is not a gated admission and not independent concurrence.

## Consequence
- The gate code is in canonical. No deployment is authorized by this record. The #1938 HOLD is unchanged.

## Remediation (owed)
1. Independent human security acceptance of the merged change, now after the fact.

## What this record does not claim
It does not present the merge as gated, and it does not treat the runtime witness as security acceptance.
