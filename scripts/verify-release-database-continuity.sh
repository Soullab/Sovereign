#!/usr/bin/env bash
# Verifies the DATABASE CONTINUITY rule in scripts/deploy-production.sh:
# release paths never start, restart or recreate the database container.
set -euo pipefail

FILE="${1:-scripts/deploy-production.sh}"
fail() { echo "FAIL $*"; exit 1; }

# ── Static: every release-path compose up/run carries --no-deps ─────────────
offenders="$(grep -nE 'compose[^#]*(up -d|run --rm)' "$FILE" | grep -v -- '--no-deps' || true)"
[ -z "$offenders" ] || fail "compose up/run without --no-deps:
$offenders"
echo "PASS  every compose up/run on release paths uses --no-deps"

for phase in '"Deployment"' '"Update"'; do
  grep -Fq "release_up_application_services $phase" "$FILE" \
    || fail "release_up_application_services $phase missing"
done
echo "PASS  deploy and update start application services only"

# ── Behavioural: extract the helpers and exercise them with stubs ───────────
extract() {
  awk -v name="$1" '$0 ~ "^" name "\\(\\)" {f=1} f {print} f && /^}/ {exit}' "$FILE"
}
FUNCS=""
for fn in database_state database_identity require_database_running_or_abort \
          assert_database_unchanged database_config_drift report_database_config_drift \
          application_services release_up_application_services; do
  body="$(extract "$fn")"
  [ -n "$body" ] || fail "function $fn missing"
  FUNCS+="$body"$'\n'
done

log_error() { printf '%s\n' "$1" >&2; }
log_success() { :; }
log_warn() { :; }
log_info() { :; }
DB_SERVICE=postgres
DB_CONTAINER=maia-postgres
PG_STATE="running/healthy"
PG_ID_SEQ=("abc 2026-12-11T13:21:31Z")
ID_FILE="$(mktemp)"; echo 0 > "$ID_FILE"   # survives $(...) subshells
docker() {
  [ "$1" = inspect ] || { echo "FAIL unexpected docker $*" >&2; return 1; }
  case "$3" in
    *State.Status*) [ -n "$PG_STATE" ] && printf '%s\n' "$PG_STATE" || return 1 ;;
    *'{{.Id}}'*)
      local i; i="$(cat "$ID_FILE")"; echo $((i + 1)) > "$ID_FILE"
      [ "$i" -lt "${#PG_ID_SEQ[@]}" ] || i=$((${#PG_ID_SEQ[@]} - 1))
      printf '%s\n' "${PG_ID_SEQ[$i]}" ;;
  esac
}
CALLS="$(mktemp)"; trap 'rm -f "$CALLS" "$ID_FILE"' EXIT
deploy_ctx_compose() {
  case "$1" in
    config) printf 'maia\npostgres\nmaia-api\ncaddy\n' ;;
    *) printf '%s\n' "$*" >> "$CALLS" ;;
  esac
}
eval "$FUNCS"

# Healthy, unchanged database: application services only, --no-deps.
release_up_application_services "TEST"
grep -Fxq 'up -d --no-deps maia maia-api caddy' "$CALLS" \
  || fail "unexpected up call: $(cat "$CALLS")"
echo "PASS  healthy database: up -d --no-deps on application services, postgres excluded"

# Database not running/healthy: refuse before any compose call.
for st in "exited/unhealthy" "created/none" "running/starting" ""; do
  PG_STATE="$st"; : > "$CALLS"
  set +e; out="$(release_up_application_services "TEST" 2>&1)"; rc=$?; set -e
  [ "$rc" -ne 0 ] || fail "state '$st' advanced"
  [ ! -s "$CALLS" ] || fail "compose invoked with database state '$st'"
  grep -Fq 'never start or recreate the database' <<<"$out" || fail "reason missing for '$st'"
done
echo "PASS  database not running+healthy refuses without touching compose"

# Database identity changes during the step: loud failure.
PG_STATE="running/healthy"; echo 0 > "$ID_FILE"; : > "$CALLS"
PG_ID_SEQ=("abc 2026-12-11T13:21:31Z" "def 2026-12-11T15:00:00Z")
set +e; out="$(release_up_application_services "TEST" 2>&1)"; rc=$?; set -e
[ "$rc" -ne 0 ] || fail "changed database identity passed"
grep -Fq 'DATABASE CONTAINER CHANGED' <<<"$out" || fail "change not reported"
echo "PASS  a database container change during release is reported as failure"

printf 'RELEASE_DATABASE_CONTINUITY=PASS\n'
