"""1.e4 without 1...e5 — Semi-Open Games."""

OPENINGS = [
    {
        "id": "sicilian-najdorf",
        "name": "Sicilian Najdorf (practical club lines)",
        "family": "Sicilian Defence",
        "eco": "B90-B99",
        "for": "black",
        "level": 1500,
        "summary": "5...a6: flexible, controls b5, prepares ...e5 or ...e6. Learn the ideas, not 25 moves "
                   "of theory: ...e5 against quiet set-ups, queenside play with ...b5 against attacks.",
        "ideas": [
            "Black: ...e5 gains central space and leaves d5 as the key square to watch.",
            "Black: ...b5, ...Bb7, ...Nbd7 for queenside counterplay; the c-file is Black's highway.",
            "White (English Attack): f3, Qd2, O-O-O and g4-g5 to storm the kingside.",
        ],
        "lines": [
            ("6.Be2 Classical (positional)",
             "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be2 e5 {Kicks the knight and claims the centre.} "
             "Nb3 Be7 O-O O-O Be3 Be6 {Black controls d5 enough; plans ...Nbd7, ...Rc8, ...b5.}"),
            ("6.Be3 English Attack",
             "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5 Nb3 Be6 f3 Be7 Qd2 O-O O-O-O Nbd7 g4 "
             "{Opposite-side castling: a pawn race. Black answers with ...b5-b4 quickly.} b5"),
        ],
    },
    {
        "id": "sicilian-dragon",
        "name": "Sicilian Dragon",
        "family": "Sicilian Defence",
        "eco": "B70-B79",
        "for": "black",
        "level": 1500,
        "summary": "The g7-bishop breathes fire along the long diagonal. Sharp and attacking; "
                   "the Yugoslav Attack is the critical test.",
        "ideas": [
            "Black: ...Rc8, ...Ne5-c4 and the exchange sacrifice ...Rxc3 are thematic.",
            "White: Be3, Qd2, Bh6 to trade the Dragon bishop, then h4-h5 to open the h-file.",
            "The game is decided by speed—count tempi for both attacks.",
        ],
        "lines": [
            ("Yugoslav Attack",
             "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Bg7 f3 O-O Qd2 Nc6 Bc4 Bd7 O-O-O Rc8 Bb3 "
             "Ne5 {The knight heads for c4 to trade White's bishop and open the c-file.}"),
            ("Classical 6.Be2 (quieter)",
             "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be2 Bg7 O-O O-O Be3 Nc6 Nb3 Be6 "
             "{Comfortable for Black: ...Rc8, ...a5-a4 and ...Qc7 are standard.}"),
        ],
    },
    {
        "id": "sicilian-accelerated-dragon",
        "name": "Sicilian Accelerated Dragon",
        "family": "Sicilian Defence",
        "eco": "B34-B39",
        "for": "black",
        "level": 1200,
        "summary": "Black plays ...g6 before ...d6 so that ...d5 in one move becomes possible. "
                   "Avoids the Yugoslav Attack; White's best is the Maroczy Bind (c4).",
        "ideas": [
            "Black: ...d5 in one go is the equaliser when White plays an early f3/Qd2.",
            "Against the Maroczy (c4) Black plays for ...Nxd4, ...Be6, ...a5 and ...Qa5 (Gurgenidze).",
            "Trade pieces: Black's position improves in the endgame against the bind.",
        ],
        "lines": [
            ("Classical with Be3/Bc4",
             "e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 g6 Nc3 Bg7 Be3 Nf6 Bc4 O-O Bb3 d6 f3 Bd7 Qd2 Nxd4 Bxd4 b5 "
             "{Queenside counterplay starts at once.}"),
            ("Maroczy Bind (Gurgenidze set-up)",
             "e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 g6 c4 {The bind: pawns on c4 and e4 restrain ...d5 and ...b5.} "
             "Nf6 Nc3 d6 Be2 Nxd4 Qxd4 Bg7 Be3 O-O Qd2 Be6 {Plans: ...Qa5, ...Rfc8, ...a6 and ...b5.}"),
        ],
    },
    {
        "id": "sicilian-anti-sicilians",
        "name": "Anti-Sicilians (Alapin, Smith-Morra, Closed, Grand Prix)",
        "family": "Sicilian Defence",
        "eco": "B21-B26",
        "for": "both",
        "level": 1000,
        "summary": "What you will meet most below 1500. For White: low-theory weapons. "
                   "For Black: one sound answer to each.",
        "ideas": [
            "Alapin (2.c3): Black hits e4 at once with ...Nf6 or ...d5.",
            "Smith-Morra: accepting is fine if Black develops carefully and avoids the Siberian trap.",
            "Closed/Grand Prix: Black fianchettoes with ...g6, ...Bg7 and plays ...d6/...e6 + ...Nge7.",
        ],
        "lines": [
            ("Alapin 2...Nf6",
             "e4 c5 c3 Nf6 e5 Nd5 d4 cxd4 Nf3 Nc6 cxd4 d6 Bc4 Nb6 Bb5 dxe5 Nxe5 Bd7 "
             "{Equal: Black has dissolved White's centre.}"),
            ("Alapin 2...d5",
             "e4 c5 c3 d5 exd5 Qxd5 d4 Nf6 Nf3 e6 Be2 Nc6 O-O cxd4 cxd4 Be7 "
             "{White gets an isolated d-pawn; Black aims to blockade on d5.}"),
            ("Smith-Morra Gambit accepted",
             "e4 c5 d4 cxd4 c3 dxc3 Nxc3 {A pawn for fast development and open lines.} Nc6 Nf3 d6 Bc4 "
             "e6 O-O Nf6 Qe2 Be7 Rd1 e5 {Black closes the d-file and keeps the extra pawn.}"),
            ("Smith-Morra declined 3...Nf6",
             "e4 c5 d4 cxd4 c3 Nf6 e5 Nd5 cxd4 d6 Nf3 Nc6 Bc4 Nb6 Bb5 dxe5 "
             "{Transposes to a comfortable Alapin for Black.}"),
            ("Siberian Trap (Smith-Morra)",
             "e4 c5 d4 cxd4 c3 dxc3 Nxc3 Nc6 Nf3 e6 Bc4 Qc7 O-O Nf6 Qe2 Ng4! h3?? Nd4! "
             "{Hits the queen and clears the way for ...Qh2.} Nxd4 Qh2# "),
            ("Closed Sicilian",
             "e4 c5 Nc3 Nc6 g3 g6 Bg2 Bg7 d3 d6 Be3 e6 Qd2 Rb8 Nge2 Nd4 "
             "{Black expands on the queenside with ...b5-b4; White plans f4-f5.}"),
            ("Grand Prix Attack",
             "e4 c5 Nc3 Nc6 f4 g6 Nf3 Bg7 Bc4 e6! {Blunts the c4-bishop and prepares ...d5.} O-O Nge7 "
             "d3 d5 Bb3 O-O {Black is solid; White's f4-f5 is no longer dangerous.}"),
        ],
    },
    {
        "id": "french-defence",
        "name": "French Defence",
        "family": "French Defence",
        "eco": "C00-C19",
        "for": "black",
        "level": 1200,
        "summary": "1...e6 and 2...d5: a solid pawn chain. Black's freeing breaks are ...c5 and ...f6. "
                   "The light-squared bishop is the long-term problem piece.",
        "ideas": [
            "Attack the base of White's chain: ...c5 hits d4, ...f6 hits e5.",
            "Advance: ...Qb6 and ...Nc6 pile up on d4.",
            "Plan to trade or activate the c8-bishop (...b6+...Ba6, or ...Bd7-b5).",
            "White attacks on the kingside where the e5 pawn gives space.",
        ],
        "lines": [
            ("Advance Variation",
             "e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3 Qb6 {Maximum pressure on d4.} a3 c4 {Gains queenside space; "
             "...Na5-b3 is the idea.} Nbd2 Na5 Be2 Bd7 O-O Ne7"),
            ("Exchange Variation",
             "e4 e6 d4 d5 exd5 exd5 {Symmetrical; Black's c8-bishop is freed.} Nf3 Nf6 Bd3 Bd6 O-O O-O "
             "Bg5 Bg4 Nbd2 Nbd7 c3 c6 {Equal. Play for the open e-file.}"),
            ("Winawer 3...Bb4",
             "e4 e6 d4 d5 Nc3 Bb4 e5 c5 a3 Bxc3+ bxc3 Ne7 Qg4 O-O Bd3 Nbc6 "
             "{Black accepts kingside pressure for a strong queenside: ...Qa5, ...c4, ...f5.}"),
            ("Classical 3...Nf6 4.Bg5",
             "e4 e6 d4 d5 Nc3 Nf6 Bg5 Be7 e5 Nfd7 Bxe7 Qxe7 f4 O-O Nf3 c5 Qd2 Nc6 dxc5 "
             "{Black recaptures with ...Nxc5 or ...Qxc5 and plays ...f6.}"),
            ("Steinitz 4.e5",
             "e4 e6 d4 d5 Nc3 Nf6 e5 Nfd7 f4 c5 Nf3 Nc6 Be3 cxd4 Nxd4 Bc5 Qd2 O-O O-O-O a6 "
             "{Opposite castling: Black's ...b5-b4 vs White's kingside storm.}"),
            ("Tarrasch 3.Nd2 c5",
             "e4 e6 d4 d5 Nd2 c5 exd5 Qxd5 Ngf3 cxd4 Bc4 Qd6 O-O Nf6 Nb3 Nc6 Nbxd4 a6 "
             "{Black has a healthy position with easy development.}"),
            ("Tarrasch 3...Nf6",
             "e4 e6 d4 d5 Nd2 Nf6 e5 Nfd7 Bd3 c5 c3 Nc6 Ne2 cxd4 cxd4 f6 "
             "{The standard break against the e5 point.}"),
            ("Rubinstein 3...dxe4",
             "e4 e6 d4 d5 Nc3 dxe4 Nxe4 Nd7 Nf3 Ngf6 Nxf6+ Nxf6 Bd3 c5 "
             "{Low-risk: Black gives up the centre for quick, solid development.}"),
        ],
    },
    {
        "id": "caro-kann",
        "name": "Caro-Kann Defence",
        "family": "Caro-Kann Defence",
        "eco": "B10-B19",
        "for": "black",
        "level": 1000,
        "summary": "1...c6 and 2...d5: like the French but the c8-bishop gets out before ...e6. "
                   "Very solid; a superb choice for improving players.",
        "ideas": [
            "Develop the bishop to f5 or g4 before playing ...e6.",
            "Advance: ...c5 is the key break; ...Nc6, ...Qb6 pressure d4.",
            "Classical: ...Bg6/Bh7 retreat against h4-h5; castle queenside or keep the king in the centre.",
            "Never play ...Ngf6 too early against Qe2 + Nd6# (see trap).",
        ],
        "lines": [
            ("Advance Variation (Short system)",
             "e4 c6 d4 d5 e5 Bf5 {The bishop gets out before ...e6.} Nf3 e6 Be2 c5 O-O Nc6 c3 cxd4 "
             "cxd4 Nge7 Nc3 Nc8 {The knight heads to b6 to control c4 and d5.}"),
            ("Classical 4...Bf5",
             "e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6 Nf3 Nd7 h5 Bh7 Bd3 Bxd3 Qxd3 e6 Bd2 Ngf6 "
             "O-O-O Be7 {Black is solid; plans ...c5 or ...Qc7 and ...O-O-O.}"),
            ("Exchange Variation",
             "e4 c6 d4 d5 exd5 cxd5 Bd3 Nc6 c3 Nf6 Bf4 Bg4 Qb3 Qd7 Nd2 e6 Ngf3 Bxf3 "
             "{A Carlsbad-type structure: Black plays the minority attack ...b5-b4.}"),
            ("Panov-Botvinnik Attack",
             "e4 c6 d4 d5 exd5 cxd5 c4 Nf6 Nc3 e6 Nf3 Bb4 cxd5 Nxd5 Bd2 Nc6 Bd3 O-O O-O Be7 "
             "{An isolated queen's pawn position: blockade on d5 and trade pieces.}"),
            ("Trap: smothered mate 6.Nd6#",
             "e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nd7 Qe2 Ngf6?? Nd6# "
             "{The e7 pawn cannot capture and the king is smothered. 5...Ndf6 or 5...e6 is safe.}"),
        ],
    },
    {
        "id": "scandinavian",
        "name": "Scandinavian Defence",
        "family": "Scandinavian Defence",
        "eco": "B01",
        "for": "black",
        "level": 1000,
        "summary": "1...d5 challenges e4 immediately. Simple structure (Caro-Kann-like) and little theory.",
        "ideas": [
            "After Nc3 the queen goes to a5 (or d6) and Black plays ...c6, ...Bf5, ...e6.",
            "Watch for Nd5 and Bd2 tricks against the queen on a5.",
            "2...Nf6 is a gambit-style alternative aiming to recapture on d5 with the knight.",
        ],
        "lines": [
            ("3...Qa5 main line",
             "e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3 c6 Bc4 Bf5 Bd2 e6 Nd5 {A trick to know.} Qd8 "
             "Nxf6+ Qxf6 {Black is solid: ...Nd7, ...Bd6, ...O-O.}"),
            ("3...Qd6 Modern line",
             "e4 d5 exd5 Qxd5 Nc3 Qd6 d4 Nf6 Nf3 a6 {Prevents Nb5 hitting the queen.} Be2 Bf5 O-O e6"),
            ("2...Nf6",
             "e4 d5 exd5 Nf6 d4 Nxd5 Nf3 g6 c4 Nb6 Nc3 Bg7 "
             "{Black pressures d4 with ...O-O, ...Nc6 and ...Bg4.}"),
        ],
    },
    {
        "id": "pirc-modern",
        "name": "Pirc Defence",
        "family": "Pirc Defence",
        "eco": "B07-B09",
        "for": "black",
        "level": 1500,
        "summary": "Black lets White build a centre and attacks it later with ...e5 or ...c5. "
                   "Flexible but requires care against aggressive set-ups.",
        "ideas": [
            "Black: ...e5 or ...c5 at the right moment; ...c6 + ...b5 against the 150 Attack.",
            "White: Be3 + Qd2 + Bh6 to trade the g7-bishop; f4 and e5 in the Austrian Attack.",
        ],
        "lines": [
            ("150 Attack (Be3, Qd2)",
             "e4 d6 d4 Nf6 Nc3 g6 Be3 c6 {Prepares queenside expansion.} Qd2 b5 f3 Nbd7 "
             "{Black plays ...Bb7 and ...a6 or ...e5 depending on White's set-up.}"),
            ("Classical 4.Nf3",
             "e4 d6 d4 Nf6 Nc3 g6 Nf3 Bg7 Be2 O-O O-O c6 a4 Nbd7 {Black plays ...e5 next.}"),
            ("Austrian Attack",
             "e4 d6 d4 Nf6 Nc3 g6 f4 Bg7 Nf3 O-O Bd3 Na6 O-O c5 d5 Rb8 "
             "{Black plays on the queenside with ...b5 before White's centre rolls.}"),
        ],
    },
    {
        "id": "alekhine",
        "name": "Alekhine's Defence",
        "family": "Alekhine Defence",
        "eco": "B02-B05",
        "for": "black",
        "level": 1500,
        "summary": "1...Nf6 provokes White's pawns forward, then undermines them. Surprise value at club level.",
        "ideas": [
            "Black: ...d6 and ...Bg4 pressure d4; ...Nb6 sits safely.",
            "White: keep the centre supported; don't over-extend with every pawn.",
        ],
        "lines": [
            ("Modern Variation 4.Nf3",
             "e4 Nf6 e5 Nd5 d4 d6 Nf3 Bg4 Be2 e6 O-O Be7 c4 Nb6 h3 Bh5 Nc3 O-O Be3 d5 "
             "{Black has a French-like structure with the bishop already outside the chain.}"),
            ("Exchange Variation",
             "e4 Nf6 e5 Nd5 d4 d6 c4 Nb6 exd6 cxd6 Nc3 g6 Be3 Bg7 Rc1 O-O "
             "{Black pressures d4 with ...Nc6 and ...Bg4.}"),
        ],
    },
]
