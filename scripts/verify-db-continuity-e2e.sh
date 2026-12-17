#!/usr/bin/env bash
# DATABASE CONTINUITY — end-to-end proof on DISPOSABLE infrastructure.
#
# Runs a throwaway compose project (synthetic data, no network, no ports) that
# reproduces the production topology that caused the 2026-12-11 outage:
# postgres reads the whole env file via env_file, and the app services depend
# on it. Every scenario first drifts that env file (an unrelated key change),
# then records postgres's container Id + StartedAt before and after.
#
#   NEGATIVE CONTROL — the commands the pre-fix scripts issued must RECREATE
#   postgres. If they don't, this harness proves nothing and fails.
#   FIXED PATHS — the real functions from scripts/deploy-production.sh must
#   leave postgres untouched through deploy, migrate, set-env, safe mode,
#   rollback and the quick lane.
#
# Never run against production: it refuses if the target compose file is not
# the one it generated. Requires a local Docker daemon and the images
# postgres:16-alpine and alpine:3.19 (no pulls are made: --pull never).
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPLOY="${1:-$HERE/deploy-production.sh}"
PROJ="dbsafe-e2e-$$"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/dbsafe-e2e.XXXXXX")"
PASS=0; FAIL=0
ok()  { echo "  ok:   $1"; PASS=$((PASS + 1)); }
bad() { echo "  FAIL: $1"; FAIL=$((FAIL + 1)); }

for img in postgres:16-alpine alpine:3.19; do
  docker image inspect "$img" >/dev/null 2>&1 && continue
  if [ "${DBSAFE_ALLOW_PULL:-0}" = 1 ]; then docker pull -q "$img" >/dev/null || { echo "FAIL: pull $img"; exit 1; }
  else echo "SKIP: image $img not present locally (no pulls; set DBSAFE_ALLOW_PULL=1 in CI)"; exit 2; fi
done

cat > "$WORK/compose.yml" <<'YML'
services:
  postgres:
    image: postgres:16-alpine
    pull_policy: never
    env_file: .env.production
    environment:
      POSTGRES_USER: test
      POSTGRES_PASSWORD: test
      POSTGRES_DB: test
    healthcheck:
      test: ["CMD", "pg_isready", "-U", "test", "-d", "test"]
      interval: 1s
      timeout: 3s
      retries: 30
    networks: [internal]
  maia:
    image: ${MAIA_IMAGE:-alpine:3.19}
    pull_policy: never
    command: ["sleep", "100000"]
    env_file: .env.production
    depends_on:
      postgres: {condition: service_healthy}
    networks: [internal]
  maia-api:
    image: alpine:3.19
    pull_policy: never
    command: ["sleep", "100000"]
    env_file: .env.production
    depends_on:
      postgres: {condition: service_healthy}
    networks: [internal]
  migrate:
    profiles: [migrate]
    image: postgres:16-alpine
    pull_policy: never
    environment: {PGPASSWORD: test}
    command: ["psql", "-h", "postgres", "-U", "test", "-d", "test", "-Atc", "SELECT 1"]
    depends_on:
      postgres: {condition: service_healthy}
    networks: [internal]
networks:
  internal:
    internal: true
    ipam:
      config: [{subnet: "${DBSAFE_SUBNET}"}]
YML
printf 'APP_FLAG=0\nSAFE_MODE=0\nSOULLAB_HOME_DEFAULT=emergence\n' > "$WORK/.env.production"
# Explicit subnet: does not depend on Docker's predefined address pools.
export DBSAFE_SUBNET="${DBSAFE_SUBNET:-10.251.$(( $$ % 250 )).0/24}"
C=(docker compose -p "$PROJ" -f "$WORK/compose.yml")

cleanup() { "${C[@]}" --profile migrate down -v --remove-orphans >/dev/null 2>&1; rm -rf "$WORK"; }
trap cleanup EXIT

pg_id() { docker inspect -f '{{.Id}} {{.State.StartedAt}}' "$("${C[@]}" ps -q postgres 2>/dev/null)" 2>/dev/null || echo absent; }
drift() { local n; n=$(( $(sed -n 's/^APP_FLAG=//p' "$WORK/.env.production") + 1 )); sed -i.bak "s/^APP_FLAG=.*/APP_FLAG=$n/" "$WORK/.env.production"; rm -f "$WORK/.env.production.bak"; }
wait_healthy() { local i; for i in $(seq 1 60); do [ "$(docker inspect -f '{{.State.Health.Status}}' "$("${C[@]}" ps -q postgres)" 2>/dev/null)" = healthy ] && return 0; sleep 1; done; return 1; }

echo "DATABASE CONTINUITY — disposable e2e ($PROJ)"
if ! out="$("${C[@]}" up -d --wait 2>&1)"; then echo "FAIL: could not start disposable stack"; printf '%s\n' "$out" | tail -3; exit 1; fi
wait_healthy || { echo "FAIL: disposable postgres never healthy"; exit 1; }

