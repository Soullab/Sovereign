# Writer's Studio — MAIA offers and opens a lens through conversation: minimal proposal

**Date:** 2026-12-01 · **Lane:** Writer's Studio owner lane SoullabTech/Sovereign#1800 · **Standing:** `PROPOSED`. Docs only.
⛔ Nothing is built. This authorizes no code, merge, deploy or change to the #1938 HOLD.

**Asked for by:** the founder (Kelly), in session, 2026-12-01: *"Prepare a minimal implementation proposal for MAIA's ability to offer and open appropriate manuscript lenses through natural conversation."*

**Evidence class:** code-read of canonical `88cac9ba8`. No runtime trace and no browser walk of the proposed behaviour (it does not exist yet).

## 1. The broken crossing

The standing founder rule for Develop (recorded 2026-11-09, `lib/writersStudio/developAskable.ts`) is that every capability on the stage is reachable by asking MAIA, as an offer the writer clicks. One defect has been open against it since 2026-11-11:

> `lenses` — "MAIA cannot yet offer a specific lens page as a clickable action; the ways row is the only route."

Stated as a crossing: **the writer asks MAIA for a way of looking → a lens opens beside the chapter.** Today that crossing does not exist. The writer has to leave the conversation and press a button in the row above the chapter.

## 2. What already exists (recovered, not to be rebuilt)

| Piece | Where | State |
|---|---|---|
| The lens pages themselves | `DEVELOP_FIELDS` in `app/dev/writers-studio-pc3-live/P4R1DevelopView.tsx:71` (Development, Structure, Arc, Themes, Voice, Coherence, Continuity, Reader) | Built |
| Opening a lens | the ways row calls `props.onField(key)` (`P4R1DevelopView.tsx:3475`) | Built |
| MAIA's offers, performed only by the writer's click | `lib/writersStudio/studioActions.ts` (`[[studio:<id>:<param>]]` markers parsed from her reply; one offer per reply) | Built |
| MAIA *reading* through a lens | `[[studio:read-chapter:arc]]` (`studioActions.ts:116`) | Built |
| In-Develop navigation offers that write nothing | `show:<place>` and `go-chapter:<id>` (`P4R1DevelopView.tsx:2201-2207`) | Built |

So MAIA can already read a chapter through a lens, and can already move the writer around Develop. The only missing piece is an offer whose click opens a lens page.

## 3. The smallest repair

One new navigation offer, modelled exactly on `show` and `go-chapter`. No new storage, no new primitive, no model change.

1. **`studioActions.ts`** — add the action id `open-lens`, surface `work-conversation`, with a required parameter. The parameter is accepted only if it is one of `DEVELOP_FIELDS` other than `overview`. Anything else produces no button, as an invented chapter id does today.
2. **`WorkConversation.tsx`** — add `{ id: 'open-lens'; field }` to `StudioAct`, and label the button with the Studio's own name for that lens ("Open Structure").
3. **`P4R1DevelopView.tsx` `studioAct`** — one branch beside `show`: call the same `props.onField(field)` the ways row calls, and answer "Structure is open beside your chapter. Back to the reading returns."
4. **`developAskable.ts`** — `lenses` moves from `defect` to `offer: open-lens`.
5. **`studioGuide.ts`** — the lens entry stops saying "MAIA cannot open a lens for the writer" and says she can offer it. The test that pins that sentence changes with it.

Rough size: about 40 lines of product code across three files, plus tests.

## 4. "Appropriate" lenses — the constraints that keep this writer-directed

- **Only the click opens it.** MAIA's marker produces a button. Nothing opens by itself, including when the writer's wording is unambiguous.
- **MAIA offers a lens in answer to what the writer asked**, when the request names or plainly implies a way of looking ("how does this chapter hold together?" → Coherence). She does not choose the writer's lens for them or rank lenses. *(See ruling 1.)*
- **One offer per reply.** The existing parser already keeps only the first marker.
- **Opening a lens reads nothing and writes nothing.** It is navigation. Her reading stays the separate `read-chapter` offer with its own consent.
- **Sanctuary is unchanged.** MAIA is not told about offers in Sanctuary today; this adds none there.
- **Only real lenses.** The parameter is checked against the Studio's own list before a button appears.

## 5. Tests, including the ones that must be able to fail

- A real lens parses to an offer; `overview`, a made-up lens and a missing parameter produce **no** button.
- The click calls the same handler as the ways row (the lens that opens is the one named).
- `developAskable`: the open-defects list is empty and the doorway rule passes — this is the check that is red today.
- The guide entry names the control exactly as on screen.
- Sanctuary: the action is absent from what MAIA is told.

## 6. Acceptance (F6 writer walk; the walk outranks the tests)

On the local walk harness with real MAIA and a fictional Work: ask, in ordinary words, to look at a chapter's structure. MAIA answers and offers **Open Structure**. Nothing opens until the click. After the click the lens is beside the chapter and **← Back to the reading** returns. Ask for something that is not a lens: no button appears and she says what she can offer.

## 7. Rulings needed before any build

1. **May MAIA suggest a lens the writer did not ask for?** Recommended: no. She offers a lens only in answer to the writer's own request; unprompted suggestion risks steering editorial attention.
2. **Is Themes included?** It opens its own room, not a pane. Recommended: yes, through the same offer.
3. **Go-ahead to build**, as a branch and pull request only, under this lane.

## 8. Not in this proposal

Choosing a lens by inference, opening anything without a click, new lens content, changes to what MAIA reads, and anything outside Develop.
