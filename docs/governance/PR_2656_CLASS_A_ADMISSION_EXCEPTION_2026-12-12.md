# PR #2656: CAE-01 audit hardening, admission exception (CAE-01)

**State:** MERGED outside custody, recorded after the fact. **This merge is not a gated admission and must never present as one** (E1 §4.2).
**Owner:** #1913 · **Date:** 2026-12-12

## What reached canonical outside custody

PR #2656 (Class A) hardens the CAE-01 custody instruments. It closes audit items L1 (inert summaries), L2 (verifier markers bound to the run that wrote them), L3 (per-head concurrency, queued rather than cancelled) and H3 (custody checkout pinned to `github.sha`). It changes `.github/workflows/canonical-admit.yml`, `.github/workflows/canonical-custody.yml` and `scripts/canonical-custody/**`.

- Merged 2026-12-12T12:02:26Z at head `d220157a72792e40031ede6ae0381d9416a0e713`. This is an ordinary merge commit, `b3f239a514aee7202d694ed6474e4dd1c57465c7`, with parents `c78c0226d` and `d220157a7`.
- It was merged with the GitHub merge button on the shared founder account (`Soullab`). There was no `canonical-admit` run and there are no `Canonical-Admit-*` trailers.
- The account is shared by the founder and agent sessions, so the merge actor cannot be attributed further from the record. The session that built #2656 states it did not merge it. The CAE-01 window session did not merge it either. Its `update-branch` call about a minute later returned 422 and changed nothing.

## The gated path that was attempted

- **Window 8 opened.** The founder's own words, in session, were "Open the window" (2026-12-11). Window 8 then opened for #2656 at `d220157a7` (#1913 issuecomment-7634437796).
- **Run dispatched, never approved.** `canonical-admit` run 48874272396 was dispatched at 20:58:09Z, after every required check was green. It was not approved by 22:00Z. It was cancelled the next morning so it could not be approved outside a window (#1913 issuecomment-7650664225).
- **Intent stated, merged by button.** On 2026-12-12 the founder asked the #2656 session to fix the PR so it could merge. The merge by button followed within the same hour.

## Detection

- Post-merge verifier run 48971857293 raised an exception on #1913 (issuecomment-7651218608).
- Reasons: `NOT_ADMITTED_BY_CANONICAL_ADMIT` and `CHAIN_NOT_SATISFIED_AT_MERGE`.
- Custody chain at merge: `INSTRUMENT_ERROR · GATE_EVIDENCE_UNAVAILABLE`.
- `FOUNDER_INTERIM_CUSTODY: not independent concurrence`.

This record answers that detection. It does not convert the merge into an admission.

## Authority

- **Intent to merge.** The founder stated it in session. The founder also authorized this record ("fix it", 2026-12-12, in the CAE-01 window session).
- **What was not given.** No founder approval of a `canonical-admission` deployment exists for #2656. The custody gate was not satisfied.

## What this does and does not establish

- **It establishes** that the #2656 code is on canonical from `b3f239a51`. The new rules (L1, L2, L3, H3) govern every admission from then on.
- **It does not establish** that #2656 passed the founder-approval gate, or that the hardened instruments work end to end. That is first shown by the next real gated admission: it must dispatch, be approved by user 7103224, merge with trailers, and produce a verifier record with no exception.
- It authorizes no deployment. The release hold on #1938 stands.

## Ends

This exception covers #2656 only. Later Class A PRs go through the gate.
