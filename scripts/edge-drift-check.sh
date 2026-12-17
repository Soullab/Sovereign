#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════════════
# EDGE-DRIFT-01 · live Caddyfile vs canonical drift check (read-only)
# ═══════════════════════════════════════════════════════════════════════════════
# The production edge config is the host checkout's Caddyfile, which maia-caddy
# bind-mounts. Two failure modes have already happened:
#   1. LOST HOLDS: a git stash/reset/checkout in the host checkout silently
#      restores an older Caddyfile without the edge holds (EDGE-EMERGENCY-01).
#   2. UNRECORDED HOLDS: an emergency hold is added to the host file only, so a
#      later sync to canonical would drop it (2026-12-12/13).
# This script compares the RULES (full-line comments and blank lines ignored) of
# three inputs and prints one line. It writes nothing, reloads nothing and fixes
# nothing. Output names matchers only (never paths or comments), so it is safe
# to paste into public issues.
#
# Inputs (each overridable, which is how the tests use disposable copies):
#   served    : the file the container serves  (default: docker exec $EDGE_CADDY_CONTAINER cat /etc/caddy/Caddyfile)
#   host      : the checkout file             (default: $PROJECT_DIR/Caddyfile)
#   canonical : canonical source               (default: git fetch $EDGE_CANONICAL_REMOTE $EDGE_CANONICAL_REF, then git show FETCH_HEAD:Caddyfile)
#               The default fetch updates FETCH_HEAD and remote-tracking refs only; it never touches the working tree.
#
# Usage:
#   scripts/edge-drift-check.sh [--served FILE] [--host FILE] [--canonical FILE]
#
# States and exit codes (UNKNOWN is never a match):
#   0   MATCH                          served == host, and host rules == canonical rules
#   10  LIVE_HAS_UNCOMMITTED_RULES     live only ADDS rules to canonical (commit them; a sync would drop them)
#   20  LIVE_MISSING_CANONICAL_RULES   canonical has matchers live lacks (a hold is not live)
#   21  LIVE_RULES_DIFFER              any canonical rule line removed or altered in live
#   22  SERVED_DIFFERS_FROM_HOST       the container is not serving the checkout file (e.g. inode replaced)
#   30  UNKNOWN                        an input could not be read
# Note: inline (end-of-line) comments are compared as rules, so they fail closed
# as LIVE_RULES_DIFFER rather than passing silently.
set -uo pipefail

PROJECT_DIR="${PROJECT_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
EDGE_CADDY_CONTAINER="${EDGE_CADDY_CONTAINER:-maia-caddy}"
EDGE_CANONICAL_REMOTE="${EDGE_CANONICAL_REMOTE:-origin}"
EDGE_CANONICAL_REF="${EDGE_CANONICAL_REF:-clean-main-no-secrets}"

# Env equivalents of the flags (EDGE_SERVED_FILE, EDGE_HOST_FILE, EDGE_CANONICAL_FILE)
# let the pre-deploy gate be exercised on disposable copies.
served_file="${EDGE_SERVED_FILE:-}"; host_file="${EDGE_HOST_FILE:-}"; canonical_file="${EDGE_CANONICAL_FILE:-}"
while [ $# -gt 0 ]; do
    case "$1" in
        --served)    served_file="${2:-}"; shift 2 ;;
        --host)      host_file="${2:-}"; shift 2 ;;
        --canonical) canonical_file="${2:-}"; shift 2 ;;
        -h|--help)   sed -n '2,33p' "$0"; exit 0 ;;
        *) echo "EDGE_DRIFT=UNKNOWN reason=bad_argument"; exit 30 ;;
    esac
done

tmp="$(mktemp -d "${TMPDIR:-/tmp}/edge-drift.XXXXXX")" || { echo "EDGE_DRIFT=UNKNOWN reason=no_tmpdir"; exit 30; }
trap 'rm -rf "$tmp"' EXIT

unknown() { echo "EDGE_DRIFT=UNKNOWN reason=$1"; exit 30; }

