# PR #2592: Class A founder-gate bootstrap, admission exception (CAE-01)

**State:** a recorded founder exception. **It is not a gated admission and must never present as one** (E1 §4.2).
**Owner:** #1913 · **Date:** 2026-12-06

## What is admitted outside custody

PR #2592 replaces the founder-interim custodian record `cae-founder-interim-01` (SoullabCovenant, 297414131) with `cae-founder-interim-gate-01`. That record is the founder's account `Soullab` (7103224), whose approval is given on the `canonical-admission` environment of each `canonical-admit` run. The PR also adds that gate to `canonical-admit.yml`, to the decision code and to the verifier.

## Why custody cannot admit it

`canonical-custody` refuses #2592 with `CUSTODIAN_SUCCESSION_GAP`. A change of custodian has to be carried by the outgoing custodian, which here is SoullabCovenant. On 2026-12-06 the founder stated that no sign-in exists for that account. It is also no longer a repository collaborator. The custody chain therefore cannot admit #2592, or any Class A PR, until this change lands. This is a bootstrap of the same kind as #2574 (see `PR_2574_CLASS_A_BOOTSTRAP_EXCEPTION_2026-12-06.md`).

## Authority

- The founder, in session, 2026-12-06:
  - "find another way": the request for a design that needs no second account;
  - "Yes, build it": authorization of the gate design;
  - "Yes, go ahead": authorization of the `canonical-admission` environment, this exception merge, and the first gated admission (#2589).
- The governing records are on #1913: the interim founder custody ruling (issuecomment-7451661511) and the independent workflow check (issuecomment-7467099973).

## What the gate does and does not establish

- **It establishes** that every Class A admission needs an explicit approval of a named `canonical-admit` run, binding a PR number and an exact head SHA. The approval must come from account id 7103224. Every approval is logged, and the post-merge verifier re-checks it.
- **It does not establish** independent concurrence, or that a human pressed the approval. Agents on the founder's machine act as `Soullab` and could approve through the API. The custodian record states this (`agent_reachable: true`). Admissions stay labelled `FOUNDER_INTERIM_CUSTODY: not independent concurrence`.

## Settings acts made with this exception (founder-authorized, "Yes, go ahead")

Environment `canonical-admission`, created 2026-12-06:
- required reviewer: user `Soullab` (7103224);
- `prevent_self_review: false`, `can_admins_bypass: false`;
- deployment branch policy: custom, exactly `clean-main-no-secrets` (policy id 69809975);
- no secrets, no variables.

Before the act, the environments were `canonical-custody`, `Preview`, `Production` and `staging`.

## Ends

This exception covers #2592 only. Later Class A PRs go through the gate. The gate itself ends when a second human custodian or a usable founder-only identity is constituted, by a Class A change admitted through custody.
