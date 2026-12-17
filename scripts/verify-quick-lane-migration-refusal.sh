#!/usr/bin/env bash
set -euo pipefail

FILE="${1:-scripts/pre-deploy-gate.sh}"

extract_function() {
  local name="$1"
  awk -v name="$name" '
    $0 ~ "^" name "\\(\\)" {flag=1}
    flag {print}
    flag && /^}/ {exit}
  ' "$FILE"
}

FUNC="$(extract_function gate_quick_lane_no_pending_migrations)"
[ -n "$FUNC" ] || { echo "FAIL function missing" >&2; exit 1; }

log_block() { printf '%s\n' "$1" >&2; }
log_ok() { :; }

PG_STATE="running/healthy"
docker() {
  case "$1" in
    inspect) [ -n "$PG_STATE" ] && printf '%s\n' "$PG_STATE" || return 1 ;;
    *) echo "FAIL unexpected docker $*" >&2; return 1 ;;
  esac
}

deploy_ctx_compose() {
  printf 'database/migrations/20990101000000_pending.sql\n'
}
eval "$FUNC"

set +e
OUT="$(gate_quick_lane_no_pending_migrations 2>&1)"
RC=$?
set -e
[ "$RC" -ne 0 ] || { echo "FAIL pending migration advanced"; exit 1; }
grep -Fq 'quick deploy-maia may not swap the reader first' <<<"$OUT" \
  || { echo "FAIL refusal reason missing"; exit 1; }
grep -Fq '20990101000000_pending.sql' <<<"$OUT" \
  || { echo "FAIL pending path missing"; exit 1; }
echo "PASS  pending migration refuses quick lane"

deploy_ctx_compose() { :; }
gate_quick_lane_no_pending_migrations
echo "PASS  empty pending set permits quick lane"

# 2026-12-11: the probe must never reconcile dependencies (postgres recreate).
CALLS="$(mktemp)"; trap 'rm -f "$CALLS"' EXIT
deploy_ctx_compose() { printf '%s\n' "$*" >> "$CALLS"; }
gate_quick_lane_no_pending_migrations
grep -Fq -- 'run --rm --no-deps -T migrate' "$CALLS" \
  || { echo "FAIL migration probe runs without --no-deps"; exit 1; }
echo "PASS  migration probe runs --no-deps"

for st in "exited/unhealthy" "created/none" "running/starting" ""; do
  PG_STATE="$st"; : > "$CALLS"
  set +e
  OUT="$(gate_quick_lane_no_pending_migrations 2>&1)"; RC=$?
  set -e
  [ "$RC" -ne 0 ] || { echo "FAIL database state '$st' advanced"; exit 1; }
  [ ! -s "$CALLS" ] || { echo "FAIL compose was invoked with database state '$st'"; exit 1; }
  grep -Fq 'will not start or recreate the database' <<<"$OUT" \
    || { echo "FAIL refusal reason missing for '$st'"; exit 1; }
done
echo "PASS  database not running+healthy refuses without touching compose"

printf 'QUICK_LANE_MIGRATION_REFUSAL=PASS\n'
