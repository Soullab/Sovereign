#!/usr/bin/env bash
# PRIVATE-CORPUS-01 / BOOK-AUTH-01 — read-only pre-deploy check of the private storage the maia
# service mounts. Run on the production host before a release that carries these mounts.
# Prints names, sizes, modes and hashes only — never file content. Exits non-zero on any problem.
set -u
CORPUS_DIR="${AIN_PRIVATE_SOURCE_HOST_DIR:-/home/soullab/maia-private/ain-source}"
BOOK_DIR="${BOOK_PRIVATE_HOST_DIR:-/home/soullab/maia-private/book}"
EA_FILE="Elemental Alchemy_ The Ancient Art of Living a Phenomenal Life.md"
EA_SHA="f57f17e6ab82f911a4932c1f2d5fa0149e8fe499c7461f60bd87f86d0f657af0"
BOOK_FILE="elemental-alchemy-kdp-2026-07-03.md"
fail=0
say() { printf '%s\n' "$*"; }
bad() { say "FAIL  $*"; fail=1; }
sha() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }
mode() { stat -c '%a' "$1" 2>/dev/null || stat -f '%Lp' "$1"; }
owner_uid() { stat -c '%u' "$1" 2>/dev/null || stat -f '%u' "$1"; }
# The container runs as node, uid 1000 (no userns-remap on the production host), so a path is
# readable from inside if it is other-readable, or owned by uid 1000 with the owner bit set.
# Directories also need the traverse bit. CONTAINER_UID overrides 1000.
CONTAINER_UID="${CONTAINER_UID:-1000}"
other_readable() {
  local m bits; m=$(mode "$1"); bits=4; [ -d "$1" ] && bits=5
  [ $(( 8#$m & bits )) -eq "$bits" ] && return 0
  [ "$(owner_uid "$1")" = "$CONTAINER_UID" ] && [ $(( (8#$m >> 6) & bits )) -eq "$bits" ]
}

# MAIA's corpus source: exactly one regular file, the governed SHA, readable by the container user.
if [ ! -d "$CORPUS_DIR" ]; then bad "corpus dir missing: $CORPUS_DIR"; else
  count=$(find "$CORPUS_DIR" -mindepth 1 \( -type f -o -type l \) | wc -l | tr -d ' ')
  [ "$count" = "1" ] || bad "corpus dir must hold exactly 1 file, found $count"
  f="$CORPUS_DIR/$EA_FILE"
  if [ -L "$f" ]; then bad "corpus file is a symlink (admission refuses links)";
  elif [ ! -f "$f" ]; then bad "corpus file missing: $EA_FILE";
  else
    [ "$(sha "$f")" = "$EA_SHA" ] && say "ok    corpus file SHA-256 matches the governed record" || bad "corpus file SHA-256 differs from the governed record"
    other_readable "$f" && other_readable "$CORPUS_DIR" && say "ok    corpus file readable by the container user" || bad "corpus file or dir not readable by uid $CONTAINER_UID (mode $(mode "$f") / $(mode "$CORPUS_DIR"))"
  fi
fi

# The members' sale edition.
if [ ! -d "$BOOK_DIR" ]; then bad "book dir missing: $BOOK_DIR"; else
  b="$BOOK_DIR/$BOOK_FILE"
  if [ ! -f "$b" ] || [ -L "$b" ]; then bad "sale edition missing or a symlink: $BOOK_FILE";
  else
    say "ok    sale edition present ($(wc -c <"$b" | tr -d ' ') bytes, SHA-256 $(sha "$b"))"
    other_readable "$b" && other_readable "$BOOK_DIR" && say "ok    sale edition readable by the container user" || bad "sale edition or dir not readable by uid $CONTAINER_UID (mode $(mode "$b") / $(mode "$BOOK_DIR"))"
  fi
fi

[ "$fail" = "0" ] && say "PASS  private storage ready" || say "NOT READY — fix the lines above before deploying"
exit "$fail"