# ── NEGATIVE CONTROL: the pre-fix commands must recreate postgres ───────────
echo "Negative control (pre-fix commands):"
neg() { # $1=label, rest=compose args the old scripts used
  local label="$1"; shift
  drift; local before after; before="$(pg_id)"
  "${C[@]}" "$@" >/dev/null 2>&1
  wait_healthy; after="$(pg_id)"
  if [ "$before" != "$after" ]; then ok "old $label recreated postgres (as the outage did)"
  else bad "old $label did NOT recreate postgres — harness proves nothing"; fi
}
neg "deploy/update stack-wide 'up -d'" up -d
neg "migration 'run --rm migrate'"     --profile migrate run --rm migrate
neg "safe-mode 'up -d maia'"            up -d maia

# ── FIXED PATHS: the real functions, postgres must be untouched ─────────────
echo "Fixed paths (functions from $(basename "$DEPLOY")):"
export POSTGRES_CONTAINER="$("${C[@]}" ps --format '{{.Name}}' postgres)"
export ENV_FILE="$WORK/.env.production"
# shellcheck disable=SC1090
source "$DEPLOY" >/dev/null 2>&1
set +e +u
COMPOSE_FILE="$WORK/compose.yml"
PROJECT_DIR="$WORK"
export COMPOSE_PROJECT_NAME="$PROJ"
deploy_ctx_compose() { "${C[@]}" "$@"; }
[ "$COMPOSE_FILE" = "$WORK/compose.yml" ] || { echo "FAIL: target is not the disposable compose file"; exit 1; }

fixed() { # $1=label, rest=command
  local label="$1"; shift
  drift; local before after; before="$(pg_id)"
  "$@" >/dev/null 2>&1; local rc=$?
  after="$(pg_id)"
  if [ "$rc" -eq 0 ] && [ "$before" = "$after" ] && [ "$after" != absent ]; then ok "$label: postgres unchanged"
  else bad "$label: rc=$rc, postgres before=[${before:0:12}] after=[${after:0:12}]"; fi
}
# Drift detection: in sync after a fresh reconcile, drift after an env edit.
"${C[@]}" up -d --wait postgres >/dev/null 2>&1; wait_healthy
b0="$(pg_id)"; d1="$(database_config_drift "${C[@]}")"; drift; d2="$(database_config_drift "${C[@]}")"; b1="$(pg_id)"
[ "$d1" = in-sync ] && [ "$d2" = drift ] && ok "config-drift guard: in-sync, then 'drift' after an env edit" \
  || bad "config-drift guard reported '$d1' then '$d2' (want in-sync, drift)"
[ "$b0" = "$b1" ] && ok "config-drift guard (dry run) left postgres untouched" || bad "drift detection changed postgres"
fixed "deploy/update swap (release_up_application_services)" release_up_application_services "E2E"
fixed "migration (run --rm --no-deps migrate)" deploy_ctx_compose --profile migrate run --rm --no-deps migrate
fixed "quick-lane probe (run --rm --no-deps -T migrate)" deploy_ctx_compose --profile migrate run --rm --no-deps -T migrate
fixed "set-env SOULLAB_HOME_DEFAULT=classic" apply_env_setting SOULLAB_HOME_DEFAULT classic
v="$(docker exec "$("${C[@]}" ps -q maia)" printenv SOULLAB_HOME_DEFAULT 2>/dev/null)"
[ "$v" = classic ] && ok "set-env reached the app (maia sees SOULLAB_HOME_DEFAULT=classic)" || bad "maia sees SOULLAB_HOME_DEFAULT='$v'"
fixed "set-env SOULLAB_HOME_DEFAULT=emergence (switch back)" apply_env_setting SOULLAB_HOME_DEFAULT emergence
fixed "safe mode on (set-env SAFE_MODE=1)" apply_env_setting SAFE_MODE 1
fixed "safe mode off (set-env SAFE_MODE=0)" apply_env_setting SAFE_MODE 0
fixed "rollback / cutover swap (up -d --force-recreate --no-deps maia)" "${C[@]}" up -d --force-recreate --no-deps maia
before="$(pg_id)"; apply_env_setting NOT_ALLOWED x >/dev/null 2>&1; rc=$?
[ "$rc" -ne 0 ] && [ "$(pg_id)" = "$before" ] && ok "set-env refuses a key off the allow-list" || bad "set-env accepted NOT_ALLOWED"
docker stop "$POSTGRES_CONTAINER" >/dev/null 2>&1
release_up_application_services "E2E-down" >/dev/null 2>&1; rc=$?
st="$(docker inspect -f '{{.State.Status}}' "$POSTGRES_CONTAINER" 2>/dev/null)"
[ "$rc" -ne 0 ] && [ "$st" = exited ] && ok "with the database stopped, a release refuses and does not start it" \
  || bad "stopped database: rc=$rc, postgres now '$st'"

echo ""
echo "$PASS passed · $FAIL failed"
[ "$FAIL" -eq 0 ] && echo "DB_CONTINUITY_E2E=PASS"
[ "$FAIL" -eq 0 ]
