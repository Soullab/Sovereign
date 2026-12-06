# Astrology Studio: living intelligence review

**Date:** 2026-12-02 · **Lane:** #1893 (Astrology Studio) under SOULLAB-CONTINUITY-01 (#1982)
**Directive:** founder directive "JARVIS RUN: Astrology Studio Living Intelligence", 2026-12-02. It authorizes read-only investigation and planning. It does not authorize merge, deploy, migration, wider memory, paid model calls, cross-account sharing or any change to a release hold.
**Standing:** a working note. It is not canon and authorizes nothing.

---

## 0. Executive overview

MAIA already does the hard parts on one surface: the natal chart.
- She gets the selected planet, aspect, parallel or house as checked context.
- She answers general astrology from her own knowledge, and answers about the chart only from its calculated facts.
- She teaches Spiralogic from *Elemental Alchemy*, follows the epistemic law, and can highlight items on the Traditional wheel.

She does not yet live in the rest of the Studio. Across the Studio's 24 surfaces, 7 send the selected item to MAIA, 1 draws her highlights, and 1 partly draws them. The rest give her only the name of the section that is open.

There are three structural gaps:
1. **Context breaks at the panel boundary.** When Transits, Progressions, Two charts or Traditions is open, the member's selection is silently left out of the question, and highlights for those answers are discarded.
2. **She has no archetypal knowledge from the founder beyond the book extract.** No archetype table reaches her. The archetype grammar (planet, sign, house, aspect, nodes, medicine, encounter) exists only in the 1 Dec walkthrough, so the founder has to write it before she can teach it.
3. **Learning is not connected to her.** Study's lessons are static and send nothing. No learner state exists.

None of these needs a new MAIA, chart engine, memory system or dashboard. Every fix found extends an existing mechanism.

**Recommended next milestone (M1, "context integrity"):** four small changes with no migration and no new knowledge (§12).

## 1. Source and production state (verified 2026-12-02)

