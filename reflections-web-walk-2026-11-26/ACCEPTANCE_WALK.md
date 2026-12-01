# Reflections Life Web step 1: acceptance walk, 2026-11-26

**Release candidate:** `feature/reflections-web-step1-main-20261126` at `b19a048c8` (Soullab/Sovereign#2424). Open, not merged, not deployed.
**Roadmap wording:** Soullab/Sovereign#2434 (open). The Web stays **Designed**.
**Standing:** engineering walk on a local dev build with a synthetic test member. This is **not** the member/device witness that the contract requires before the Web can count as Live.

## Setup
- Local dev server on the Mac Studio, run from the release-candidate worktree against the local PostgreSQL.
- A synthetic test member (`webwalk-test`):
  - 60 Reflections across sources and elements, 3 of them archived;
  - 4 crossings out (Reflection → Change), 1 inbound from Divination whose source no longer exists, and 1 crossing from an archived Reflection;
  - 3 Keep items.
- No real member data was read or shown.
- Viewports: desktop at 1280×860 and phone emulation at 375×812.

## The walk
| Step | Desktop | Phone |
|---|---|---|
| Home → Here · Now → Reflections doors | ✅ (01) | ✅ inside the "Here · Now" disclosure (10) |
| Gems is the default arrival; archived excluded (57 of 60) | ✅ (02) | ✅ |
| Gems → Web | ✅ (03) | ✅ vertical river (11) |
| Select a gem → detail and thread | ✅ after fix (04) | ✅ after fix (12) |
| Then/Now scrubber; detail follows the moment | ✅ (05) | ✅ |
| Return to this Reflection → Back | ✅ after fix (06) | ✅ |
| Follow a thread into Changes; the Change shows its source | ✅ (07) | ✅ |
| Keep → choose an elemental lens → return | ✅ after ruling A (08, 09, 15) | ✅ layout (13) |
| Leave and return | ✅ `?view=web` survives reload and Back | ✅ |

## Fixed during the walk (commit `65167aee1`)
1. **Gems could not be selected at all.** A global `svg { pointer-events: none }` rule in `app/icon-fix.css` disabled every gem. Code review missed this; only the walk caught it.
2. **"Back to Reflections" from a Reflection opened on the Web returned to Gems.** The Web now links to the Reflection with `?from=web`, and Back returns to the Web.
3. **Phone layout.** Lane names ran together, the touch area was about 22px, and the detail opened a screen below the river. Lane names now alternate rows, the touch area is larger, and the detail scrolls into view.
4. **`/api/reflections/river` was missing from the access matrix.** Under strict access mode it would have been denied. It is now declared, and a test covers it.

## Technical verification
- **Member isolation.** Both queries are bound to the session member. The route test pins this, and the live check returned only the test member's 57 Reflections.
- **Archived material.** Archived Reflections and crossings from them are excluded, in the test and live.
- **Sanctuary.** The river reads only `reflection_capsules` and `member_facet_crossings`. Sanctuary is refused before a capsule is written (`app/api/capsules/__tests__/keepOpenNonPersistent.test.ts`). The capsule table has no Sanctuary or sealed column.
- **Sealed material.** "Sealed" exists only for manuscripts, not for Reflections, Journal or crossings, so there is nothing sealed for the river to show.
- **Connection pool.**
  - The pool holds 20 connections, and a query waits at most 2 s for one.
  - Unbounded parallel lookups could have exhausted the pool, so they are now capped at 4 (commit `70d1c6fbb`), and a test asserts the peak.
  - These are bounded concurrent queries, not true batching.
- **Large collections.**
  - With 1,000 Reflections and 300 crossings, the route answers in 35–45 ms warm, and 8 simultaneous requests all returned 200.
  - The newest 1,000 are kept, and the truncation note is honest.
  - **Rendering is slow at that size (finding B).** At 57 gems a scrubber move takes about 10 ms.

## Remaining findings for founder decision
- **A. RESOLVED. Founder ruled "tag it" on 2026-11-26 (commit `c663a0612`).** Keeping a lens response now records that lens on the item, server-side. This applies going forward: responses kept before the change are not tagged. Original finding: "Look at this another way" records a lens *response* (`member_lens_passes`) but never tags the item (`elemental_lenses`), and the icon reads the tag. Recommended ruling: keeping a lens response also records that lens on the item, using the existing `add_lens` gesture (no new persistence). The icon then means "angles you chose to look through".
- **B. RESOLVED (ruling 2026-11-27, `b19a048c8`).** Above 200 gems the glow is dropped (checked: the filter computes to `none` when dense), and the river redraws once the scrubber pauses while the date answers at once (checked: date updated immediately, river 57 → 23 gems after the pause). Not re-measured at 1,000 gems. Original: **Rendering near 1,000 gems.** One scrubber move took 9.3 s in the dev build, and dense lanes blur into solid bars (14). Likely cause: a drop-shadow filter on every gem. Recommended fix: drop the per-gem glow above a threshold and defer scrubber renders. The visual change is small, but it touches the approved look.
- **C. RESOLVED (ruling 2026-11-27, `b19a048c8`).** Keep uses deeper tones, each at least 4.5:1 on white; computed colours confirmed on Keep (17). Original: **Element tones on Keep's white cards.** The shared tones were chosen for the dark Reflections room, and earth and air read faintly on Keep's white cards.
- **D. RESOLVED (ruling 2026-11-27, `b19a048c8`).** Journal and Dream ends now read "Journal entry · Nov 12, 2026"; checked live with a synthetic Journal entry whose words did not appear in the payload (16). Original: **Other end's label.** For Journal and Dream crossings, the "label" is the first line of the member's own entry (up to 90 characters). It is shown only to that member, but the Q3 wording says "labels and return links, never copied prose".
- **E. Existing, not introduced here.** `/api/capsules` is also unmapped in the access matrix.

## Experience quality (honest read)
- **Desktop.** The river reads clearly as time, and the threads are legible. With evenly spread test data it still feels closer to a careful chart than a living tapestry: straight lanes, uppercase labels and evenly sized marks. That restraint is what the contract asks for (no size by importance, no inference). Whether it feels alive needs real material and a member's eye, which is the witness still owed.
- **Phone.** The phone layout is usable after the fixes, but the river is long and dense.
