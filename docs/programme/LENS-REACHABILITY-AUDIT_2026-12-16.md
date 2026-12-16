# Lens reachability audit

Read-only, against canonical `32d02fe32`. ⛔ No repair made, none authorized.
No production or database read: every claim below is code-path, except where
marked.

## Why this was asked

The developmental vocabulary has grown from seven lenses to nine — `overview`
and `themes` were added since 2026-09. The question was whether all nine are
genuinely reachable by a member, or whether the four member-facing categories
seen in the Develop mockup are a lossy projection that hides five of them.

## ✅ The projection fear was unfounded — there is no projection

```ts
DevelopRoom.tsx:73
const lensLabel = (lens) =>
  lens === 'development' ? 'Movement' : lens.charAt(0).toUpperCase() + lens.slice(1);
```

Total and injective: every lens maps to its own capitalised name, with exactly
one rename. The four categories in the mockup were **the four lenses that
happened to carry findings**, never a taxonomy. ⭐ No mapping table is needed
and none exists.

Both rooms enumerate a source list rather than a literal one:

```
DevelopRoom.tsx:902          LENS_ORDER.map(...)              9
RebuildStudioClient.tsx:1955 DEVELOPMENTAL_LENSES.map(...)    9
```

⭐ **The September obligation did its job.** It was written as *"reachable lens
count === LENS_ORDER.length, not a literal 7"*, on the reasoning that a
hand-written list "would silently stop at seven when an eighth lens is added."
Two were added. Because both rooms enumerate dynamically, both arrived
reachable with no further act.

⭐ **And the negative states are honest.** Each card in the rebuild room carries
a four-state status, so a lens that was read and found nothing is distinguished
from one never read, and both from one that failed:

```
badge  <n>   complete, n observations
badge  0     "Complete · no observations"
badge  —     "Waiting in this review" / "No completed reading in this review"
badge  !     FAILED_AT[stage] — and the stages are differentiated, not merged
```

That is better than the audit expected to find.

## 🔴 But the vocabulary now has four different answers to "which lenses count"

| list | n | membership | used by |
|---|---|---|---|
| `DEVELOPMENTAL_LENSES` | 9 | the vocabulary | rebuild room renders · rebuild room **commissions** |
| `LENS_ORDER` | 9 | same set, different order | `runChapterReview` default · Develop room renders |
| `REVIEW_DEVELOPMENTAL_LENSES` | **7** | − `overview` − `themes` | flagship/pc3 commission · **chapter-reviews route gate** |
| editorial pass | **8** | − `overview` | `editorialPassCompletes` |

`REVIEW_DEVELOPMENTAL_LENSES` is derived by filter from the vocabulary and
type-guarded (`Exclude<DevelopmentalLens, 'overview' | 'themes'>`), so it cannot
drift as a *set* — a tenth lens joins it automatically. ⚠️ What it carries is a
bare exclusion of two, **with no recorded reason**. Every comparable exclusion
in this repository carries a paragraph; this one carries none.

## 🔴 The live consequence: a fresh Chapter Review cannot be kept

The chain, each link cited at `32d02fe32`:

1. `RebuildStudioClient.tsx:666` — `const asked = lenses ?? DEVELOPMENTAL_LENSES`
   → a fresh review commissions **nine**.
2. `chapterReview.ts:88` — every lens lands in `readingIds` **or** `failures`;
   none is skipped.
3. `RebuildStudioClient.tsx:700` — `saveChapterReviewManifest(…, { readingIds, failures })`
4. `chapterReviewManifest.ts:38` — POST `/api/sovereign/manuscripts/:id/chapter-reviews`
5. `route.ts:140-153` — `completed` takes one entry per reading **and** one per
   failure, then:

```ts
if (completed.size !== REVIEW_DEVELOPMENTAL_LENSES.length
    || REVIEW_DEVELOPMENTAL_LENSES.some((lens) => !completed.has(lens))) {
  return NextResponse.json({ refusal: 'incomplete_lens_accounting' }, { status: 409 });
}
```

Run against the real constants:

```
gate: completed.size=9 vs required=7
route refuses with 409 incomplete_lens_accounting: true
```

**So the member sees nine lenses read, and the run is never persisted.** The
findings hold for the session; `rehydrateChapterReview` on return finds nothing.

⚠️ **The refusal name is the opposite of what happened.** `incomplete_lens_accounting`
fires here because the accounting was **too complete** — nine lenses accounted
for where seven were expected. A reader of that 409 would look for a missing
lens.

⭐ The flagship/pc3 callers pass `REVIEW_DEVELOPMENTAL_LENSES` explicitly
(`P4R1ReviewController.tsx:371`, `Pc3LiveReviewHost.tsx:197`), so they satisfy
the gate. **The gate and its two deliberate callers agree; the rebuild room was
never brought along.** This is drift between subsystems, not a careless route.

## ⚠️ Unguarded

`incomplete_lens_accounting` appears in exactly three places — the route that
raises it and the two lines of `wholeReview.ts` that declare it. **No test
exercises it.** Nothing would have caught the day `overview` and `themes`
entered the vocabulary and the two paths diverged.

## Smallest repair boundary — stated for ruling, ⛔ NOT authorized

Three candidates. The right one depends on a question only the founder can
answer: **are `overview` and `themes` excluded from Review because they are not
finding-producing lenses, or because nobody updated the contract when they were
added?** That is the whole of it, and nothing should be built before it is
answered.

1. **If the exclusion is principled** — the rebuild room should commission
   `REVIEW_DEVELOPMENTAL_LENSES`, like its two siblings, and render nine cards
   with `overview` and `themes` in an honest *not part of a chapter review*
   state rather than `—`. One line at `:666`, plus a state.
2. **If the exclusion is stale** — the filter goes, the gate becomes nine, and
   the two pc3 callers drop their explicit argument.
3. **Either way** — the refusal name should stop asserting incompleteness it has
   not established, and one obligation should assert that what the room
   commissions is what the gate requires. ⛔ Neither list should be edited to
   match the other without (1) or (2) being decided first.

## Evidence classes

- **code-path** — every line cited, at `32d02fe32`.
- **computed** — the gate arithmetic, run against the real imported constants.
- **runtime/database** — ⛔ **none read.** Whether a member has hit this 409 in
  production is unmeasured here.
- **inference** — that `completed.size` reaches 9 in practice. It follows from
  the loop at `chapterReview.ts:88`, where every lens lands in one bucket or the
  other; not witnessed against a running server.

## Standing

```
nine lenses reachable in both rooms        ✅ CONFIRMED
member-facing projection                   ✅ TOTAL · no mapping table exists
negative states (read-and-empty vs unread) ✅ HONEST
lens-list drift                            🔴 FOUR LISTS · 9 · 9 · 7 · 8
fresh Chapter Review persistence           🔴 REFUSED 409 · code-path
exclusion of overview/themes               ⚠️ NO RECORDED REASON
guard                                      ⛔ NONE
repair                                     ⛔ NOT AUTHORIZED
```
