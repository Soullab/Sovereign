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

## ⭐ RESOLVED — the exclusion is deliberate, and the reason is legible

The audit first posed this as a founder question. It is not one: the history
answers it, once the clone is deepened (this container's clone was shallow at
513 commits, which is also why an earlier reading of this record called
canonical "rewritten" — ⛔ it was not, and that sentence was wrong).

**One commit did both.** `aecc799a73`, 2026-10-02, *"feat(writers-studio): make
chapter reading the Develop front door"*:

```
contract.ts:42        adds 'overview' and 'themes' to DEVELOPMENTAL_LENSES
wholeReview.ts:22     writes Exclude<DevelopmentalLens, 'overview' | 'themes'>
```

The two lenses were introduced **and** excluded from the chapter-review contract
in the same act. Nothing went stale.

And the reason is already written, in the lens meanings themselves:

```
overview   "a first whole-chapter impression BEFORE choosing a deeper lens"
themes     "what recurs, where it recurs, and how its presence changes
            ACROSS THE WORK"
```

⭐ Both exclusions are principled, on different grounds. `overview` is the
orientation pass that *precedes* lens choice — not a lens whose findings are
counted beside the others. `themes` is **Work-scoped**, so a chapter review
cannot account for it without reading outside its own range.

⚠️ What is missing is only the paragraph at the exclusion site. The reason
exists; it just lives two files away, where a reader of `wholeReview.ts:22`
will not find it.

## Smallest repair boundary — ⛔ NOT authorized

The resolution above settles which boundary is right: the gate and the lens
contract are correct, **and the rebuilt room was never brought along.**

1. **`RebuildStudioClient.tsx:666`** — `asked` should default to
   `REVIEW_DEVELOPMENTAL_LENSES`, as its two sibling callers already pass
   explicitly. One line. ⛔ The gate must not be widened to nine: that would
   make a chapter review account for a Work-scoped lens.
2. **The two excluded cards** should render an honest *not part of a chapter
   review* state rather than `—` ("Waiting in this review"), which today tells
   the member they are waiting for something that will never come.
3. **The refusal name** should stop asserting an incompleteness it has not
   established — it fires on a surplus.
4. **One obligation** should assert that what a room commissions is what the
   gate requires, so the next lens cannot diverge the two paths silently.
5. **The paragraph** belongs at `wholeReview.ts:22`, naming both grounds.

⚠️ There is a second cost beyond persistence, and it is the quieter one: the
room spends real cognition commissioning `themes` — a lens defined as reading
*across the Work* — against a single chapter's section range, every time a
member asks for a chapter reading.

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
