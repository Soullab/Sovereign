# JARVIS Flow — Family Chess Environment ("The Study")

**Status:** PROPOSED (2026-11-09) — no build authorized until the founder answers §8.
**For:** Kelly and son, both ~1200 Elo. Play each other, play the engine, learn openings, middlegames, endgames.
**Not:** a MAIA/Soullab product surface. No member data, no MAIA cognition, no production deploy.

---

## 1. Mandate

| | |
|---|---|
| **Objective** | A beautiful, calm, local-first chess room two people actually want to open every evening. |
| **Scope** | Browser app: board, two-player + vs-engine play, opening trainer, middlegame lessons/puzzles, endgame drills, per-player progress. |
| **Exclusions** | Accounts, cloud sync, ads/streaks/gamification pressure, online play, anything touching MAIA, `soullab.life`, minisforum. |
| **Authority** | Build in its own folder/repo. No deploy beyond a local web server (or a private static artifact, if chosen). |
| **Stop conditions** | A phase's acceptance walk fails · scope creeps toward online/accounts · engine strength can't be capped near 1200 · either player finds it confusing. |
| **Evidence required** | Each phase closes on a **real walk by both of you** on the device you'll use (a passing build is not acceptance). |

## 2. Starting inventory (verified 2026-11-09)

- ✅ `chess-tools/openings/` — **30 openings, 96 lines, 1,631 plies, all legality-checked**, levelled 1000/1200/1500, with ideas + comments (`openings.json`, PGNs, `STUDY_GUIDE.md`).
- ✅ `chess-tools/*.py` — repertoire generator, game reviewer, tactical miner, position coach (CLI, Lichess API + Stockfish).
- ⚠️ `chess-tools/web/` — old trainer UI that depends on 7 `/api/*` endpoints whose **server does not exist**. Reuse ideas, not code.

## 3. Architecture decision (recommended)

**Single-page app, fully in the browser, no backend.**
- **Rules:** chess.js · **Board:** chessground (Lichess's board — smooth drag, arrows, highlights, animations).
- **Engine:** Stockfish WASM in a Web Worker, strength capped with `UCI_LimitStrength` / `UCI_Elo` (≈1100–1500 slider) for play; full strength only for post-game review.
- **Data:** `openings.json` imported directly; middlegame/endgame lessons as JSON in the same validated style (a builder that replays every move and checks every `+`/`#`, like `build_openings_db.py`).
- **Progress:** per-player profiles (two avatars, no passwords) in `localStorage`/IndexedDB on the shared device; export/import JSON as backup.
- **Why:** runs offline on any laptop/iPad, nothing to host, nothing to break, no data leaves the house.

## 4. Visual direction

- **Mood:** a warm wood-and-lamplight study, not a neon game. Walnut/maple board, soft shadows, cream paper panels, one accent colour per player.
- **Pieces:** a classic Staunton set (e.g. cburnett/merida) with a cleaner alternative toggle.
- **Motion:** pieces glide (150–200 ms), gentle highlight of last move, arrows for "the idea" in lessons.
- **Sound:** soft wood click on move, distinct capture/check; mutable.
- **Teaching UI:** the board is the hero; explanation sits in a side panel in plain language, one idea at a time.
- **Calm by design:** no streak guilt, no timers by default, no red failure screens — a missed drill line simply replays with the right move shown.
- Light/dark (evening) themes; works at iPad width.

## 5. Phases and gates

Each phase ends with **WALK** (both of you use it) → **REFLECT** (what felt good/confusing) → only then the next phase.

| Phase | Builds | Acceptance walk |
|---|---|---|
| **P0 Foundation** | App shell, themed board, legal moves, two-player local game (pass-and-play), move list, undo, flip, PGN export, sounds. | You play one full game against each other; nothing feels clunky. |
| **P1 Play the engine** | Stockfish worker, Elo slider, hint button ("show me a good move"), takeback, post-game review: biggest mistakes marked with the better move. | Each of you beats or loses to a ~1200 engine and understands the review of your worst move. |
| **P2 Openings** | Explorer (browse by family/colour/level), "Learn" mode (play through with comments + arrows), "Drill" mode (you play your side, app plays the other; spaced repetition per player), personal repertoire picker. | Each picks a White and Black repertoire and drills 3 lines from memory. |
| **P3 Middlegames** | ~12 themed lessons for 1200: pins/forks/skewers, discovered attacks, removing the defender, weak squares & outposts, good vs bad bishop, open files/rook on 7th, pawn breaks, king attack patterns, when to trade, plans from typical structures (IQP, Carlsbad, French chain) — tied back to the openings you play. Plus a tactics puzzle stream (validated positions). | Each completes 3 lessons and 20 puzzles; puzzles feel "just hard enough". |
| **P4 Endgames** | Essential-endgame drills **vs the engine from the position**: K+Q v K, K+R v K, K+P v K (opposition, key squares), Lucena, Philidor, rook-pawn draws, basic R+P v R, opposite bishops, "convert an extra pawn". | Each mates with K+R v K and wins the Lucena vs the engine. |
| **P5 Together** | Family layer: shared game history, "Game of the week" review together, head-to-head record, challenge mode (play a line from the database against each other), gentle progress view per player. | One evening session using it end-to-end feels like time well spent. |

## 6. JARVIS execution model

- One build lane, **one writer per phase**; each phase is a separate branch/commit set in the chess project (not MAIA's `clean-main-no-secrets`).
- Content (lessons, puzzles, endgame positions) is authored as data and **machine-validated** before it can ship — no illegal move, no false check/mate, no unsolvable puzzle (engine-verified unique best move for puzzles).
- Per phase deliverable: running app + a short walk script + a reflection note.
- Parallelizable after P0: content authoring (P3/P4 data) can run alongside P1/P2 UI work.

## 7. Risks

- Engine Elo calibration at low levels is coarse → validate by your own games, adjust the slider mapping.
- Over-building before playing → hard gate: no P(n+1) until P(n) is walked by both of you.
- Content accuracy → validator + engine check on every position.

## 8. Decisions owed (founder)

1. **Home:** its own folder/repo outside MAIA-SOVEREIGN (recommended — keeps it out of the MAIA ship gates) vs inside `chess-tools/`.
2. **Device:** shared laptop, iPad, or both (affects layout priority).
3. **Delivery:** run locally (`npx serve`) vs also publish as a private Artifact link for the iPad.
4. **Start:** P0 + P1 together as the first build, then walk.
