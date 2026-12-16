# `WRITERS-STUDIO-C6-CUSTODY-R2R1R2` — ✅ CLOSED / ADMITTED

**Date of record:** 2026-12-16
**Standing:** CLOSED · ADMITTED TO CANONICAL · ⛔ no further act authorized by this closure

---

## 1. What was admitted

| | |
|---|---|
| Candidate (witnessed SHA) | `6355dc7a6055d9bd08bdf0f6cafce5fb7098c014` |
| Admitting merge | `81b39f19b` — *merge: reconcile R2R1R2 to current canonical `fa5274fd9`* |
| Admission base | `fa5274fd9` (canonical advanced from `4ef9a1988` during the witness, via PR #1460 — Editorial Reading A0) |
| Canonical at this reading | `32d02fe32ffeb24135c4ff15da1122a9beda7fb0` |
| Relation | `merge-base(6355dc7a6, 32d02fe32) = 6355dc7a6` — the candidate **is** the merge base; 0 ahead, 3919 behind |

⭐ The candidate is an ancestor of canonical. The lane was admitted lawfully and is closed.

## 2. The two corrections, as delivered

**(A) The writer's editing scope travels with the editorial turn.**
`app/writers-studio/rebuild/RebuildStudioClient.tsx:1119` — `sendBoundEditorialTurn` carries
`{ latitude: editLatitude, mayRemoveParagraphs, mayProposeImmediately }`, and those three values are in
the callback's dependency array. A later lane added the `E1` posture parameter beside it
(`readCurrentSanctuaryPosture()`), which does not disturb this correction.

⛔ The original defect was never an over-permission failure — an omitted scope is read server-side as
the *most protective* setting. It was worse: the three controls stayed destructured and stayed
rendered while the turn stopped carrying them. ⭐ **A control the writer moves that changes nothing is
a false control**, and `WS-EDITORIAL-SCOPE-01` exists so those settings govern what MAIA may propose.

**(B) `C6R2-14` anchored to the closed C6 lineage.**
`tests/constitutional/writers-studio/convergenceC6.ts:272–290` — the check no longer diffs
`d519f5165..HEAD`. It pins the closed lineage tip `cf51c9f2f` and carries an explicit presence test
(MERGE_HEAD during a reconciliation, ancestor after admission), so **absence reports as absence
rather than passing vacuously** — the `I1` minter-guard defect class, avoided by construction.

## 3. Standing verification re-executed at this reading

Against canonical `32d02fe32`, running the check's own two commands:

```
git merge-base --is-ancestor cf51c9f2f 32d02fe32      → c6LineagePresent = TRUE
git diff --name-status d519f5165..cf51c9f2f -- \
  database/migrations app/api/writers-studio/editorial \
  lib/manuscript/revisionAuthorization lib/manuscript/proposalChain
  → M  app/api/writers-studio/editorial/adoption/route.ts
```

`/^(A|C|R)/` excludes `M` → `newSubstrate.length === 0` → **`C6R2-14` PASS.**

⭐ And **not vacuously**: the check found a real delta, classified it as a modification of an existing
seam, and let it through. That is exactly the ratified law it carries — *existing seams may tighten,
but C6 created no new route, table or substrate.*

## 4. The five-gate witness was spent

The admitting merge records that the gates were re-run on the reconciled descendant rather than
carried forward from the witnessed SHA:

> *"Under the exact-freshness rule currently in force the five gates are nevertheless re-run here, and
> the per-gate evidence-closure exception that might one day make such a witness portable is
> deliberately not invented by this lane."*

⭐ The exception was declined rather than invented. The witness was spent in a separate session; this
record does not restate its per-gate results, which belong to that session's evidence.

## 5. ⚠️ A withdrawn reading, recorded rather than buried

Earlier in this session a review reported that the candidate sat on **orphaned history**, that
`cf51c9f2f` was **not an ancestor of canonical**, and that `C6R2-14` was therefore **dead in canonical
and would crash rather than report**. ⛔ **All of that is withdrawn.**

Cause: this container's checkout was a **shallow clone** (`is-shallow: true`, 8 grafted boundaries).
Every ancestry result read off it was a graft artifact — absent merge-bases, phantom roots,
unreachable anchors, a meaningless ahead/behind count. The readings were corrected only after
`git fetch --unshallow`.

⭐ **Operative lesson, worth more than the finding it replaces: in a shallow clone, ancestry is not
merely incomplete — it is confidently wrong, and it fails in the direction of reporting lawful history
as unrelated.** Verify `git rev-parse --is-shallow-repository` **before** reading any ancestry,
reachability or merge-base result as evidence. A custody conclusion drawn from a shallow clone is
⛔ instrument failure / no evidence, never a finding about the repository.

The wrong reading is recorded here so it cannot be re-derived from the same checkout and mistaken for
a new discovery.

## 6. Routed out — ⛔ no lane opened, ⛔ not repaired

`tests/constitutional/founder-workspace/b6r1r1-matrix.mjs:183` performs an unguarded
`git show 6a77f05fca:scripts/builder/jarvis-runtime-pipeline.mjs`. After unshallowing, `6a77f05fca` is
**genuinely unresolvable** — not truncated, unknown — and is not an ancestor of canonical, so a
canonical checkout cannot run the B6R1R1 matrix: it throws rather than reporting. If that commit lives
only on an unmerged branch, then a constitutional check depending on unmerged history is itself the
defect.

⛔ That is JARVIS / founder-workspace territory. ⭐ *The lane that finds a defect does not thereby own
it* — this record names it and stops.

## 7. Non-authorizations

```
deployment            NOT AUTHORIZED
production            UNTOUCHED
merge                 NOT AUTHORIZED
A1 / new Studio       NOT OPENED BY THIS ACT
b6r1r1 repair         NOT AUTHORIZED
```

⛔ This closure establishes no facet UX, no Editorial Reading standing, no synthesis, no ranking and no
production readiness. It records one thing: the R2R1R2 custody repair is in canonical, and the
instrument it repaired is passing there.