| Item | State | Evidence |
|---|---|---|
| Production | `88cac9ba8` (#2518 merged) | `docker exec maia-sovereign printenv GIT_COMMIT` on minisforum |
| PR #2522 (W3 part, W4) | Open, CI passing (Covenant Gates Class C), not merged | `gh pr view`/`gh pr checks` |
| Review base | `ad7b3e412` = main `88cac9ba8` plus #2522 | worktree `astro-studio-maia-knowledge` |
| Holds | #1817 R4F, #1894, #1793, one-time natal sharing, pricing (`STUDIO-A-LA-CARTE-01`) unchanged | #1893 comments of 2026-11-30 |
| Related contract | `ASTROLOGY-STUDIO-RELEASE-EVIDENCE-01` (#2490): Admin evidence frame. Each step needs its own go-ahead | #1893, 2026-11-30 |

**Method.** Four read-only investigations: architecture (A), astrological knowledge (B), founder methodology (C) and memory/voice (E). Then a beginner walk by the orchestrator (D), on a local server with a throwaway DB and a fictional chart, making no model calls. Then an independent red team (F), which checked 14 claims against source: 10 confirmed, 4 partial, 0 refuted. MAIA's answer quality was **not** re-tested: the directive does not authorize paid calls, so answer behavior rests on the 1 Dec model walk (`ASTRO-STUDIO-ENGAGEMENT-REVIEW_2026-12-01.md` §9).

## 2. Studio surface census

Key: **W** wired (code path verified) · **S** section only (MAIA is told which panel is open, nothing selected) · **–** absent · **n/a**.

| Surface | Selection reaches MAIA | Selectable | MAIA highlight drawn | Ask in place | Kept / resumed |
|---|---|---|---|---|---|
| Traditional wheel | W (body) | bodies only; houses and aspect lines not clickable | **W** (bodies, houses, aspects) | wide screens | W |
| Elemental wheel | W (house) | houses | partial (one house) | wide | W |
| Point: Calculated / Explore | W | W | n/a | W (fills box, never sends) | W |
| Point: My notes | – (never sent, by design) | – | n/a | n/a | n/a |
| Aspect grid / declinations | W (aspect with type / parallel) | W | – | dock opens | W |
| Houses tab | W | W | – | wide | W |
| Views, Ephemeris | S (`sees:false`) | – | – | wide | natal thread |
| Transits | **S: selection dropped** | – (rows not selectable) | **– (server allows, client drops)** | button | W (one thread for all dates) |
| Progressions / solar arc | **S: selection dropped** | – | – (same drop) | button | W |
| Returns (solar, lunar, planet) | – (asks read *progressions*, not the return on screen) | – | – | button | progressed thread |
| Two charts: biwheel / composite | S (focus refused by server) | – | – | button | W per other chart |
| Relationships questions | S | – | – | wide | natal thread |
| Places: astro map / relocation | S (`sees:false`; relocation never sent) | – | – | wide | natal thread |
| Vedic / Mayan / Four Pillars | S (focus refused) | – | – | button | W |
| Deep reading | – (own prompt) | – | – | W (one reading) | W |
| Soul Portrait | – (separate draft job) | – | – | – | – |
| Tradition report | S (static text) | – | – | wide | natal thread |
| Research table | W (body, house, aspect rows) | W | – | dock opens | W |
| Study (Foundations, Techniques) | S (MAIA knows a lesson is open, not which) | – | – | wide | natal thread |
| Saved charts | – | – | – | – | n/a |
| Keep | carry of own-chart answers only | – | – | link out | – |

**Mentor** (in the dock) sends `mode:'mentor'`, which switches to a teaching prompt that uses the chart only as an example and skips recall. **"How do I…?"** is a separate help mode that reads no chart. **Nothing calls MAIA without a member press.** Selection only fills the box or opens the dock (F9, confirmed).

**Screen width.** Below 1400px the open dock hides the tool panels, and opening a tool closes the dock. The wheel stays, but stacked above the conversation on one scrolled page. Phone walk (375px): the conversation sat about 4,100px below the wheel, so a highlight and the answer explaining it cannot be seen together. This also affects laptops under 1400px.

## 3. Dynamic MAIA coverage matrix

Classes: **VW** verified working (code plus walk or test) · **PW** partially working · **IU** implemented, unverified at runtime · **M** missing · **B** blocked (needs a ruling or founder text) · **n/a**.

| Domain | Know | Context | Show | Archetype | Spiralogic | Continuity | Explore | Recall |
|---|---|---|---|---|---|---|---|---|
| Natal planets | VW¹ | VW | VW (Traditional) | B (D3) | VW | VW | PW² | VW |
| Signs | VW¹ | VW | – | B | PW (book's sign keynotes not wired) | VW | PW | VW |
| Houses | VW¹ | VW | PW (Traditional; Elemental one house) | B | VW (wheel taught) | VW | PW | VW |
| Aspects | VW¹ | VW (major ≤5°) | VW, **validation wider than facts** | B | n/a | VW | PW | VW |
| Patterns (T-square, Yod…) | IU | PW (computed, **Yod parts missing**) | IU | B | n/a | VW | PW | VW |
| Nodes / Chiron | IU | VW (as bodies; not in patterns) | IU | B | n/a | VW | PW | VW |
| Retrogrades | IU | PW (natal only) | n/a | n/a | n/a | VW | PW | VW |
| Chart ruler | IU | PW (implied by cusp 1 ruler) | – | B | n/a | VW | PW | VW |
| Transits | IU | **PW (selection dropped; no transit sign/house/retro/exact dates)** | **M (dropped)** | B | VW | PW (one thread across dates) | PW | VW |
| Progressions / solar arc | IU | PW (selection dropped) | M | B | VW | VW | PW | VW |
| Solar / lunar returns | IU | **M** | M | B | – | – | – | – |
| Astrocartography / relocation | IU | **M** | M | B | – | natal | – | – |
| Synastry / composite | IU | PW (contacts ≤3°; composite chart facts) | M | B | VW | VW | PW | VW |
| Vedic / Mayan / Four Pillars | IU | VW (each with its own facts) | M | n/a (own traditions) | n/a (kept separate) | VW | PW | VW |
| Spiralogic | VW | VW | PW (Elemental wheel) | B | VW | VW | PW | VW |
| Study | – (static lessons) | S | – | – | – | – | – | – |
| Research | VW¹ | VW | – | B | n/a | VW | PW | VW |

¹ General knowledge, verified in the 1 Dec model walk for foundations (`…REVIEW_2026-12-01.md` §9). Not re-tested today.
² Explore and Mentor reach inquiry in conversation. No experiential or encounter path exists (§5).

**Recommendation:** carry this matrix as a row family in the existing `ASTROLOGY-STUDIO-RELEASE-EVIDENCE-01` Admin evidence frame (#2490), not as a new dashboard. That needs its own go-ahead under that contract's §10.

## 4. Architecture and dependency map

```
member press ─► MAIA dock (ProMaiaDock) ─► subject chosen: focusKey › lead tab's `prefer` › natal
                    │                                   │
   in-hand selection (inHand.ts) ──only for natal──────►│ request {section, view, point|focus, mode}
                                                        ▼
POST /api/astrology/pro/ask ─► owner check ─► chart from saved birth (owner_member_id)
   ├─ facts: chartFacts() / transitFacts / progression facts / declinations (calculated, server side)
   ├─ prompt: PRO_ASTROLOGY_KNOWLEDGE_RULE + PRO_EPISTEMIC_LAW + spiralogicReference() (5 sections)
   ├─ recall: other kept threads, same chart (keep on, not mentor/deep); member atoms (own chart, "with me")
   ├─ answer ─► extractShow (validated vs natal chart.aspects) ─► show[] in response only
   └─ appendExchange(q, a) → astro_pro_threads / astro_pro_turns (text only)
client: highlights kept only when section = natal ─► CelestialChartWheel (Traditional) / ProMainWheel (one house)
```

**Fragmentation found:**
- Each panel builds its own subject and request (Transits, Derived, Compare, Systems, Four Pillars), and only the natal request carries the selection.
- The deep reading has its own prompt, without the epistemic law or the reference.
- Highlight rendering exists only in `CelestialChartWheel`.
- No duplicate chart engine or MAIA was found.

**Context contract.** The directive's §5 contract (member, authorized chart, surface, selected object, verified facts, system/conventions, learning intention, conversation, permitted history, member-confirmed understanding) maps onto existing fields as follows:

| Contract element | Existing carrier | Gap |
|---|---|---|
| Member and authorized chart | owner check, `subject`/`other`, `readSavedChartBirth` | none |
| Surface | `section` + `view` | Traditions sends no view. Returns send no return choice |
| Selected object | `point` / `focus` (closed shapes, validated) | sent only for natal |
| Verified facts | per-section fact builders | transit and return facts thin (§5) |
| System and conventions | house system label; Vedic sidereal | tropical and orb policy never stated |
| Learning intention | `mode` (ask / mentor / help) | no lesson id; no level |
| Conversation | `history` (visit) + kept thread | thread key ignores focus and transit date |
| Permitted history | recall (same chart), atoms (own chart, "with me") | none for this review |
| Member-confirmed understanding | — | missing. Writer's Studio's "settled decisions" is the existing pattern |

## 5. Astrological knowledge gap analysis

**Given as calculated facts:** planets and points with sign, degree, house and retrograde; cusps, rulers and interceptions; essential dignity (classical seven); major aspects ≤5° (≤24); patterns (grand trine, T-square, grand cross, yod, stellium, mystic rectangle); transits (10 bodies, 2°); secondary progressions and solar arc to natal (1°); synastry contacts (3°); composite (Equal houses); Vedic, Mayan and Four Pillars facts.

**Gaps:**
- **Quincunx and minor aspects:** not in the facts, yet patterns built on them (Yod) are named, and SHOW validation accepts them. This is the main hallucination-pressure point (F3).
- **Transits:** no transiting sign or house, no retrograde, no exactness dates or applying/separating.
- **Returns:** not calculated for MAIA at all. **Astrocartography / relocation:** nothing sent.
- **Chart ruler:** never named. No sect.
- **Conventions:** tropical zodiac and the orb policy are never stated in the prompt.
- **Claim tiers:** the prompt separates calculated fact / convention (named tradition) / Kelly's method / possibility (`proAstrologyKnowledge.ts:210`). It does not separate astronomical calculation from the app's own conventions.
- **W2 (from 1 Dec):** nothing checks the prose of an answer against the chart after it is written.
- **Traditions:** Vedic, Mayan and Four Pillars each have their own facts and are not merged with Spiralogic. Mayan has explicit rules for use. No conflation found in code.

## 6. Founder methodology integration map

| Concept | Source | Reaches MAIA | Status |
|---|---|---|---|
| Cardinal / fixed / mutable = vector / circle / spiral | *Elemental Alchemy* (EA) 1500-1534, 4398-4419 | yes | done |
| Elemental phases (Fire, Water, Earth, Air) | EA 1966-3366 | yes | done. Aether (EA 4421-4424) not wired |
| Epistemic humility, corrigibility | EA 57/488/499; `INTERFACE_HUMILITY.md`; walkthrough | yes (`PRO_EPISTEMIC_LAW`), **not in deep reading** | gap |
| Sign keynotes per element | EA 4429-4470 | no | wire from source |
| Element shadow / per-type summaries | EA (e.g. 2166, 2548, 2358) | no | wire from source |
| Imaginal journey exercise | EA 1074-1111 | no | could be wired. An encounter *with an archetype* is not in source |
| Planet as archetype; sign as personality; house as domain; aspect as relationship | walkthrough only (anonymized review §1.1) | no | **needs founder-authored text** |
| Nodes as developmental orientation | walkthrough only (EA: 0 hits) | no | **needs founder text** |
| Archetype names for all bodies (D3) | walkthrough (partial: Venus, Moon) | no | **ruling D3 + founder text** |
| Archetypal polarity, medicine, inner-guide encounter | walkthrough; EA mentions inner guide (939, 1106) without a method | no | **needs founder text; stays gated** |

**Contradictions to settle:**
1. **W1:** the wheel shows Experience/Expression/Expansion, Holiness and Means, while the book says Purpose/Play/Practice, Holy and Method.
2. **Facet names** in `spiralogicHouseMapping.ts` differ from the EA appendix. House 12 "past-life wisdom" has no EA source and stands only on the "Mine, teach it" ruling.
3. **Book wording:** "Intention" is the circle label in the appendix, but EA 1150 names the phases intention/immersion/integration.
4. **Unverified paraphrase:** "Not a fixed system or a guru's doctrine" (`proAstrologyKnowledge.ts:180`) is presented as the book's position, but no matching EA phrase was found. Verify or reword.
5. **Unsourced archetypes:** `lib/astrology/archetypeVoices.ts` (Moon as "The Soul / Mystic") is not wired to the Studio and conflicts with the walkthrough (Moon as High Priestess). Due for retirement under D3.

**Mechanism (no new system):**
1. Extend `spiralogicReference()` with EA-cited extracts.
2. Later, call the existing governed retrieval (`retrieveGovernedKnowledge`, `lib/ain/knowledge/GovernedRetrievalService.ts`). EA is already registered and attested there (`lib/corpus/governedKnowledgeRegistry.ts:31`). Adding it to the Studio route is a new data path into the prompt, so it needs a ruling.
3. The ~735 other files under `data/ain/source` (including `12 Facets of Spiralogic Profile.md` and third-party astrology books) are **not admitted**. They need corpus classification first.

## 7. Living Astrology Academy proposal

The principle is to teach where curiosity arises, reusing Ask, Mentor and existing panels, with no new tabs. The directive's Learn → See → Understand → Relate → Explore → Integrate sequence maps to:

| Step | Existing piece | Change |
|---|---|---|
| Learn | Mentor mode; general-knowledge rule | add a "What is this?" starter that answers on the object's own terms first, then offers the chart (prompt line) |
| See | SHOW highlights | extend highlights to the aspect grid, Houses tab and transit/progressed answers (M1, M4) |
| Understand | chart facts | fill the transit and return facts (§5) |
| Relate | patterns, rulers | name the chart ruler; complete pattern parts |
| Explore | Explore tab, Research rows | make transit rows and Traditional-wheel houses/aspect lines selectable |
| Integrate | Keep with MAIA (own chart) | "settled understanding" in the member's own words, following Writer's Studio's pattern. Needs a ruling on storage |

**Study:**
- Give each lesson a MAIA subject (lesson id in `view`), so "explain this more simply" works from inside a lesson.
- Add a beginner track of short lessons (what a planet, sign, house and aspect is). Each illustrates on the member's chart and ends with "Ask MAIA". Lesson text from tradition is safe to write. The archetypal layer waits on founder text.

**Level:**
- No stored ranking.
- MAIA adapts to what the member says ("I'm new", "simpler", "deeper"). That already works through the epistemic law's "slow down" line and the "Shorter, please" button.
- Any stored "member-confirmed understanding" needs a ruling (§10).

## 8. Memory and voice assessment

**Memory**
- Kept threads are per member, per chart and per section.
- Turns store text only.
- Recall reads the same chart's other kept threads.
- "Keep with MAIA" carries own-chart answers into main memory, and only on the member's press.
- Cross-account access: none found. Every read and write is bound to the owner (F12).
- Silent expansion into main memory: none (F13).
- **Beginner note:** Keep is ON by default (ASTRO-PRO-KEEP Phase 1 ruling), so questions are stored and recalled for that chart unless the member turns it off. This was ruled; it is not a defect. Worth re-confirming for first-time learners (§10).
- **Highlight persistence:** cannot be rebuilt from stored data. See the proposal in §9.

**Voice**
- Speech-in uses local Whisper (production-off until D5).
- Read-aloud uses the browser's speech synthesis.
- Smallest reuse: point read-aloud at the existing `/api/voice/local-tts` (Kokoro), so MAIA keeps her own voice. No new stack.
- The main MAIA streaming stack (`OracleConversation`) is tied to the main conversation endpoint and is not a fit.

**Writer's Studio patterns that transfer** (described only, not assumed founder-accepted):
- Anchored ask: an immutable structured `anchor` per thread.
- Conversation as server state.
- Honest resume: an unknown thread state never counts as "none".
- Persistent side column with selection held as context.
- Member-declared continuity ("settled decisions").

**Flagged for its owner, not acted on:** Writer's `ask_threads` is not in the delete-account `GOVERNED_CONTENT` list (cascade unverified). Route to #1800/#1938.

## 9. PR #2522 reconciliation

| Item | State | Evidence |
|---|---|---|
| W4 Elemental wheel size | fixed, preserved | frame 299×425 → 299×316 (local browser) |
| W3 "Kept with this chart" on resume | **verified locally** | 3 resumed turns show it (phone-width walk, 2026-12-02) |
| W3 highlights on resume | not fixed; **cannot be rebuilt** from stored data | F4: turns store `speaker`, `body` only |
| Covenant Gates | pass (Class C) | `gh pr checks 2522` |
| 2 failing tests | baseline: fail identically on main | `presentMomentTransits.test.ts`, stash run |
| Mobile cellular walk | **outstanding** (founder) | — |
| Scope | unchanged; nothing from this review was added | branch diff |

**Minimal highlight-persistence proposal (not executed; needs a migration ruling):**
- **Data:** a nullable `show jsonb` on `astro_pro_turns`, set on the MAIA row only, holding the already-validated `ProShowItem[]` (at most 6). Adding a column is compatible with the append-only trigger.
- **Chart identity:** store the saved chart's revision alongside, or re-validate items against the current chart on resume and drop any that no longer match. Re-validation is safer, because a birth-detail edit would otherwise leave stale highlights.
- **Privacy:** adds structural references only (body, aspect, house names). No new content class, and it inherits the thread's keep/consent.
- **Retention and deletion:** cascades with the thread (Keep off, Start over, chart delete). The account-erasure preflight already covers `astro_pro_threads`.
- **Rollback:** drop the column. The code reads it as optional.
- **Code:** `appendExchange` signature and INSERT, `listTurns` SELECT, resume mapping via `parseShowItems`.
- **Tests:** conversation and carry tests, resume-with-show, a stale item dropped after a birth edit, deletion cascade.
- **Class:** B (migration). Needs review under REVIEW-CUSTODY and a full deploy.

## 10. Founder decisions requiring approval

1. **M1 go-ahead** (§12): four code changes, no migration, no new knowledge. *Recommend: approve.*
2. **D3 + archetype grammar text:** founder-authored text for planet/sign/house/aspect/nodes and archetype names for all bodies. MAIA cannot teach the archetypal layer without it. *Recommend: the founder writes a one-page grammar first; the D3 table second.*
3. **W1 wheel labels:** book or wheel. *Recommend: the book's names, so MAIA and the wheel agree.*
4. **EA extracts into the reference** (sign keynotes, Aether, element shadows), each cited by line. *Recommend: approve. Same mechanism as the reference already ruled.*
5. **Governed retrieval in the Studio route:** a new data path into the prompt (Class A). *Recommend: hold until the 4th decision has been lived with.*
6. **Highlight persistence migration** (§9). *Recommend: approve the proposal for review after M1; do not run it yet.*
7. **Keep default for first-time learners:** reaffirm ON, or show a one-time note. *Recommend: keep ON and add a one-line note the first time.*
8. **D5 voice in production** (open), and read-aloud via local-tts. *Recommend: decide D5; local-tts follows it.*
9. **Coverage matrix in the Admin evidence frame** (#2490 §10 step). *Recommend: approve after M1, so it measures something real.*

## 11. Acceptance and regression matrix

Levels: L = local (throwaway DB, fictional chart) · P = preview · Pr = production · F = founder acceptance.

| # | Scenario | Today | Needs | Level to pass |
|---|---|---|---|---|
| A | Beginner's first planet: what is Saturn, then in my chart | works on natal (1 Dec, L) | beginner starter (§7) | L → F |
| B | Houses and their conventional associations | works (L, 1 Dec) | — | F |
| C | Natal aspect, highlighted | works on the Traditional wheel (L) | grid/Houses highlight | L → F |
| D | Current transit in relation to natal | **fails:** selection dropped, highlight dropped | M1 | L → F |
| E | Traditional ↔ Elemental without losing focus | thread kept (L, 1 Dec). Elemental shows one house only | partial | L → F |
| F | Archetype through the founder's method | **blocked:** no founder archetype text | decision 2 | F |
| G | Correcting MAIA | works (L, 1 Dec) | regression each change | L |
| H | Save an insight without interrupting | Keep with MAIA works (own chart) | — | F |
| I | Resume a kept conversation | Kept line works (L, today). Highlights don't return | decision 6 | L → F |
| J | Study → Research → chart | Research works. Study disconnected | §7 | L → F |
| K | Same on mobile | wheel and answer not visible together | layout (M4) | L → **F cellular (outstanding)** |
| L | Unauthorized chart / cross-account | no path found (code, F12) | runtime negative test with two accounts | L |

Standing regression for every change: no auto-ask (F9); SHOW items never stored in text; facts-only chart claims; the epistemic law in every MAIA prompt.

## 12. Prioritized roadmap

**M1: Context integrity** (code only, Class C/B-light, about one PR)
1. Send the in-hand selection with every section that can use it (transits, progressed). For sections that can't, say in the dock that the selection isn't included, and clear it.
2. Keep and draw highlights for transit and progressed answers (natal items on the Traditional wheel).
3. Align validation with the facts: give MAIA the quincunxes behind any Yod and validate SHOW against the same aspect list she is given.
4. Add `PRO_EPISTEMIC_LAW` and the Spiralogic reference to the deep reading prompt.
- **Acceptance:** scenarios C, D and G at L, unit tests for each, no regressions.

**M2: Seeing**
- Highlights on the aspect grid, Houses tab and Research rows.
- Clickable houses and aspect lines on the Traditional wheel.
- Selectable transit rows.
- The transit date included in the thread or focus.

**M3: Knowledge**
- EA extracts (decision 4).
- Name the chart ruler; state tropical zodiac and the orb policy.
- Transit sign/house/retrograde and exactness dates.
- Return-chart facts and the return choice sent to MAIA.

**M4: Phone and narrow screens**
- Keep the wheel and the answer visible together under 1400px.
- Then the founder's cellular walk (K).

**M5: Academy**
- Lesson-aware subjects.
- Beginner track.
- "Settled understanding" (needs a ruling).

**M6: Archetypal layer** (after founder text, decisions 2–3)
- Archetype grammar, the D3 table, then the gated encounter/medicine path.

**M7: Continuity**
- Highlight persistence (decision 6).
- Coverage matrix in Admin (decision 9).

## 13. Recommended next authorized milestone

**M1: Context integrity.**
- **Why first:** it fixes the place where today's Studio quietly gives a beginner a wrong answer. "This" is silently dropped, and MAIA can name a Yod whose parts she was never given.
- **Size:** it needs no migration, no new knowledge and no ruling beyond a go-ahead, and it is small enough to review in one sitting.
- **Scope:** kept separate from #2522.
