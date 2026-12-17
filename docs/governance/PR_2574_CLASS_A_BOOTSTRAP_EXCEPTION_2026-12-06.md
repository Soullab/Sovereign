# PR #2574 — Class A founder bootstrap admission exception

**Date:** 2026-12-06
**PR:** #2574 — CANONICAL-ADMISSION-ENFORCEMENT-01 E3 (`canonical-custody` implementation)
**Canonical merge commit:** `001814b6d0de28d984160a4f5ef014a0d410f186` (head `54ee092dbdf6dd1f3fc2b49645d0c40a32d4968b`)
**Owner record:** #1913
**Purpose:** keep a visible factual record, so that this admission does not become silent precedent and is never read as a gated admission.

## Event — established facts

- PR #2574 declared **Class A**. It carried the labels `class-a`, `requires-founder` and `requires-council`.
- It was authored by `Soullab`.
- Draft-state changes, all by `Soullab`:
  - `ready_for_review` at 2026-12-06T13:10:33Z;
  - `convert_to_draft` at 13:21:47Z;
  - `ready_for_review` at 13:30:46Z.
- GitHub records it as **merged by `Soullab` at 2026-12-06T13:37:15Z**.
- GitHub's review list for #2574 contains **zero reviews**, from any identity.
- **The Founder attributed the merge to themselves** in the #1913 assessment session ("Yes, I merged it"). It is recorded on #1913 at issuecomment-7458476922.
- At 13:37:18Z, the post-admission verifier introduced by #2574 ran on the push and **failed**. It posted the marker `cae-verifier-failed:001814b6d` on #1913 (issuecomment-7458314365).

## Governing law in force at the time

- **E1** (`docs/programme/CANONICAL-ADMISSION-ENFORCEMENT-01_E1_FAIL_CLOSED_ADMISSION_DESIGN_2026-09-23.md`) §4.2: a bypass is never concurrence, and never presents as a gated admission.
- **E3/E3R1** and the founder rulings recorded on #1913:
  - issuecomment-7451390617 (E3);
  - issuecomment-7451494159 (E3R1);
  - issuecomment-7451646766 (rulings 1–6);
  - issuecomment-7451661511 (interim founder custody, and implementation authorized).
- **The bootstrap order planned in E3 §6 and in #2574's own body:**
  1. App and protected environment;
  2. custody confirmation of the founder-only identity;
  3. review from the founder-only identity on the exact head;
  4. manual merge, recorded as `CAE-01 BOOTSTRAP ADMISSION`.
- Steps 1–3 had not occurred when #2574 merged.

## Classification of the event

```text
standing   FOUNDER BOOTSTRAP ADMISSION — EXCEPTION
           not a gated admission
           not founder_interim custody (no review from the founder-only identity)
           not independent concurrence
```

This record does **not** assert:
- that the engineering work is defective;
- that the merged instrument should be reverted;
- any intent beyond the Founder's own attribution.

The material distinction:

> **The instrument that enforces Class A custody was itself admitted without the custody it enforces.**

The gate cannot authorize its own installation (founder requirement, E3 §6, T7). This record keeps that true in history.

## Runtime standing

- #2574 changed only `.github/workflows/`, `scripts/canonical-custody/`, `docs/canon/CANONICAL_ADMISSION_*`, one `docs/programme/` census document and `package.json`. **It carries no application runtime code.**
- `canonical-custody` is **not** a required context. No custody App or key exists, so the merged workflows gate nothing yet.
- The environment `canonical-custody` was auto-created at 13:43:59Z by a scheduled run. It held no secrets. It was then restricted to `clean-main-no-secrets` with admin bypass off (#1913, issuecomment-7458466500).

## Consequence

The merge is historical fact. A later custody review may affirm the instrument, but it cannot make this admission compliant at the time it occurred, or rewrite it as a normal Class A pass.

## Remediation

1. Complete the bootstrap in order (#1913, issuecomment-7458476922):
   - App under the founder-only account;
   - environment secrets;
   - custody confirmation;
   - activation PR reviewed from the founder-only identity on its exact head, while the check is not required;
   - `custody.cjs readiness` = READY;
   - settings act pinning `canonical-custody` to the App's id, with a before/after witness.
2. After activation, the founder-only identity should review the admitted tree of #2574 (`001814b6d`) post-facto and record whether the instrument is affirmed, amended or reverted.
3. Until a second human custodian is appointed, every Class A admission under `founder_interim` remains labelled `FOUNDER_INTERIM_CUSTODY: not independent concurrence`.
