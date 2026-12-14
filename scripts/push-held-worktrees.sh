#!/usr/bin/env bash
# push-held-worktrees.sh — get committed work off a single disk.
#
# Finds every checkout under the known roots that holds commits on no remote,
# and pushes that history to `wt/<tree-name>` on its own origin.
#
#   (no args)   report only — what would be pushed, and why each is skipped
#   --apply     actually push
#   --prefix X  branch prefix instead of `wt`
#
# WHAT THIS NEVER DOES
#   · never touches the working tree: no checkout, no commit, no stash, no clean
#   · never deletes anything
#   · never force-pushes
#   · never pushes to an existing branch name (everything goes under the prefix)
#
# Uncommitted changes are left exactly where they are. Pushing committed
# history does not read or alter them. A tree with both unpushed commits AND
# uncommitted changes gets its commits pushed and its dirty files untouched —
# the dirty count is reported so you know what is still single-copy.
#
# Counts of "commits on no remote" come from local remote-tracking refs, which
# go stale. This fetches each shared repository ONCE before counting, so a
# commit already upstream is reported as such instead of being re-pushed.

set -uo pipefail

APPLY=0
PREFIX="wt"
while [ $# -gt 0 ]; do
    case "$1" in
        --apply)  APPLY=1 ;;
        --prefix) shift; PREFIX="${1:?--prefix needs a value}" ;;
        -h|--help) sed -n '2,28p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
        *) printf 'unknown argument: %s\n' "$1" >&2; exit 2 ;;
    esac
    shift
done

ROOTS="
$HOME/.cache
$HOME/.claude/spares
$HOME/.claude/worktrees
$HOME/.jarvis-worktrees
$HOME/.jarvis/runtime
$HOME/.jarvis/worktrees
$HOME/.review-worktrees
$HOME/.worktrees
$HOME/JARVIS-CAPSULES
$HOME/MAIA-SOVEREIGN-worktrees
$HOME/MAIA-SOVEREIGN-worktrees-tmp
$HOME/MAIA-SOVEREIGN/.claude/worktrees
$HOME/maia-witness
$HOME/maia-worktrees
$HOME/Soullab-Worktrees
$HOME/voice-2026-witness
$HOME/worktrees
"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# ── discover ────────────────────────────────────────────────────────────────
# .git is a directory in a clone and a file in a linked worktree; both match.
while IFS= read -r root; do
    [ -n "$root" ] || continue
    [ -d "$root" ] || continue
    find "$root" -mindepth 1 -maxdepth 4 -name .git -print0 2>/dev/null \
        | while IFS= read -r -d '' g; do printf '%s\0' "$(dirname "$g")"; done
done <<< "$ROOTS" > "$TMP/trees.z"

if [ ! -s "$TMP/trees.z" ]; then
    echo "no checkouts found under the known roots"
    exit 0
fi

