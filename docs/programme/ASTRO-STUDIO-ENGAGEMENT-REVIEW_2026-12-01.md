# Astrology Studio — Founder Methodology and Continuous Engagement Review

**Date:** 2026-12-01 · **Lane:** ASTRO-PRO-04 (Soullab/Sovereign#1893) · **Status:** PROPOSED — for founder review. Not a ruling, not canon, not an implementation authorization.

**Custody.** Built from the founder's 2026-12-01 practitioner/beta-member walkthrough (transcript supplied in session) and the repository. The transcript and the member's chart stay in restricted custody: this document carries no member name, birth data or chart placement. Teaching examples below are the founder's words or generic.

---

## 0. Where things stand (verified, 2026-12-01)

| Layer | State |
|---|---|
| Canonical branch | `clean-main-no-secrets` @ `4fe020c1a` (this worktree's base) |
| Owner record | ASTRO-PRO-04, Soullab/Sovereign#1893; continuity #1982 |
| Holds that stand | #1817 R4F (chart passages beyond authorized conversation), one-time natal sharing, #1894, #1793, pricing under `STUDIO-A-LA-CARTE-01` R1 |
| Production | Last recorded deploy `fb9e5dd7c` (2026-11-25), not device-witnessed (per #1893, 2026-11-30). None of the work below is deployed. |
| This lane's work | Branch `feature/astro-studio-maia-knowledge`. Commit `1cdefffe3` (knowledge bundle). Further work **uncommitted** in the worktree (focus, highlighting, voice, dignity). Neither merged nor deployed. |

Standing scale used below: **exists → implemented (code) → tested (unit) → witnessed (model/runtime) → merged → deployed → founder-accepted.**

---

## 1. Founder methodology (extracted, source-attributed)

Source: the founder's teaching in the 2026-12-01 walkthrough (W), reconciled with *Elemental Alchemy* (EA, authorized corpus, SHA-256 `f57f17e6…`) and the Spiralogic house wheel (`lib/astrology/spiralogicHouseMapping.ts`, ruled "Mine, teach it" 2026-12-01). Items marked **(W only)** are not yet in any canon document and need founder confirmation before MAIA teaches them as Soullab method.

### 1.1 The archetypal grammar
| Element | Founder teaching | Source |
|---|---|---|
| Planet | The archetype — who is present | W |
| Sign | The archetype's personality — how it expresses; "very individual" for each person | W |
| House | The area of life where the archetype is most active | W |
| Aspect | Relationship between archetypes (the review's extension; the founder walks aspects "planet to planet… like going through the whole tarot deck") | W (implied) |
| Archetypes | "As many as grains of sand"; the chart represents ~12–15 fundamentally Western ones, which suits a mostly Western clientele | W |

### 1.2 Archetype names given in the walkthrough (W only)
- Venus — **Queen of Hearts** ("how you show up in the world from a heart level")
- Moon — **High Priestess**
- Pluto — transformational awakening ("snap you out of this"); in Libra, toward balance; in Scorpio, showing people where they are stuck
- Saturn / Capricorn — mission ("what is your mission… what are you up to here")
- The Fool / jester — used as the teaching example of the high/low polarity

Everything else (Sun, Mercury, Mars, Jupiter, Uranus, Neptune, Chiron, Nodes) must come from existing founder material or a founder review, not from the model.

### 1.3 Reading order (W)
1. **Nodes first** — South Node "where you're coming from", North Node "where you're heading across lifetimes" (reincarnation offered as an optional frame). Some practitioners stop here; it is a complete reading in itself.
2. **Personality** — e.g. the first house and planets there.
3. **Planet by planet, house by house, aspect by aspect** — at the member's pace.
4. **Empty houses** — normal; look for the house's *native* sign and planet (for the 4th: Cancer and the Moon) wherever they sit in the chart.
5. **What the person wants to focus on** leads; the practitioner "doesn't predetermine".

### 1.4 Spiralogic movements (W, reconciled with EA)
| Phase | Founder words (W) | EA | House wheel |
|---|---|---|---|
| Cardinal | Vector, arrow; "something is pulling you into the element"; waking up | Initiating — rajas, sulfur | vector · Intelligence |
| Fixed | Circle, "processing centre", "being processed", the womb, the seed germinating | Immersion — tamas, salt | circle · Intention |
| Mutable | Spiral; "after you've burned away all the bullshit"; form perfecting itself | Integrative — sattva, mercury | spiral · Goal |

- "A vector and a circle create a spiral" (W, and EA line 647).
- **(W only)** Direction of the vector: Fire shoots upward; Water and Earth downward (Air not stated). Needs founder confirmation before MAIA teaches it.
- **(W only)** The elemental chart runs **clockwise Fire → Water → Earth → Air**, as processes, unlike houses 1–12.

### 1.5 Archetypal medicine and inner-guide work (W only — optional protocol, not to be activated without review)
- Bring the person into the inner worlds with their guides (and power animals); meet the archetype; be in its presence. "They communicate not through words so much, but the way you experience them."
- Approach as a **student**, not transactionally ("What can you teach me?").
- Every archetype ranges from low to high functioning (the jester example; the High Priestess who sees deeply vs. sees without permission or lacks confidence).
- When it "feels off": "Heaven and Earth, I don't know… transform her" — bathe the figure in light from Heaven and Earth; the transformed presence is "the real deal", then learn from it.
- Practitioners may, as medicine people, ask a client's archetype or guides for insight.

### 1.6 Epistemic discipline (W — proposed as a law for Studio MAIA)
- "I don't know." The chart develops sensitivity to a person; it does not reveal them.
- Corrigibility: "Your reading is your reality." If the person says "that's not me", that is not a wrong answer and not proof of a wound — it is "a place where the work can be done", by journey or by asking what is true instead.
- Jung: learn all the mythology you can, then let it go when sitting with a person.
- Teaching principle: "It's perfect that you don't understand any of this"; curiosity, not mastery; "the best chart to learn from is your own"; if it feels overwhelming, the design is wrong.

**MAIA's layers (proposed):** calculated fact (precise) · astrological convention (name the tradition) · Soullab method (name it as Kelly's) · tentative hypothesis (offer as a question) · member experience (receive; it governs) · correction (revise without resistance) · mystery (stay open).

---

## 2. Walkthrough findings register (anonymized)

| # | Finding | Kind | Cause (verified in code unless marked) |
|---|---|---|---|
| F1 | Fundamental questions answered poorly ("native to the 4th house"; Spiralogic "no documentation") | Usability failure | Prompt said "use only the facts below"; no Spiralogic material; no cusps. **Fixed on branch** (`1cdefffe3`). |
| F2 | To ask about a placement the member copies text into the box | Usability failure | Only a wheel-selected body reached MAIA; aspects, houses, research rows and Explore questions had no path. **Fixed on branch, uncommitted** (focus + grid/house selection). |
| F3 | "Show me on this chart" → MAIA says she cannot highlight | Usability failure | No pointing protocol. **Fixed on branch, uncommitted** (validated SHOW → wheel highlights). |
| F4 | Opening MAIA "goes off of that field" — the panel disappears | Usability failure | The conversation replaces the tools column (founder direction 2026-11-09). Wheel stays visible; the open panel does not. **Ruling needed (D2).** |
| F5 | No voice while exploring | Feature request | Not built in Studio. **Built on branch, uncommitted**, using local Whisper; untested in a browser. Transcription route is env-gated for "recovery" use. **Ruling needed (D5).** |
| F6 | Elemental chart "should be an option… I don't see it" | Discoverability | It **exists**: Chart → Houses → "Spiralogic order" (`ProHouseWheel` → `SacredHouseWheel`, clockwise Fire→Water→Earth→Air, vector/circle/spiral). Default is traditional; not on the main wheel. `ProElementalOverview` exists but is not mounted in Pro. |
| F7 | Saving a deep reading / answer: "I don't see where it did anything" | Usability failure | Deep reading: Copy only, "Nothing is kept". **My notes is page memory only** ("Not saved") — no route, no table. Per-answer "Keep with MAIA" exists (own chart only → MAIA memory), not into notes. |
| F8 | Return a week later: "remind me what we went over" | Feature request | Thread Keep **exists** (ASTRO-PRO-KEEP, per chart, default on, recall ≤6 exchanges). Not device-witnessed. Deep readings not kept. |
| F9 | Study is static and not on the chart | Usability failure | `ProStudyWorkbench`: text lessons + "check yourself"; no wheel interaction; "sends nothing to MAIA". |
| F10 | Research evidence rows cannot be asked about | Usability failure | No Ask path from Research rows. |
| F11 | Practitioner work on a member's chart — will it reach the member's MAIA? | Privacy question | **No.** Client threads stay in the practitioner's Pro, never memory atoms. Share link (`/shared-chart/{token}`) shows chart + optional elemental overview + limited Ask; nothing else crosses. No client-account linking exists. |
| F12 | MAIA "has access to your journals" | Unverified assumption | **No Studio path reads journals**, and no consent gate for "MAIA may read journals" exists. Not to be described as live. |
| F13 | Main MAIA: bookmark navigates away; "My moments" shows one item | Usability failure (shared MAIA, not Studio) | Left-rail "Keeps" button `router.push('/maia/keep-capture')`; "Your moments" is a full-page link. Moments (`episodic_memories`) and Keeps are different stores. **No owner named** in the priority log; design source `docs/specs/EPISODIC_LAYER_PHASE_2_SPEC_2026-07-13.md`. Route to its owner, do not patch here. |
| F14 | "Report a bug" flow works and is valued | Existing capability | — |

---

## 3. Capability matrix

| Capability (AST id) | Exists | Branch (uncommitted unless noted) | Unit-tested | Model-witnessed | Merged / deployed / accepted |
|---|---|---|---|---|---|
| AST-07 Foundational astrology answers | — | ✅ committed `1cdefffe3` | ✅ | ✅ fictional chart | ✗ |
| Cusps, rulers, interceptions, essential dignity as facts | — | ✅ (dignity uncommitted) | ✅ | ✅ | ✗ |
| Spiralogic method in MAIA (book phases + house wheel) | — | ✅ | ✅ | ✅ | ✗ |
| AST-01/02 Selected planet/aspect/parallel/house → MAIA | body only | ✅ | ✅ | ✅ | ✗ |
| AST-03 MAIA highlights verified items | — | ✅ | ✅ | ✅ (SHOW lines all validated) | ✗ — wheel rendering not seen in a browser |
| AST-04 Follow-ups without copy/paste ("this") | partial | ✅ | ✅ | ✅ | ✗ |
| AST-05 Save and resume chart conversations | ✅ Keep | — | ✅ | ✗ device witness owed | deployed per #1893, not witnessed |
| AST-06 Inline keep of an insight | own chart → memory only | ✗ | — | — | ✗ — notes not persistent |
| AST-08 Elemental chart | ✅ (Houses tab) | ✗ not on main wheel | — | — | — |
| AST-09 Interactive Study on the chart | ✗ | ✗ | — | — | — |
| AST-10 Voice in chart context | ✗ | ✅ local Whisper, transcript review, read-aloud | ✅ helpers | ✗ no browser/mic test | ✗ |
| AST-11 Archetypal journeys | inner-guide prompt exists elsewhere | ✗ | — | — | ✗ needs protocol review |
| AST-12 Practitioner collaboration | share link only | ✗ | — | — | ✗ separate gate |
| Archetype names | `archetypeVoices.ts` (unused; Moon "Soul/Mystic", Venus "Lover/Artist") | ✗ | — | — | **conflicts with W** — ruling D3 |

---

## 4. Dependencies and risks

- **Not device-witnessed:** production `fb9e5dd7c` and Keep phases. A release on top of an unwitnessed base compounds risk.
- **Wheel highlight rendering** has never been seen in a browser; the local DB lacks the Studio tables and Pro access needs a real session. A browser walk needs a throwaway Postgres (precedent: founder-approved for #2493) or a staging target.
- **Voice** depends on `ALLOW_AUDIO_TRANSCRIPTION` in production and a running `maia-whisper`; the route's stated scope is recovery use.
- **Prompt size** grew (Spiralogic reference ≈3 KB + facts) on every Western-chart question; cost/latency unmeasured.
- **Model interpretation errors** remain possible where facts are not supplied (seen: a dignity error, now supplied as fact).
- **Notes persistence** is a new store of member content → Class A-style review, erasure registration, export.
- **Journal access** would be a new cross-store read → consent design first; not implied by anything live.

---

## 5. Prioritized plan (smallest coherent steps)

**Stage 1 — trust and continuity (this branch)**
1. Commit the uncommitted focus/highlight/voice/dignity work as-is (after D1), independent review (incl. security-auditor for the route), browser walk on a throwaway DB with a fictional chart.
2. AST-08 lite: an "Elemental" switch on the main wheel area that mounts the existing `ProHouseWheel` in Spiralogic order with the same selection — no new chart engine.
3. Ask-from-anywhere completion: Explore questions and Research rows get "Ask MAIA about this" (same focus contract).
4. "Keep" on Deep reading and on single answers into the existing Keep thread (no new store).

**Stage 2 — the founder's method**
5. Founder-reviewed archetype table (D3) → facts/reference; corrigibility and "I don't know" law in the prompt (D4).
6. Nodes-first and "native sign/planet for empty houses" as Mentor starters.

**Stage 3 — depth**
7. Persistent My notes (new store, review) and Study rebuilt as "Learn → see it on the chart → ask MAIA → reflect → keep".
8. Journey protocol (AST-11) — spec first, founder review, consent/grounding/stop; not activated before review.

**Stage 4 — practitioner beta**
9. Consent-based sharing of selected practitioner material (AST-12) — its own gate.

Routed elsewhere: F13 (moments/bookmark) to the shared MAIA owner (owner to be named — D7).

---

## 6. Acceptance matrix (founder's walk, repeatable)

| Test | Status on branch |
|---|---|
| 4th house: native sign and ruler | ✅ model walk |
| Select the Moon, ask its sign/house/aspects | ✅ model walk (point) |
| Three follow-ups on the same selection | ✅ model walk ("this") — UI not walked |
| Show a verified aspect on the wheel | ✅ validated items · ✗ rendering unseen |
| Switch to Spiralogic and back, keep conversation | ✗ not built on main wheel |
| Disagree → MAIA revises | ✗ untested; prompt law pending D4 |
| "I feel overwhelmed" → simpler orientation | ✗ untested |
| Optional archetypal encounter without inventing content | ✗ not built |
| Keep an insight without interruption | ✗ |
| Return later, recover the conversation | exists; device witness owed |
| Another account cannot see private readings | by design (owner-scoped); test owed |
| Only authorized material reaches the member | share link only; test owed |

---

## 7. Founder decisions requested

- **D1** Commit the uncommitted Stage-1 work to the branch as-is for review (recommended: yes; nothing merges).
- **D2** "Stay in the field": keep the 2026-11-09 layout (conversation beside the wheel) **or** keep the open panel visible beside the conversation on wide screens (recommended: the latter, wide screens only).
- **D3** Archetype names: adopt the walkthrough names (Venus Queen of Hearts, Moon High Priestess…) and retire `archetypeVoices.ts` names, after a founder-reviewed table for all bodies (recommended: yes, table first).
- **D4** Ratify the epistemic law (§1.6 layers) for Studio MAIA.
- **D5** Voice: allow the local-Whisper transcription route for Studio voice (widening its "recovery" scope), production flag `ALLOW_AUDIO_TRANSCRIPTION=true`.
- **D6** Throwaway Postgres for a browser walk on a fictional chart.
- **D7** Name the owner for main-MAIA moments/bookmark (F13).
- **D8** Treat journal reads (F12) and practitioner→member sharing (F11) as separate gates (recommended: yes).

## 8. Mapping

All of the above sits under ASTRO-PRO-04 (#1893) as a new step "Studio engagement"; no new repository, chart engine, memory architecture or release train. AST ids are working labels, not issues.

---

## 9. Rulings and Stage 1 results (2026-12-01, later)

**Founder ruling, in session:** "Approve as recommended" — D1–D8 as recommended in §7.

**Built and committed on `feature/astro-studio-maia-knowledge`:** `1cdefffe3` knowledge · `bfa123686` focus, highlights, voice, dignity, this review · `4f7f8715e` D4 epistemic law · `9c6f042e9` Stage 1 UI (wide layout, Elemental switch, Ask from Explore/Research, deep-reading keep, visible keeping) and two security-review fixes. Not merged, not deployed.

**Browser walk (D6)** — throwaway pgvector PG16 on 127.0.0.1:55432 (dev schema only, no rows, plus the eight Studio migrations); local test member; fictional chart "Fiction A"; throwaway local Whisper; the live model.

| Acceptance test | Result |
|---|---|
| Select an aspect in the grid → MAIA knows "this" | ✅ "the Sun square Pluto selected, so you can say 'this'" |
| MAIA shows verified items on the wheel | ✅ Sun, Pluto, Venus, houses 9 and 12 highlighted; caption names them |
| Panel stays visible beside MAIA at 1600px | ✅ (stacked; panel area is tight — needs your eye) |
| Corrigibility | ✅ "What you're living is the authority here, not the textbook…" — no defence, no "wounded" |
| "I'm overwhelmed" | ✅ plain big picture, one place to begin, remembered the earlier correction |
| Elemental switch keeps the conversation | ✅ |
| Resume after reload | ✅ both earlier exchanges returned |
| SHOW marker never stored | ✅ 3 kept MAIA turns, 0 markers |
| Answer says it was kept | ✅ live; ✗ not shown on resumed turns |
| Voice | Consent note ✅ · local Whisper transcribed a spoken test sentence exactly in 1.6 s ✅ · microphone capture in a browser **not tested** (needs a person and their microphone) |
| Explore / Research "Ask MAIA", deep-reading keep, phone layout, account isolation | not walked |

**New findings from the walk**
- **W1 — canon conflict (ruling needed):** the Elemental wheel (`SacredHouseWheel`) labels Fire *Experience · Expression · Expansion*, Earth's middle *Means*, Water's third *Holiness*; *Elemental Alchemy* says Fire *Purpose · Play · Practice*, Earth *Method*, Water *Holy*. MAIA now teaches the book; the wheel shows the other names.
- **W2 —** MAIA swapped the Sun into a T-square that the facts name as Jupiter–Pluto–Venus. Interpretation slip; facts were correct.
- **W3 —** resumed turns lose their highlights and "Kept" line (highlights are not stored).
- **W4 —** the Elemental wheel renders small inside a large frame.
- **W5 —** the full migration chain does not apply to an empty database (stops at `20251231_memory_architecture_enhancements.sql`: `developmental_memories` missing). Pre-existing; affects any fresh environment.
- **Shared transcription route (not changed here):** returns Whisper error text to the client, logs client file names, has no Pro/origin gate or per-member rate limit. Route to its owner.
