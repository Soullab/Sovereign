#!/usr/bin/env python3
"""
Build the club-level openings database (target: up to ~1500 Elo).

Reads the curated lines in openings/data/*.py, replays every move with
python-chess, and refuses to build if any move is illegal or any "+"/"#"
annotation does not match the real position.

Outputs (in openings/):
  pgn/<family>.pgn     one game per line (the web trainer skips variations,
                       so each line is its own game)
  pgn/ALL_OPENINGS.pgn everything in one file
  pgn/level-<elo>.pgn  cumulative study sets: 1000, 1200, 1500
  openings.json        machine-readable index (moves in SAN+UCI, final FEN)
  STUDY_GUIDE.md       human guide: openings by level, ideas, suggested repertoires

Usage:
  ./chess openings            (if wired into the launcher)
  python3 openings/build_openings_db.py [--check]
"""

import argparse
import importlib.util
import json
import re
import sys
from pathlib import Path

import chess
import chess.pgn

HERE = Path(__file__).resolve().parent
DATA_DIR = HERE / "data"
PGN_DIR = HERE / "pgn"
LEVELS = (1000, 1200, 1500)

NAG_MAP = {"!": chess.pgn.NAG_GOOD_MOVE, "?": chess.pgn.NAG_MISTAKE,
           "!!": chess.pgn.NAG_BRILLIANT_MOVE, "??": chess.pgn.NAG_BLUNDER,
           "!?": chess.pgn.NAG_SPECULATIVE_MOVE, "?!": chess.pgn.NAG_DUBIOUS_MOVE}

TOKEN_RE = re.compile(r"\{[^}]*\}|\S+")
SAN_RE = re.compile(r"^(?P<san>[^!?]+?)(?P<nag>[!?]{1,2})?$")


def load_openings():
    openings = []
    for path in sorted(DATA_DIR.glob("*.py")):
        spec = importlib.util.spec_from_file_location(path.stem, path)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        for o in mod.OPENINGS:
            o["_source"] = path.name
            openings.append(o)
    ids = [o["id"] for o in openings]
    dupes = {i for i in ids if ids.count(i) > 1}
    if dupes:
        raise SystemExit(f"Duplicate opening ids: {sorted(dupes)}")
    return openings


def parse_line(text):
    """Return (intro_comment, [(san, nag, comment), ...])."""
    intro, moves = [], []
    for tok in TOKEN_RE.findall(text):
        if tok.startswith("{"):
            comment = tok[1:-1].strip()
            if moves:
                san, nag, prev = moves[-1]
                moves[-1] = (san, nag, (prev + " " + comment).strip())
            else:
                intro.append(comment)
            continue
        m = SAN_RE.match(tok)
        if not m:
            raise ValueError(f"Unparseable token {tok!r}")
        moves.append((m.group("san"), m.group("nag"), ""))
    return " ".join(intro), moves


def replay(opening, line_name, text):
    """Validate a line; return dict with game + metadata. Raises ValueError on any error."""
    intro, moves = parse_line(text)
    board = chess.Board()
    game = chess.pgn.Game()
    node = game
    san_list, uci_list = [], []
    for ply, (san, nag, comment) in enumerate(moves, 1):
        where = f"{opening['id']} / {line_name} / ply {ply} ({san})"
        try:
            move = board.parse_san(san)
        except ValueError as e:
            raise ValueError(f"{where}: illegal or ambiguous move: {e}")
        real_san = board.san(move)
        board.push(move)
        if san.endswith("#") and not board.is_checkmate():
            raise ValueError(f"{where}: annotated mate but position is not checkmate")
        if san.endswith("+") and board.is_checkmate():
            raise ValueError(f"{where}: move is checkmate but annotated '+'; use '#'")
        if san.endswith("+") and not board.is_check():
            raise ValueError(f"{where}: annotated check but no check")
        if not san.endswith(("+", "#")) and board.is_check():
            raise ValueError(f"{where}: move gives check but is not annotated (+/#); "
                             f"canonical SAN is {real_san}")
        node = node.add_variation(move)
        if nag:
            node.nags.add(NAG_MAP[nag])
        if comment:
            node.comment = comment
        san_list.append(real_san)
        uci_list.append(move.uci())

    game.headers["Event"] = opening["name"]
    game.headers["Site"] = "Club Openings Database (to ~1500)"
    game.headers["Date"] = "????.??.??"
    game.headers["Round"] = "-"
    game.headers["White"] = line_name
    game.headers["Black"] = opening["family"]
    game.headers["Result"] = "*"
    game.headers["ECO"] = opening["eco"]
    game.headers["Opening"] = opening["name"]
    game.headers["Variation"] = line_name
    game.headers["Annotator"] = f"Level {opening['level']} | for {opening['for']}"
    if intro:
        game.comment = intro
    return {
        "game": game,
        "name": line_name,
        "san": san_list,
        "uci": uci_list,
        "plies": len(san_list),
        "final_fen": board.fen(),
        "ends_in_mate": board.is_checkmate(),
    }


def slug(s):
    import unicodedata
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().replace("'", "")
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def pgn_text(games):
    out = []
    for g in games:
        exporter = chess.pgn.StringExporter(headers=True, variations=True, comments=True)
        out.append(g.accept(exporter))
    return "\n\n".join(out) + "\n"