# ── fetch each shared repository once ───────────────────────────────────────
while IFS= read -r -d '' t; do
    cd="$(git -C "$t" rev-parse --git-common-dir 2>/dev/null)" || continue
    [ -n "$cd" ] || continue
    # --git-common-dir may be relative to the tree on older git (<2.31).
    case "$cd" in /*) ;; *) cd="$t/$cd" ;; esac
    printf '%s\n' "$cd"
done < "$TMP/trees.z" | sort -u > "$TMP/commondirs"

fetched=0; fetch_failed=0
while IFS= read -r cd; do
    [ -n "$cd" ] || continue
    if git --git-dir="$cd" fetch --all --quiet 2>/dev/null; then
        fetched=$((fetched + 1))
    else
        fetch_failed=$((fetch_failed + 1))
        printf '%s\n' "$cd" >> "$TMP/unfetched"
    fi
done < "$TMP/commondirs"

printf 'fetched %d shared repositor%s' "$fetched" "$([ "$fetched" -eq 1 ] && echo y || echo ies)"
[ "$fetch_failed" -gt 0 ] && printf ', %d could not be reached' "$fetch_failed"
printf '\n'
[ "$APPLY" -eq 1 ] && printf 'mode: APPLY — pushing to %s/<tree>\n' "$PREFIX" \
                   || printf 'mode: REPORT — nothing will be pushed\n'
printf '%s\n' "----------------------------------------------------------------"

# ── classify and push ───────────────────────────────────────────────────────
n_push=0 n_upstream=0 n_noremote=0 n_local=0 n_fail=0 c_total=0 d_total=0

while IFS= read -r -d '' t; do
    name="$(basename "$t")"
    branch="$PREFIX/$name"

    url="$(git -C "$t" remote get-url origin 2>/dev/null)" || url=""
    if [ -z "$url" ]; then
        n_noremote=$((n_noremote + 1))
        printf '  NO-REMOTE     %s\n' "$t"
        printf '                no origin configured — nowhere to push\n'
        continue
    fi

    # An origin that is a path on this disk is not a second copy.
    case "$url" in
        /*|./*|../*|~*|file:*)
            if [ -e "${url#file:}" ]; then
                n_local=$((n_local + 1))
                printf '  LOCAL-ORIGIN  %s\n' "$t"
                printf '                origin is %s — same disk, not a backup\n' "$url"
                continue
            fi ;;
    esac

    ahead="$(git -C "$t" rev-list --count HEAD --not --remotes 2>/dev/null || echo 0)"
    dirty="$(git -C "$t" status --porcelain 2>/dev/null | wc -l | tr -d ' ')"

    if [ "${ahead:-0}" -eq 0 ]; then
        n_upstream=$((n_upstream + 1))
        continue
    fi

    c_total=$((c_total + ahead))
    d_total=$((d_total + ${dirty:-0}))

    if [ "$APPLY" -eq 1 ]; then
        if git -C "$t" push origin "HEAD:refs/heads/$branch" >/dev/null 2>"$TMP/err"; then
            n_push=$((n_push + 1))
            printf '  PUSHED        %-4s commit(s) → %s\n' "$ahead" "$branch"
            printf '                %s\n' "$t"
            [ "${dirty:-0}" -gt 0 ] && printf '                ⚠ %s uncommitted file(s) remain here, not pushed\n' "$dirty"
        else
            n_fail=$((n_fail + 1))
            printf '  FAILED        %-4s commit(s) → %s\n' "$ahead" "$branch"
            printf '                %s\n' "$t"
            printf '                %s\n' "$(tail -1 "$TMP/err" 2>/dev/null)"
        fi
    else
        n_push=$((n_push + 1))
        printf '  WOULD PUSH    %-4s commit(s) → %s\n' "$ahead" "$branch"
        printf '                %s\n' "$t"
        [ "${dirty:-0}" -gt 0 ] && printf '                ⚠ %s uncommitted file(s) would remain here, not pushed\n' "$dirty"
    fi
done < "$TMP/trees.z"

printf '%s\n' "----------------------------------------------------------------"
if [ "$APPLY" -eq 1 ]; then
    printf 'pushed %d tree(s), %d commit(s)\n' "$n_push" "$c_total"
    [ "$n_fail" -gt 0 ] && printf 'FAILED %d tree(s) — see above\n' "$n_fail"
else
    printf 'would push %d tree(s), %d commit(s) — re-run with --apply\n' "$n_push" "$c_total"
fi
printf 'already upstream: %d · no origin: %d · local-only origin: %d\n' \
    "$n_upstream" "$n_noremote" "$n_local"
[ "$d_total" -gt 0 ] && printf '\n⚠ %d uncommitted file(s) across those trees are NOT protected by this.\n  Pushing cannot move them. They need committing first.\n' "$d_total"
if [ -f "$TMP/unfetched" ]; then
    printf '\nrepositories that could not be fetched (counts below may be stale):\n'
    sed 's/^/  /' "$TMP/unfetched"
fi
