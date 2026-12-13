# PR #2656: audit hardening L1, L2, L3, H3 — founder merge outside custody (CAE-01)

**State:** MERGED as a founder merge, outside `canonical-admit`. **It is not a gated admission and must never present as one** (E1 §4.2).
**Owner:** #1913 · **Date:** 2026-12-12

## What was merged outside custody

PR #2656 (Class A, `Canonical-Class: A`) closes the remaining findings of the independent audit of the custody workflows (#1913 issuecomment-7467099973):
- **L1:** PR-controlled strings in check summaries and merge messages are rendered inert (`plain()`, `codeSpan()`).
- **L2:** verifier markers on #1913 suppress a record only when the verifier run that wrote them carries the exact run-binding line.
- **L3:** `canonical-custody.yml` concurrency is one group per head plus one sweep group, queued and never cancelled.
- **H3:** every App-key custody checkout pins `ref: ${{ github.sha }}`.
- H2 had already been closed by #2592.

Head `d220157a72792e40031ede6ae0381d9416a0e713`. Local evidence at that head: suite 331/331, mutants 202/202 killed, `node --test` 8/8.

## Route

1. **Admission window 8** was opened on the founder's own "Open the window" on 2026-12-11 (#1913 issuecomment-7634437796).
   - `canonical-admit` run 48874272396 was dispatched at 20:58:09Z, after all required checks were green.
   - The `canonical-admission` deployment was not approved within the window. The run was cancelled and the window closed with #2656 **not admitted** (issuecomment-7650664225).
2. **2026-12-12, in the session that prepared #2656**, the founder wrote: "fix the … PR so it passes and can merge".
   - The session answered that the red `canonical-custody` result is the designed state until admission, and that no code change could turn it green.
   - It relayed the founder's words verbatim to the window coordinator. It also named the two routes: a new window approved in `canonical-admission`, or the ordinary merge button, which bypasses custody and is recorded as an exception.
3. **Merged 2026-12-12T12:02:26Z** with the ordinary merge on the shared Soullab account, at head `d220157a7`. Merge commit `b3f239a514aee7202d694ed6474e4dd1c57465c7`.
   - The founder then reported "merged" in that session.
   - Neither the preparing session nor the window coordinator merged it. The coordinator's update-branch attempt about a minute later returned 422 and changed nothing.
   - The coordinator recorded it as a founder merge, as with #2632.
   - The merge carries no `Canonical-Admit-Run`, `Canonical-Custody-Approver` or admission-fingerprint trailers.

`canonical-custody` was not a required check at the time (no repository ruleset existed). That is why GitHub offered the merge button: "Able to merge · some non-required checks are failing".

## Detection

The post-admission verifier recorded the merge as an exception, as designed:
- run 48971857293 (conclusion `failure`, because an exception was found);
- #1913 issuecomment-7651218608;
- reasons `NOT_ADMITTED_BY_CANONICAL_ADMIT`, `CHAIN_NOT_SATISFIED_AT_MERGE`;
- custody chain at merge `INSTRUMENT_ERROR · GATE_EVIDENCE_UNAVAILABLE`;
- labelled `FOUNDER_INTERIM_CUSTODY: not independent concurrence`.

This record is the exception record that comment asks for.

## What it does and does not establish

- **It establishes** that the #2656 code is on `clean-main-no-secrets` from `b3f239a51`, and that the custody workflows now run it (`ref: ${{ github.sha }}`).
- **It does not establish:**
  - that the hardening works at runtime. That is first shown by the next ordinary custody evaluation, verifier run and gated admission after `b3f239a51`.
  - any custody standing for this change: it was not reviewed, approved or admitted through the gate.
- All existing caveats stand: `agent_reachable: true`; `FOUNDER_INTERIM_CUSTODY: not independent concurrence`.

## The gap this exposes

Any Class A PR can be merged with the button while `canonical-custody` is not a required check. Closing that gap is a founder-only setting: #2592 PR body, step a4, a ruleset requiring `canonical-custody` pinned to App 6086877 with no bypass actors. This record does not perform or authorize it.

## Ends

This record covers #2656 only. #2632 (merged 2026-12-08 as `23f26255b`, outside `canonical-admit`) needs no record: it was declared Class C, and the verifier passed on it (run 48088354366, no exception).
