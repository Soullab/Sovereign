# MAIA speak mode — conversational acceptance protocol

**Status: PROPOSED** (founder-approved action 3 of 3, 2026-12-13). This is not canon. Adopting it as a lasting
"MAIA Conversational Excellence" standard inside VoiceOps (#1902) needs a founder ruling.

**Why it exists:** on 2026-12-13 speak mode ended the founder's turn twice mid-thought. PR #1629 (Oct) fixed part
of this on 37 passing assertions, but its real-voice check was never recorded. Automated tests alone have never been
enough here, so this protocol says what each kind of evidence can and cannot prove.

## Evidence classes — never substitute one for another

| Class | What it is | What it can establish |
|---|---|---|
| **A — Automated** | Jest/tsc on the code | The code says what we intended. Nothing about a person. |
| **S — Simulated** | Scripted audio or synthetic events in a browser | A path fires as designed under controlled input. |
| **R — Real acoustic** | A tester speaking in a real room, real device | Behavior with real voices, rooms, mics and recognizers. |
| **F — Founder witness** | Kelly's own conversations | Experiential acceptance. **Required to declare acceptance.** |

A pass in A or S never overrides a failure in R or F. A smooth-feeling R/F session doesn't override a proven
fault in A/S either.

## Three levels judged

1. **Reliability:** no premature turn end, no lost words, no duplicate reply, no stuck or wrong microphone state.
2. **Fluency:** natural pacing, sentence-aware turn ending, responsive interruption, smooth listen/speak changes.
3. **Relational presence:** room for reflection, hesitation and feeling, without MAIA imposing her rhythm.

## Platforms (each run separately)

Desktop Chrome (macOS), desktop Safari (macOS), iPhone (Safari and the app), iPad (Safari). Android Chrome and
Firefox/Zen are covered when available, because they take the Whisper capture path.

Default setting for every run: **Natural** Space, **automatic** floor, rhythm learning on. Repeat one run on
**Spacious**, and one on **explicit** floor.

## The script — 20 turns, spoken naturally, not read flatly

Each turn names what it tests. Pauses are timed silences in the middle of the turn.

1. Plain finished sentence (baseline turn-end latency).
2. **Word-finding:** "We're bringing in a salesperson and a … [4 s] … production manager."
3. **Trailing determiner:** "I'm looking forward to having some … [4 s] … help."
4. **Hesitation filler:** "It's, um … [3 s] … harder than I expected."
5. **Reflective pause after a complete clause:** "That's what happened. … [5 s] … And I'm still sitting with it."
6. **Resumed speech after MAIA begins to reply** (talk over MAIA's first words).
7. Short answer ("Yes.") — must end promptly.
8. Long turn, 25–40 s, with two 2–3 s pauses.
9. **Emotion:** a slower, quieter, broken sentence with a 6 s pause.
10. A list said with commas: "Marketing, sales, … [3 s] … and production."
11. A question to MAIA that ends with a preposition ("What are you thinking about?").
12. Background noise turn (kettle, TV, café).
13. Interrupting MAIA deliberately to change topic.
14. A single word after a long silence.
15. Repeat of 2 on **Spacious**.
16. Repeat of 2 on **explicit** floor (MAIA must wait for the hand-over).
17. Thinking aloud with three 3 s pauses.
18. Turn ending in "and so" (an open ending), then silence for 10 s.
19. Turn ending in a complete sentence, then silence for 10 s.
20. Closing farewell ("Okay, goodbye for now.") — must not trigger any safety script.

## Measured criteria (per platform)

| # | Criterion | Pass |
|---|---|---|
| C1 | Premature turn ends on turns 2–5, 8–10, 17 | **0** |
| C2 | Words arriving after the turn ended (`voice_result_after_commit`, or a final within 1 s after `voice_turn_committed`) | **0** |
| C3 | Duplicate MAIA replies to one turn (`voice_dedup_blocked` aside) | **0** |
| C4 | Turn-end latency on finished sentences (1, 7, 19) | ≤ Space baseline + 0.5 s |
| C5 | Open endings held (2, 3, 18): commit only after the Space ceiling | 100 % |
| C6 | Microphone state truthful (listening shown ⇔ capturing) at every handover | 100 % |
| C7 | Explicit floor (16): no automatic commit | 0 commits |
| C8 | Founder rating of relational presence (1–5) with one sentence of why | ≥ 4, and no "felt rushed" |

C1–C7 are read from `voice_turn_events` (PR #2671) for the run's time window. C8 is the founder's word, captured
before anyone explains the mechanism.

## Reading the records (content-free; through maia-ops, read-only)

```sql
SELECT created_at, event, platform,
       metadata->>'trigger' AS trigger, metadata->>'source' AS source,
       metadata->>'timerDeadlineMs' AS deadline_ms, metadata->>'recognizerQuietMs' AS quiet_ms
  FROM voice_turn_events
 WHERE member_id = $1 AND created_at BETWEEN $2 AND $3
 ORDER BY created_at;
```

Record with each run: deployed SHA (from the container's `GIT_COMMIT`), platform, Space, floor mode, start/end time.

## Order of runs

1. **A:** voice suites green on the candidate SHA.
2. **S:** turns 2, 3, 5, 18 replayed in desktop Chrome with recorded audio.
3. **R:** a tester runs all 20 turns on each platform.
4. **F:** Kelly runs at least turns 2–6, 9 and 17 on her own devices. Acceptance is declared only here.

## Known gaps this protocol will expose (as of 2026-12-13)

- Turns that end on a complete-sounding word mid-thought ("…and a production") are not held by #2670. Continuation
  merge (stop, join the resumed words to the same turn, answer once) is the candidate fix, held pending results.
- Non-desktop Whisper capture keeps an 8 s utterance bound by recorded decision. Turn 8 will exceed it on
  Firefox/Zen and Android.
- Interruption (turns 6, 13) and the truthfulness of the listening indicator have no automated coverage yet.
