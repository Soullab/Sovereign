# PR #2580: Class A Admission Exception

**Date:** 2026-12-06 (recorded 2026-12-07)
**PR:** #2580, `feat(astro): READING-DESK-01 — My reading, the astrologer's own saved reading`
**Head:** `c5eddeb76164ecb1a493a40392a921f2f31f724d`
**Merge commit:** `4c0d66f68afea8b2cf0341e071aa9c8136098fe7`
**Standing:** CANONICAL ADMISSION OCCURRED · CUSTODY CHAIN NOT SATISFIED AT MERGE · EXCEPTION RECORDED
**Owner:** #1913 (CAE-01)

## Established facts
- Merged by the shared `Soullab` account at `2026-12-06T16:29:02Z`, with 0 GitHub reviews. Labels: `class-a`, `requires-founder`, `requires-council`. (GitHub API)
- The PR body declares Class A, and the head commit carries `Canonical-Class: A`. The change adds a `lib/security/phiAccessors/` accessor (path floor Class A) and a Class B migration. (#1913 comment 7462253185)
- The verifier comment on #1913 is 7460769335:
  - reasons `CUSTODY_APP_UNCONFIGURED` and `CHAIN_NOT_SATISFIED_AT_MERGE`;
  - custody chain at merge `REFUSAL · CLASS_DECLARATION_CONFLICT`.
- **Authority for the merge order:** founder direction on 2026-12-06 to merge #2582, then #2581, then #2580 once CI was green, and to deploy nothing. All PR checks passed on the head, and `--admin` was not used. (#1913 comment 7462253185)
- The Custody App was not yet configured on the base at merge time.

## Adjudication
> **Canonical admission occurred without a satisfied, head-bound custody chain.**

This is a governance admission exception recorded under E1 §4.2. The founder directed the merge; that direction is not a gated admission and not independent concurrence.

## Consequence
- The code is in canonical. The readings migration has not been applied to any real database by this record, and no deployment is authorized by it. The #1938 HOLD is unchanged.

## Remediation (owed)
1. Security review of READING-DESK-01 (R3) before any deployment (#1913 comment 7462253185).
2. A post-facto review of head `c5eddeb76` under the custody that is active when the review is done.

## What this record does not claim
It does not present the merge as a gated admission or as independent concurrence.
