"""1.e4 e5 — Open Games.

Line syntax: space-separated SAN moves; {comment} attaches to the move before it
(a leading {comment} describes the line). Suffix ! ? !? ?! ?? are kept as NAGs.
"+" and "#" are checked by the builder against the real position.
"""

OPENINGS = [
    {
        "id": "italian-giuoco-piano",
        "name": "Italian Game: Giuoco Piano",
        "family": "Italian Game",
        "eco": "C50-C54",
        "for": "both",
        "level": 1000,
        "summary": "Fast development, bishop on c4 eyeing f7. White builds slowly with c3+d3 "
                   "(Pianissimo) or strikes at once with c3+d4. Ideal first open game for both colours.",
        "ideas": [
            "White: c3 prepares d4; Nbd2-f1-g3 reroutes the knight to the kingside.",
            "White: a4 gives the c4 bishop a retreat square (a2) against ...b5.",
            "Black: ...a6 and ...Ba7 keep the bishop alive; ...d5 frees the game if allowed.",
            "Both: never leave f7/f2 under-defended in the first ten moves.",
        ],
        "lines": [
            ("Giuoco Pianissimo (slow build-up)",
             "e4 e5 Nf3 Nc6 Bc4 Bc5 c3 {Preparing d4 and giving the bishop a2.} Nf6 d3 "
             "{The quiet modern approach: no early central tension.} d6 O-O a6 "
             "{Black gives the c5-bishop a retreat to a7 before b4 can harass it.} a4 O-O Re1 Ba7 "
             "h3 {Stops ...Bg4 pinning the f3-knight.} h6 Nbd2 Re8 Nf1 "
             "{The classic manoeuvre Nd2-f1-g3, eyeing f5 and h5.}"),
            ("Giuoco Piano with c3 and d4",
             "e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4 {White grabs the centre immediately.} exd4 cxd4 Bb4+ "
             "Bd2 Bxd2+ Nbxd2 d5! {The key freeing break: without it Black is squeezed.} exd5 Nxd5 "
             "Qb3 Nce7 O-O O-O Rfe1 c6 {White has an isolated d-pawn but active pieces; "
             "Black is solid and aims to blockade on d5.}"),
            ("Two Knights: 4.d3 (safe main line)",
             "e4 e5 Nf3 Nc6 Bc4 Nf6 d3 {Defends e4 and avoids the sharp 4.Ng5 complications.} Be7 "
             "O-O O-O Re1 d6 c3 {Same plans as the Pianissimo: Nbd2-f1-g3, a4, h3.}"),
            ("Two Knights: 4.Ng5 d5 5.exd5 Na5 (correct defence)",
             "e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 {Attacks f7 twice.} d5 exd5 Na5! "
             "{The principled reply: Black gives a pawn for rapid development.} Bb5+ c6 dxc6 bxc6 Be2 h6 "
             "Nf3 e4 Ne5 Bd6 d4 exd3 Nxd3 Qc7 {Black has excellent compensation for the pawn: "
             "a lead in development and pressure on the kingside.}"),
            ("Two Knights: the Fried Liver (5...Nxd5? 6.Nxf7)",
             "e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5? {Natural but risky; 5...Na5 is correct.} "
             "Nxf7! {The Fried Liver sacrifice.} Kxf7 Qf3+ Ke6 Nc3 Ncb4 a3 Nxc2+ Kd1 Nxa1 Nxd5 "
             "{White's attack on the exposed king is decisive in practice. Black players: play 5...Na5.}"),
            ("Evans Gambit",
             "e4 e5 Nf3 Nc6 Bc4 Bc5 b4!? {A pawn to gain time for c3 and d4.} Bxb4 c3 Ba5 d4 exd4 "
             "O-O Nge7 {Black prepares ...d5 to return the pawn safely.} cxd4 d5! exd5 Nxd5 "
             "{Black returns the pawn and reaches an equal position with a safe king.}"),
        ],
    },
    {
        "id": "ruy-lopez",
        "name": "Ruy Lopez (Spanish Game)",
        "family": "Ruy Lopez",
        "eco": "C60-C99",
        "for": "both",
        "level": 1200,
        "summary": "White pressures the e5 pawn's defender. A long-term strategic opening: "
                   "learn the ideas (c3+d4, the Nbd2-f1-g3 regroup) more than the move orders.",
        "ideas": [
            "3.Bb5 does not win e5 at once: after Bxc6 dxc6 Nxe5 Qd4 Black regains the pawn.",
            "White: c3, h3 and d4 build the ideal centre; the c2-bishop aims at h7.",
            "Black: ...b5 and ...Na5 chase the bishop; ...c5 gains queenside space.",
            "Berlin: Black accepts a queenless middlegame with the bishop pair.",
        ],
        "lines": [
            ("Closed Ruy Lopez: Chigorin",
             "e4 e5 Nf3 Nc6 Bb5 a6 {The Morphy Defence: asks the bishop a question.} Ba4 Nf6 O-O Be7 "
             "Re1 b5 Bb3 d6 c3 O-O h3 {Prevents ...Bg4 before d4.} Na5 Bc2 c5 d4 Qc7 Nbd2 "
             "{Plans: Nf1-g3 for White, ...Nc6 and ...Re8 or ...cxd4 for Black.}"),
            ("Exchange Variation",
             "e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 {Gives up the bishop pair to damage Black's pawns.} dxc6 O-O "
             "f6 {Defends e5 solidly.} d4 exd4 Nxd4 c5 Nb3 Qxd1 Rxd1 "
             "{White's 4-v-3 kingside majority can create a passed pawn; "
             "Black's bishop pair is the compensation.}"),
            ("Berlin Defence: Berlin endgame",
             "e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4 d4 Nd6 Bxc6 dxc6 dxe5 Nf5 Qxd8+ Kxd8 Nc3 Ke8 "
             "{Queenless and very solid. Black's king is safe enough; the bishops compensate "
             "for the doubled pawns.}"),
            ("Anti-Berlin with 4.d3",
             "e4 e5 Nf3 Nc6 Bb5 Nf6 d3 {Avoids the Berlin endgame and keeps pieces on.} Bc5 c3 O-O "
             "O-O d6 h3 {A slow manoeuvring game similar to the Giuoco Pianissimo.}"),
            ("Steinitz Deferred trap: Noah's Ark",
             "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 d6 d4 b5 Bb3 Nxd4 Nxd4 exd4 Qxd4?? "
             "{Natural, but the queen recaptures into a trap.} c5 Qd5 Be6 Qc6+ Bd7 Qd5 c4 "
             "{The b3-bishop is entombed and lost. Correct was 9.Bd5 or 9.c3.}"),
        ],
    },
    {
        "id": "scotch-game",
        "name": "Scotch Game and Scotch Gambit",
        "family": "Scotch Game",
        "eco": "C44-C45",
        "for": "white",
        "level": 1000,
        "summary": "White opens the centre at once with 3.d4. Simple to learn, active piece play, "
                   "far less theory than the Ruy Lopez.",
        "ideas": [
            "White: after exd4 Nxd4 the e4 pawn is a strong centre pawn; aim for Nc3, Be3, Qd2, O-O-O or O-O.",
            "Black: ...Nf6 attacks e4; ...Bc5 develops with tempo on the d4-knight.",
            "Scotch Gambit (4.Bc4): fast development; Black should return the pawn with ...d5.",
        ],
        "lines": [
            ("Classical 4...Bc5",
             "e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Bc5 {Develops with an attack on the d4-knight.} Be3 Qf6 "
             "{Black adds pressure on d4.} c3 Nge7 Bc4 O-O O-O Bb6 {Both sides are developed; "
             "White's centre gives slightly easier play.}"),
            ("Mieses Variation 4...Nf6",
             "e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nxc6 bxc6 e5 {Kicks the knight.} Qe7 Qe2 Nd5 c4 Ba6 b3 "
             "{A rich middlegame: White has space, Black has the bishop pair and open files.}"),
            ("Scotch Gambit main line",
             "e4 e5 Nf3 Nc6 d4 exd4 Bc4 {White prefers development to regaining the pawn.} Nf6 e5 "
             "d5! {The correct counter-strike.} Bb5 Ne4 Nxd4 Bd7 Bxc6 bxc6 O-O Bc5 "
             "{Roughly equal; Black is fully developed.}"),
        ],
    },
    {
        "id": "vienna-game",
        "name": "Vienna Game",
        "family": "Vienna Game",
        "eco": "C25-C29",
        "for": "white",
        "level": 1200,
        "summary": "2.Nc3 keeps the f-pawn free for f4. Can be played quietly (Bc4, d3) or "
                   "aggressively with the Vienna Gambit.",
        "ideas": [
            "White: f4 opens the f-file against f7, as in the King's Gambit but better prepared.",
            "Black: ...d5 in the centre is the standard answer to f4.",
            "Watch for Qh5 / Qf3 tactics against f7 in the 3.Bc4 lines.",
        ],
        "lines": [
            ("Vienna Gambit 3.f4 d5",
             "e4 e5 Nc3 Nf6 f4 d5! {Black hits back in the centre.} fxe5 Nxe4 Nf3 Be7 d4 O-O Bd3 f5 "
             "exf6 Bxf6 {Equal; Black's pieces are active and the e4-knight was well supported.}"),
            ("Quiet Vienna with Bc4 and d3",
             "e4 e5 Nc3 Nf6 Bc4 Nc6 d3 Bb4 {Pinning to pressure e4.} Nf3 d6 O-O Bxc3 bxc3 "
             "{White gets the bishop pair; Black gets a better pawn structure.}"),
            ("Frankenstein-Dracula (know the danger)",
             "e4 e5 Nc3 Nf6 Bc4 Nxe4 {The fork trick.} Qh5 Nd6 Bb3 Nc6 Nb5 g6 Qf3 f5 Qd5 Qe7 Nxc7+ "
             "Kd8 Nxa8 b6 {Black is a rook down but traps the a8-knight and gets a big centre. "
             "Very sharp: at club level 4.Qh5 players should know this line exists.}"),
        ],
    },
    {
        "id": "kings-gambit",
        "name": "King's Gambit",
        "family": "King's Gambit",
        "eco": "C30-C39",
        "for": "both",
        "level": 1500,
        "summary": "1.e4 e5 2.f4: a romantic pawn sacrifice for the centre and the f-file. "
                   "Mainly here so Black knows a calm, healthy answer.",
        "ideas": [
            "White: d4, Bc4 and O-O with pressure on f7; the f4 pawn is the target.",
            "Black: the simplest antidote is to return the pawn with ...d5.",
            "Declining with ...Bc5 stops White castling for a long time.",
        ],
        "lines": [
            ("Accepted, Modern Defence 3...d5",
             "e4 e5 f4 exf4 Nf3 d5 {Returning the pawn for free development.} exd5 Nf6 Bc4 Nxd5 O-O "
             "Be7 {Black is comfortable and still holds the f4 pawn for now.}"),
            ("Declined with 2...Bc5",
             "e4 e5 f4 Bc5 {The bishop stops White castling short.} Nf3 d6 c3 Nf6 d4 exd4 cxd4 Bb4+ "
             "{Black develops with tempo and challenges the centre.}"),
            ("Falkbeer Counter-Gambit",
             "e4 e5 f4 d5 exd5 e4 {A cramping pawn on e4 hampers White's development.} d3 Nf6 dxe4 "
             "Nxe4 Nf3 Bc5 {Active pieces for Black.}"),
        ],
    },
    {
        "id": "petrov-defence",
        "name": "Petrov (Russian) Defence",
        "family": "Petrov Defence",
        "eco": "C42-C43",
        "for": "black",
        "level": 1200,
        "summary": "2...Nf6 counter-attacks e4 instead of defending e5. Very solid and symmetrical; "
                   "learn one trap and one rule (don't take on e4 too early).",
        "ideas": [
            "Golden rule: after 3.Nxe5, first 3...d6, only then ...Nxe4.",
            "Black aims for a solid centre with ...d5, ...Bd6/Be7, ...O-O.",
            "White's best tries are c4 to pressure d5, or early Nc3 with queenside castling.",
        ],
        "lines": [
            ("Classical main line",
             "e4 e5 Nf3 Nf6 Nxe5 d6! {Kick the knight first.} Nf3 Nxe4 d4 d5 Bd3 Nc6 O-O Be7 c4 Nb4 "
             "Be2 O-O {Balanced; the e4-knight is well anchored.}"),
            ("3.d4 Steinitz Attack",
             "e4 e5 Nf3 Nf6 d4 Nxe4 Bd3 d5 Nxe5 Nd7 Nxd7 Bxd7 O-O Bd6 {Symmetrical and equal.}"),
            ("Trap: 3...Nxe4? 4.Qe2",
             "e4 e5 Nf3 Nf6 Nxe5 Nxe4? Qe2 Nf6?? {Natural, but it loses the queen.} Nc6+ "
             "{Discovered check from the queen on e2 wins Black's queen on d8. After 4...Qe7 5.Qxe4 d6 "
             "6.d4 White is just a pawn up.}"),
        ],
    },
    {
        "id": "philidor-defence",
        "name": "Philidor Defence",
        "family": "Philidor Defence",
        "eco": "C41",
        "for": "black",
        "level": 1200,
        "summary": "2...d6 supports e5 with a pawn. Solid but passive; the Hanham set-up "
                   "(...Nf6, ...Nbd7, ...Be7, ...c6) is the healthy version.",
        "ideas": [
            "Black keeps a pawn on e5 at all costs (the 'strongpoint').",
            "Beware Bc4 + Ng5 tactics against f7 before Black castles.",
            "Plans: ...c6, ...b5 queenside space; later ...exd4 and ...Re8.",
        ],
        "lines": [
            ("Hanham set-up",
             "e4 e5 Nf3 d6 d4 Nf6 Nc3 Nbd7 Bc4 Be7 O-O O-O Re1 c6 a4 "
             "{White has more space; Black is solid and waits for ...exd4 or ...b5.}"),
            ("Trap: Légal's Mate",
             "e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6? Nxe5! {The pin is not real.} Bxd1?? Bxf7+ Ke7 Nd5# "
             "{Three minor pieces mate the king. Lesson: a pinned piece can still move if the "
             "result is better than the queen.}"),
        ],
    },
    {
        "id": "open-game-traps",
        "name": "Open Game Traps",
        "family": "Traps",
        "eco": "C20-C57",
        "for": "both",
        "level": 1000,
        "summary": "Short tactical sequences that decide many club games. Know them from both sides.",
        "ideas": [
            "Most traps punish greed (taking a pawn) or early queen moves.",
            "If something looks free in the opening, look for a check or a discovered attack first.",
        ],
        "lines": [
            ("Stopping Scholar's Mate",
             "e4 e5 Qh5 Nc6 Bc4 g6! {Blocks the queen and gains time.} Qf3 Nf6! "
             "{Blocks the queen's line to f7 and develops. Black is already comfortable.} Ne2 Bg7"),
            ("Blackburne Shilling Gambit (punishing greed)",
             "e4 e5 Nf3 Nc6 Bc4 Nd4?! Nxe5? {Greedy; 4.Nxd4 or 4.O-O is correct.} Qg5! Nxf7 Qxg2 "
             "Rf1 Qxe4+ Be2 Nf3# {A smothered-style mate.}"),
            ("Damiano Defence refuted",
             "e4 e5 Nf3 f6? {Weakens the king.} Nxe5! fxe5 Qh5+ Ke7 Qxe5+ Kf7 Bc4+ "
             "{White's attack is overwhelming. 3...Qe7 is Black's only try, and it is still bad.}"),
            ("Stafford Gambit: 7.Bg5?? trap",
             "e4 e5 Nf3 Nf6 Nxe5 Nc6 Nxc6 dxc6 d3 Bc5 Bg5?? {Pinning the knight looks natural.} Nxe4! "
             "Bxd8 Bxf2+ Ke2 Bg4# {Correct for White is 5.e5 or 5.d3 followed by Be2.}"),
            ("Fishing Pole (Ruy Lopez, don't open the h-file)",
             "e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Ng4 h3 h5 hxg4? {Taking the bait opens the h-file.} hxg4 "
             "Nh2? Qh4 {Black threatens ...Qxh2 with the rook behind it. Simply 6.d3 or 6.c3 "
             "ignores the knight and keeps White better.}"),
        ],
    },
]
