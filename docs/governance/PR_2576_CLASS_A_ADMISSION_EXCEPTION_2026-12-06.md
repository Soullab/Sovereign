# PR #2576: Class A Admission Exception

**Date:** 2026-12-06 (recorded 2026-12-07)
**PR:** #2576, `fix(writers-studio): on return, the last conversation is offered, not dropped, when nothing of it can be undone (Unit 2)`
**Head:** `9b56532bc90b59959aa0e58aec5267c59265d27b`
**Merge commit:** `74c49472a1a1840d40841e7b610e5f31411d9ff5`
**Standing:** CANONICAL ADMISSION OCCURRED · CUSTODY CHAIN NOT SATISFIED AT MERGE · EXCEPTION RECORDED
**Owner:** #1913 (CAE-01)

## Established facts (GitHub API)
- Merged by the shared `Soullab` account at `2026-12-06T13:54:19Z`, with 0 GitHub reviews.
- Labels at merge: `class-a`, `requires-founder`, `requires-council`.
- The verifier comment on #1913 is 7458547433, raised automatically by `canonical-custody-verify`:
  - reasons `CUSTODY_APP_UNCONFIGURED` and `CHAIN_NOT_SATISFIED_AT_MERGE`;
  - custody chain at merge `REFUSAL · CLASS_DECLARATION_MISSING`.
- The Custody App was not yet configured on the base at merge time, so no Class A admission could then satisfy the gated chain.
- **Attribution:** not established on the record. The shared account does not identify a person.

## Adjudication
> **Canonical admission occurred without a satisfied, head-bound custody chain.**

This is a governance admission exception recorded under E1 §4.2. It implies no bad faith and no engineering defect. Later technical evidence does not retroactively satisfy the custody law.

## Consequence
- The change is in canonical. No deployment is authorized by this record. Production release holds, the #1938 HOLD included, are unchanged.

## Remediation (owed)
1. Attribution of the merge, from the founder.
2. A post-facto review of head `9b56532bc` under the custody that is active when the review is done.

## What this record does not claim
It does not present the merge as a gated admission, a bootstrap admission or independent concurrence.