# ── gather the three inputs into the temp dir ─────────────────────────────────
if [ -n "$host_file" ]; then
    cat "$host_file" > "$tmp/host" 2>/dev/null || unknown host_unreadable
else
    cat "$PROJECT_DIR/Caddyfile" > "$tmp/host" 2>/dev/null || unknown host_unreadable
fi

if [ -n "$served_file" ]; then
    cat "$served_file" > "$tmp/served" 2>/dev/null || unknown served_unreadable
else
    docker exec "$EDGE_CADDY_CONTAINER" cat /etc/caddy/Caddyfile > "$tmp/served" 2>/dev/null || unknown served_unreadable
fi

if [ -n "$canonical_file" ]; then
    cat "$canonical_file" > "$tmp/canonical" 2>/dev/null || unknown canonical_unreadable
else
    git -C "$PROJECT_DIR" fetch --quiet "$EDGE_CANONICAL_REMOTE" "$EDGE_CANONICAL_REF" 2>/dev/null || unknown canonical_fetch_failed
    git -C "$PROJECT_DIR" show FETCH_HEAD:Caddyfile > "$tmp/canonical" 2>/dev/null || unknown canonical_unreadable
fi

for f in host served canonical; do
    [ -s "$tmp/$f" ] || unknown "${f}_empty"
done

# ── normalise: drop full-line comments and blank lines, trim trailing space ───
norm() { sed -e 's/[[:space:]]*$//' "$1" | grep -v -E '^[[:space:]]*(#|$)' || true; }
matchers() { grep -o -E '^[[:space:]]*@[A-Za-z0-9_]+' "$1" | sed -e 's/^[[:space:]]*@//' | sort -u || true; }
sha() { (sha256sum "$1" 2>/dev/null || shasum -a 256 "$1") | cut -c1-12; }

norm "$tmp/served"    > "$tmp/served.n"
norm "$tmp/host"      > "$tmp/host.n"
norm "$tmp/canonical" > "$tmp/canonical.n"
ids="host=$(sha "$tmp/host") canonical=$(sha "$tmp/canonical")"

if ! cmp -s "$tmp/served" "$tmp/host"; then
    echo "EDGE_DRIFT=SERVED_DIFFERS_FROM_HOST served=$(sha "$tmp/served") $ids"
    exit 22
fi

if cmp -s "$tmp/host.n" "$tmp/canonical.n"; then
    echo "EDGE_DRIFT=MATCH $ids"
    exit 0
fi

matchers "$tmp/host.n"      > "$tmp/host.m"
matchers "$tmp/canonical.n" > "$tmp/canonical.m"
missing="$(comm -13 "$tmp/host.m" "$tmp/canonical.m" | paste -sd, -)"
extra="$(comm -23 "$tmp/host.m" "$tmp/canonical.m" | paste -sd, -)"

if [ -n "$missing" ]; then
    echo "EDGE_DRIFT=LIVE_MISSING_CANONICAL_RULES missing=$missing${extra:+ extra=$extra} $ids"
    exit 20
fi
# "Uncommitted" (warn only) requires that live PURELY ADDS lines to canonical:
# no canonical rule line removed or altered. Anything else might weaken a hold,
# so it is LIVE_RULES_DIFFER, which blocks.
# Count removed/altered canonical lines. (Not `diff | grep -q`: under pipefail
# that pipeline's status comes from diff, which is 1 whenever files differ, or
# from diff's SIGPIPE, so the test would be wrong exactly when it matters.)
removed="$(diff "$tmp/canonical.n" "$tmp/host.n" | grep -c '^<' || true)"
if [ "${removed:-1}" = "0" ]; then
    echo "EDGE_DRIFT=LIVE_HAS_UNCOMMITTED_RULES extra=${extra:-unnamed} $ids"
    exit 10
fi
echo "EDGE_DRIFT=LIVE_RULES_DIFFER${extra:+ extra=$extra} $ids"
exit 21