def build(check_only=False):
    openings = load_openings()
    errors, built = [], []
    for o in openings:
        if o["level"] not in LEVELS:
            errors.append(f"{o['id']}: level {o['level']} not in {LEVELS}")
        for line_name, text in o["lines"]:
            try:
                built.append((o, replay(o, line_name, text)))
            except ValueError as e:
                errors.append(str(e))
    if errors:
        print("VALIDATION FAILED:")
        for e in errors:
            print("  -", e)
        return 1

    n_lines = len(built)
    print(f"Validated {len(openings)} openings, {n_lines} lines, "
          f"{sum(b['plies'] for _, b in built)} plies — all legal.")
    if check_only:
        return 0

    PGN_DIR.mkdir(exist_ok=True)
    for old in PGN_DIR.glob("*.pgn"):
        old.unlink()

    by_family = {}
    for o, b in built:
        by_family.setdefault(o["family"], []).append(b["game"])
    for fam, games in by_family.items():
        (PGN_DIR / f"{slug(fam)}.pgn").write_text(pgn_text(games))
    (PGN_DIR / "ALL_OPENINGS.pgn").write_text(pgn_text([b["game"] for _, b in built]))
    for lvl in LEVELS:
        games = [b["game"] for o, b in built if o["level"] <= lvl]
        (PGN_DIR / f"level-{lvl}.pgn").write_text(pgn_text(games))

    index = []
    for o in openings:
        index.append({
            "id": o["id"], "name": o["name"], "family": o["family"], "eco": o["eco"],
            "for": o["for"], "level": o["level"], "summary": o["summary"], "ideas": o["ideas"],
            "lines": [{k: b[k] for k in ("name", "san", "uci", "plies", "final_fen", "ends_in_mate")}
                      for oo, b in built if oo is o],
        })
    (HERE / "openings.json").write_text(json.dumps(
        {"target": "club players up to ~1500 Elo", "openings": index}, indent=2, ensure_ascii=False))

    write_guide(openings, built)
    print(f"Wrote {len(by_family)} family PGNs + ALL + level sets to {PGN_DIR}")
    print(f"Wrote {HERE / 'openings.json'} and {HERE / 'STUDY_GUIDE.md'}")
    return 0


REPERTOIRES = [
    ("White — classical 1.e4 (recommended first repertoire)", [
        "1.e4 e5: Italian Game (Giuoco Piano / 4.d3 vs Two Knights) — or the Scotch for less theory",
        "vs Sicilian: Alapin 2.c3 (low theory) — Smith-Morra if you like gambits",
        "vs French: Advance Variation",
        "vs Caro-Kann: Advance Variation",
        "vs Scandinavian: 3.Nc3 and natural development",
        "vs Pirc/Modern: 150 Attack (Be3, Qd2, f3)",
        "vs Alekhine: Modern 4.Nf3",
    ]),
    ("White — system player", [
        "London System against everything 1.d4-related",
        "Or the King's Indian Attack set-up (Nf3, g3, Bg2, O-O, d3, e4)",
    ]),
    ("Black vs 1.e4", [
        "Option A (classical): 1...e5 — Two Knights (5...Na5!) vs Italian, Morphy 3...a6 vs Ruy Lopez, "
        "4...Bc5 vs Scotch, 3...d5 vs Vienna/King's Gambit",
        "Option B (solid): Caro-Kann — least theory per point scored at club level",
        "Option C (ambitious, 1500+): Sicilian Accelerated Dragon, later Najdorf/Dragon",
    ]),
    ("Black vs 1.d4 / 1.c4 / 1.Nf3", [
        "Solid: Queen's Gambit Declined (or Slav) + ...d5 set-ups vs London/Réti",
        "Dynamic: King's Indian (works vs 1.d4, 1.c4 and 1.Nf3 alike)",
        "vs 1.c4: 1...e5 (reversed Sicilian) is simple and active",
    ]),
]


def write_guide(openings, built):
    lines_by_open = {}
    for o, b in built:
        lines_by_open.setdefault(o["id"], []).append(b)
    md = [
        "# Club Openings Database — study guide (to ~1500 Elo)",
        "",
        "Generated by `build_openings_db.py`. Every move is legality-checked with python-chess; "
        "theory is curated for practical club play, not engine-perfect depth.",
        "",
        "**How to use:** load `pgn/level-1000.pgn` first in the trainer (Study mode), then 1200, "
        "then 1500. Play each line on the board, read the comments, then drill it. "
        "Learn the *ideas* bullet points — at this level they win more games than move 15 of theory.",
        "",
        "## Suggested repertoires",
        "",
    ]
    for title, items in REPERTOIRES:
        md.append(f"### {title}")
        md += [f"- {i}" for i in items]
        md.append("")
    for lvl in LEVELS:
        md.append(f"## Level {lvl}")
        md.append("")
        for o in [o for o in openings if o["level"] == lvl]:
            md.append(f"### {o['name']}  ·  ECO {o['eco']}  ·  for {o['for']}")
            md.append("")
            md.append(o["summary"])
            md.append("")
            md.append("**Key ideas**")
            md += [f"- {i}" for i in o["ideas"]]
            md.append("")
            md.append("**Lines**")
            for b in lines_by_open[o["id"]]:
                board = chess.Board()
                movetext = board.variation_san([chess.Move.from_uci(u) for u in b["uci"]])
                mate = " — ends in mate" if b["ends_in_mate"] else ""
                md.append(f"- *{b['name']}*{mate}: `{movetext}`")
            md.append("")
    (HERE / "STUDY_GUIDE.md").write_text("\n".join(md))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--check", action="store_true", help="validate only, write nothing")
    sys.exit(build(check_only=ap.parse_args().check))
