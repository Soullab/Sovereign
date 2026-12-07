# PR #2604: canonical-admit parse repair, admission exception (CAE-01)

**State:** PREPARED, **not yet authorized.** This record becomes a founder exception only when the founder explicitly authorizes the exception merge. Until then #2604 must not be merged. If merged, **it is not a gated admission and must never present as one** (E1 §4.2).
**Owner:** #1913 · **Date:** 2026-12-07

## What would be admitted outside custody

PR #2604 repairs line 3 of `.github/workflows/canonical-admit.yml`. The `run-name` contained ` #`, which YAML reads as the start of a comment. That truncated the value to `${{ format('canonical-admit` and made the whole workflow unparseable. The repair passes `#` as a `format()` argument. The run title stays byte-identical, `canonical-admit #<pr> @ <sha>`, and still matches `ADMIT_RUN_TITLE` in `decision.cjs`. Falsifier GL10 in `scripts/canonical-custody/test/suite.cjs`, which had pinned the broken text, is updated to the repaired text and also refuses any ` #` in that line.

Nothing else changes: no custodian record, decision logic, lint rule, environment, secret or setting.

## Why custody cannot admit it

The only Class A admission instrument is `canonical-admit`, and it is the file being repaired. Since `4945f8982` (#2592, 2026-12-06) GitHub has refused to parse it:
- The founder's dispatch for #2603 on 2026-12-07 returned `HTTP 422 … (Line: 3, Col: 11): The expression is not closed`.
- The workflow has 0 `workflow_dispatch` runs ever. Each push records a 0-job failure run.

No Class A PR, including #2604, can be admitted until this repair lands. This is a bootstrap of the same kind as #2574 and #2592.

## Authority

- The founder, in session, 2026-12-07: "Yes, prepare it". This authorizes **preparing** this PR and this record. **It does not authorize the exception merge.**
- Required before merge: the founder's explicit authorization of the exception merge for #2604 at a named head. Record it here, replacing this section's state, and on #1913.

## What the repair does and does not establish

- **It establishes** that `canonical-admit` can be parsed and dispatched. The founder-approval gate, custody chain, admission fingerprint and post-merge verifier are unchanged.
- **It does not establish** that the gate works end to end. That is first shown by a real gated admission after merge: the dispatch parses, the `canonical-admission` approval is requested of user 7103224, the admit job verifies it, and the verifier finds no exception. All existing caveats stand (`agent_reachable: true`; `FOUNDER_INTERIM_CUSTODY: not independent concurrence`).

## Ends

This exception would cover #2604 only. Later Class A PRs, including #2589, #2602 and #2603, go through the gate.
