"""1.d4 openings, Indian defences and flank openings."""

OPENINGS = [
    {
        "id": "queens-gambit-declined",
        "name": "Queen's Gambit Declined",
        "family": "Queen's Gambit",
        "eco": "D30-D69",
        "for": "both",
        "level": 1200,
        "summary": "1.d4 d5 2.c4 e6: the classical, rock-solid answer. The model for learning "
                   "pawn structures (Carlsbad, minority attack, hanging pawns).",
        "ideas": [
            "Black: develop, castle, then free the game with ...c5 or ...e5; solve the c8-bishop (...b6+...Bb7).",
            "White (Exchange): the minority attack b4-b5 creates a weak c-pawn.",
            "White: Bg5 pins the f6-knight to increase pressure on d5.",
        ],
        "lines": [
            ("Tartakower Variation",
             "d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 h6 Bh4 b6 {The fianchetto solves the c8-bishop.} "
             "cxd5 Nxd5 Bxe7 Qxe7 Nxd5 exd5 Rc1 Be6 {Equal; Black aims for ...c5.}"),
            ("Exchange Variation (Carlsbad)",
             "d4 d5 c4 e6 Nc3 Nf6 cxd5 exd5 Bg5 c6 e3 Be7 Bd3 Nbd7 Qc2 O-O Nge2 Re8 O-O Nf8 "
             "{White plans the minority attack (Rab1, b4-b5) or f3+e4; Black aims at the kingside.}"),
            ("Trap: the Elephant Trap",
             "d4 d5 c4 e6 Nc3 Nf6 Bg5 Nbd7 cxd5 exd5 Nxd5?? {The pin looks real but it isn't.} Nxd5! "
             "Bxd8 Bb4+ Qd2 Bxd2+ Kxd2 Kxd8 {Black has won a piece.}"),
        ],
    },
    {
        "id": "queens-gambit-accepted",
        "name": "Queen's Gambit Accepted",
        "family": "Queen's Gambit",
        "eco": "D20-D29",
        "for": "black",
        "level": 1200,
        "summary": "2...dxc4 gives up the centre temporarily for free development. Do not try to keep the pawn.",
        "ideas": [
            "Black: ...Nf6, ...e6, ...c5 and ...a6/...b5 for queenside space.",
            "Holding c4 with ...b5 usually backfires (a4 undermines it).",
            "White: Bxc4, O-O and an eventual d4-d5 or e3-e4 break.",
        ],
        "lines": [
            ("Classical 3.Nf3 Nf6 4.e3",
             "d4 d5 c4 dxc4 Nf3 Nf6 e3 e6 Bxc4 c5 O-O a6 dxc5 Qxd1 Rxd1 Bxc5 "
             "{A symmetrical, equal endgame-like position.}"),
            ("Central 3.e4",
             "d4 d5 c4 dxc4 e4 e5 {Counter-strike in the centre.} Nf3 exd4 Bxc4 Bb4+ Nbd2 Nc6 O-O "
             "{Black keeps the d4 pawn for now; ...Nf6 and ...O-O follow.}"),
            ("Trap: holding the pawn with ...b5",
             "d4 d5 c4 dxc4 e3 b5? a4 c6 axb5 cxb5 Qf3 {The a8-rook is lost. Lesson: don't hang on to c4.}"),
        ],
    },
    {
        "id": "slav-defence",
        "name": "Slav Defence",
        "family": "Queen's Gambit",
        "eco": "D10-D19",
        "for": "black",
        "level": 1200,
        "summary": "2...c6 supports d5 without blocking the c8-bishop. Solid, popular at all levels.",
        "ideas": [
            "Black develops ...Bf5 or ...Bg4 before ...e6.",
            "In the main line Black takes on c4 and the bishop comes out with tempo.",
            "Exchange Slav: symmetrical but not dead; watch the c-file.",
        ],
        "lines": [
            ("Main line 4...dxc4 5.a4 Bf5",
             "d4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 {Stops ...b5.} Bf5 e3 e6 Bxc4 Bb4 O-O O-O Qe2 Nbd7 "
             "{Black is solid: ...Bg6, ...c5 or ...e5 later.}"),
            ("Exchange Slav",
             "d4 d5 c4 c6 cxd5 cxd5 Nc3 Nf6 Bf4 Nc6 e3 Bf5 Nf3 e6 Bb5 Nd7 "
             "{Symmetrical; whoever controls the c-file first is slightly better.}"),
        ],
    },
    {
        "id": "london-system",
        "name": "London System",
        "family": "London System",
        "eco": "D02, A46-A48",
        "for": "both",
        "level": 1000,
        "summary": "A set-up: d4, Bf4, e3, Nf3, c3, Nbd2, Bd3. Same plan against almost everything—"
                   "excellent for players with limited study time.",
        "ideas": [
            "White: Ne5 + f4 for a kingside attack, or h3/Bh2 to keep the bishop.",
            "Always meet ...Bd6 with Bg3 (or Bxd6) to keep the structure intact.",
            "Black's best tries: ...c5 + ...Qb6 attacking b2, or a King's Indian set-up with ...e5.",
        ],
        "lines": [
            ("vs ...d5 and ...c5",
             "d4 d5 Bf4 Nf6 e3 e6 Nf3 c5 c3 Nc6 Nbd2 Bd6 Bg3 O-O Bd3 b6 Ne5 Bb7 "
             "{White can play f4 and Qf3 for a kingside attack.}"),
            ("vs King's Indian set-up",
             "d4 Nf6 Bf4 g6 e3 Bg7 Nf3 O-O Be2 d6 h3 {A retreat square for the bishop against ...Nh5.} "
             "c5 c3 Nc6 O-O"),
            ("Black's ...Qb6 plan",
             "d4 d5 Bf4 c5 e3 Nc6 c3 Qb6 {Attacks b2.} Qb3 c4 Qc2 Bf5 {Hits the queen with tempo.} "
             "Qc1 e6 Nd2 {Black has gained space and comfortable development.}"),
        ],
    },
    {
        "id": "kings-indian",
        "name": "King's Indian Defence",
        "family": "King's Indian Defence",
        "eco": "E60-E99",
        "for": "black",
        "level": 1500,
        "summary": "Black allows a big White centre, then strikes with ...e5 and attacks on the kingside "
                   "with ...f5. Dynamic and double-edged.",
        "ideas": [
            "Black: ...e5, and when White closes with d5, ...Nh5/...Nd7 and ...f5-f4-g5 attack.",
            "White: queenside expansion with c5 and b4; the c-file is White's target.",
            "In closed lines the race decides the game—don't waste tempi.",
        ],
        "lines": [
            ("Classical Mar del Plata",
             "d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 O-O Nc6 d5 Ne7 Ne1 Nd7 Be3 f5 f3 f4 Bf2 g5 "
             "{The famous race: Black's kingside pawns vs White's c5 break.}"),
            ("Samisch with the ...Qh4+ trick",
             "d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f3 O-O Be3 e5 d5 Nh5 Qd2 Qh4+ g3 Nxg3 Qf2 Nxf1 Qxh4 Nxe3 "
             "Ke2 Nxc4 {Black has three pawns and a piece for the queen with active play—"
             "a known, playable line.}"),
        ],
    },
    {
        "id": "nimzo-indian",
        "name": "Nimzo-Indian Defence",
        "family": "Nimzo-Indian Defence",
        "eco": "E20-E59",
        "for": "black",
        "level": 1500,
        "summary": "3...Bb4 pins the c3-knight to control e4. Black often gives the bishop pair to "
                   "double White's pawns. One of Black's most respected defences.",
        "ideas": [
            "Black: control e4 (...Ne4, ...b6+...Bb7, ...d5).",
            "After ...Bxc3 bxc3 attack the doubled c-pawns with ...c5, ...Na5, ...Ba6.",
            "White: use the bishop pair and open the centre.",
        ],
        "lines": [
            ("Rubinstein 4.e3",
             "d4 Nf6 c4 e6 Nc3 Bb4 e3 O-O Bd3 d5 Nf3 c5 O-O Nc6 a3 Bxc3 bxc3 dxc4 Bxc4 Qc7 "
             "{Black plays ...e5 to fight White's centre.}"),
            ("Classical 4.Qc2",
             "d4 Nf6 c4 e6 Nc3 Bb4 Qc2 {Recaptures on c3 with the queen, no doubled pawns.} O-O a3 "
             "Bxc3+ Qxc3 b6 Bg5 Bb7 f3 h6 Bh4 d5 e3 Nbd7"),
        ],
    },
    {
        "id": "queens-indian",
        "name": "Queen's Indian Defence",
        "family": "Queen's Indian Defence",
        "eco": "E12-E19",
        "for": "black",
        "level": 1500,
        "summary": "Black answers 3.Nf3 (avoiding the Nimzo) with ...b6, controlling e4 from b7 or a6.",
        "ideas": [
            "Black fights for the light squares, especially e4.",
            "...Ba6 hits c4; ...d5 and ...c5 to free the game.",
        ],
        "lines": [
            ("Fianchetto 4.g3 Ba6",
             "d4 Nf6 c4 e6 Nf3 b6 g3 Ba6 b3 Bb4+ Bd2 Be7 Bg2 c6 Bc3 d5 Ne5 Nfd7 Nxd7 Nxd7 Nd2 O-O "
             "O-O {Solid; Black plays ...Rc8 and ...c5.}"),
        ],
    },
    {
        "id": "grunfeld",
        "name": "Grünfeld Defence",
        "family": "Grünfeld Defence",
        "eco": "D70-D99",
        "for": "black",
        "level": 1500,
        "summary": "3...d5: Black lets White build a big centre, then attacks it with pieces "
                   "(...Bg7, ...c5, ...Nc6, ...Qa5).",
        "ideas": [
            "Everything targets d4: g7-bishop, ...c5, ...Nc6, ...Qb6/Qa5, ...Bg4.",
            "White must keep the centre defended and use it for a kingside attack.",
        ],
        "lines": [
            ("Exchange Variation (modern 7.Nf3)",
             "d4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3 Bg7 Nf3 c5 Be3 Qa5 Qd2 O-O Rc1 "
             "{Black trades queens or plays ...cxd4 with an active queenside majority.}"),
            ("Exchange Variation with Bc4",
             "d4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3 Bg7 Bc4 c5 Ne2 Nc6 Be3 O-O O-O "
             "{Black continues ...Bg4 and ...cxd4 to undermine the centre.}"),
        ],
    },
    {
        "id": "catalan",
        "name": "Catalan Opening",
        "family": "Catalan",
        "eco": "E01-E09",
        "for": "white",
        "level": 1500,
        "summary": "White combines d4/c4 with a kingside fianchetto. Long-term pressure on the long diagonal.",
        "ideas": [
            "The g2-bishop pins Black's queenside down; regaining c4 is usually easy.",
            "Black: ...dxc4 and ...b5/...a6 or solid ...c6 + ...Nbd7.",
        ],
        "lines": [
            ("Open Catalan",
             "d4 Nf6 c4 e6 g3 d5 Bg2 Be7 Nf3 O-O O-O dxc4 Qc2 a6 Qxc4 b5 Qc2 Bb7 "
             "{Black has solved the c8-bishop; White has a small, lasting edge.}"),
        ],
    },
    {
        "id": "dutch",
        "name": "Dutch Defence",
        "family": "Dutch Defence",
        "eco": "A80-A99",
        "for": "black",
        "level": 1500,
        "summary": "1...f5 grabs e4 and prepares a kingside attack. Unbalanced; the Leningrad "
                   "(...g6) is the most practical.",
        "ideas": [
            "Black: ...Qe8-h5 or ...e5 break; kingside attack with ...f4 or ...g5.",
            "White: e4 break and pressure on the weakened e6 / g6 squares.",
            "Beware early h4-h5 and Qd3/Bxh7 tactics—the king is a little airy.",
        ],
        "lines": [
            ("Leningrad Variation",
             "d4 f5 g3 Nf6 Bg2 g6 Nf3 Bg7 O-O O-O c4 d6 Nc3 Qe8 d5 Na6 "
             "{Black prepares ...e5 or ...c6 and ...Nc7.}"),
            ("Classical (Ilyin-Zhenevsky)",
             "d4 f5 g3 Nf6 Bg2 e6 Nf3 Be7 O-O O-O c4 d6 Nc3 Qe8 {The queen heads to h5 or g6.}"),
            ("Staunton Gambit (know it as Black)",
             "d4 f5 e4 fxe4 Nc3 Nf6 Bg5 Nc6 d5 Ne5 Qd4 Nf7 Bxf6 exf6 Nxe4 "
             "{White regains the pawn with a lead in development.}"),
        ],
    },
    {
        "id": "d4-gambits-traps",
        "name": "1.d4 Gambits and Traps (Albin, Englund, Budapest)",
        "family": "Traps",
        "eco": "A40, A51-A52, D08-D09",
        "for": "both",
        "level": 1000,
        "summary": "Offbeat replies to 1.d4 that score well against unprepared players. Learn the trap "
                   "from both sides.",
        "ideas": [
            "Against gambits: develop quickly, return material if needed, don't get greedy.",
        ],
        "lines": [
            ("Albin Counter-Gambit: Lasker Trap",
             "d4 d5 c4 e5 dxe5 d4 e3? Bb4+ Bd2 dxe3! Bxb4?? exf2+ Ke2 fxg1=N+ "
             "{Under-promotion with check: Black wins material. Correct for White is 4.Nf3.}"),
            ("Albin Counter-Gambit: main line",
             "d4 d5 c4 e5 dxe5 d4 Nf3 Nc6 g3 Be6 Nbd2 Qd7 Bg2 O-O-O O-O "
             "{White keeps the extra pawn; Black has attacking chances.}"),
            ("Englund Gambit Trap",
             "d4 e5? dxe5 Nc6 Nf3 Qe7 Bf4 Qb4+ Bd2 Qxb2 Bc3?? {Natural but losing.} Bb4! Qd2 Bxc3 "
             "Qxc3 Qc1# {Correct is 6.Nc3, keeping White clearly better.}"),
            ("Budapest Gambit: Kieninger Trap",
             "d4 Nf6 c4 e5 dxe5 Ng4 Nf3 Nc6 Bf4 Bb4+ Nbd2 Qe7 a3 Ngxe5 axb4?? Nd3# "
             "{A smothered mate on d3. Correct is 8.Nxe5.}"),
            ("Budapest Gambit: main line",
             "d4 Nf6 c4 e5 dxe5 Ng4 Bf4 Nc6 Nf3 Bb4+ Nbd2 Qe7 e3 Ngxe5 Nxe5 Nxe5 Be2 O-O O-O "
             "{Black regains the pawn; White's position is slightly better.}"),
        ],
    },
    {
        "id": "english-opening",
        "name": "English Opening",
        "family": "English Opening",
        "eco": "A10-A39",
        "for": "both",
        "level": 1200,
        "summary": "1.c4: a flank opening; 1...e5 makes it a reversed Sicilian. Flexible and "
                   "positionally rich.",
        "ideas": [
            "White: g3/Bg2 fianchetto, pressure on d5 and the long diagonal.",
            "Black (1...e5): play like a Sicilian with colours reversed—an extra tempo for White.",
            "Symmetrical lines: queenside play with b4 or ...b5.",
        ],
        "lines": [
            ("Reversed Sicilian 1...e5",
             "c4 e5 Nc3 Nf6 g3 d5 cxd5 Nxd5 Bg2 Nb6 Nf3 Nc6 O-O Be7 d3 O-O "
             "{A reversed Dragon: White plays a3, b4 and Be3.}"),
            ("Symmetrical English",
             "c4 c5 Nc3 Nc6 g3 g6 Bg2 Bg7 Nf3 e6 O-O Nge7 d3 O-O {Plans: a3, Rb1, b4 for White.}"),
        ],
    },
    {
        "id": "reti-kia",
        "name": "Réti Opening and King's Indian Attack",
        "family": "Réti / KIA",
        "eco": "A04-A09",
        "for": "white",
        "level": 1200,
        "summary": "1.Nf3 with g3/Bg2. The KIA is a universal set-up (Nf3, g3, Bg2, O-O, d3, Nbd2, e4) "
                   "playable against almost anything.",
        "ideas": [
            "KIA: e4-e5 cramps Black, then Nf1-h2-g4 and h4 for a kingside attack.",
            "Réti: c4 pressure on d5 and a queenside fianchetto with b3/Bb2.",
        ],
        "lines": [
            ("Réti with c4 and b3",
             "Nf3 d5 g3 Nf6 Bg2 c6 O-O Bg4 c4 e6 b3 Nbd7 Bb2 Be7 d3 O-O Nbd2 "
             "{White probes the queenside; a slow manoeuvring game.}"),
            ("King's Indian Attack",
             "Nf3 d5 g3 Nf6 Bg2 c5 O-O Nc6 d3 e5 Nbd2 Be7 e4 O-O "
             "{White plays c3, Re1 and exd5 or Nc4; Black has a big centre.}"),
            ("KIA against the French",
             "e4 e6 d3 d5 Nd2 Nf6 Ngf3 c5 g3 Nc6 Bg2 Be7 O-O O-O e5 Nd7 Re1 b5 "
             "{Opposite-wing play: White attacks on the kingside, Black on the queenside.}"),
        ],
    },
]
