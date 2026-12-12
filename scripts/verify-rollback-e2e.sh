#!/usr/bin/env bash
# ROLLBACK REHEARSAL — the real cmd_rollback from deploy-production.sh, run on a
# DISPOSABLE stack with a real Docker daemon. Every production name the
# function hardcodes (maia-sovereign images and container) is rewritten to
# throwaway names by a `docker` shim, so nothing named maia-sovereign is touched.
#
# Proves: tags swap previous -> current/prod; compose launches exactly the
# previous image; postgres keeps its Id/StartedAt; the former image is kept as
# :previous for roll-forward; and rolling forward again returns to the
# original image, also without touching postgres.
# Requires postgres:16-alpine and alpine:3.19 locally (DBSAFE_ALLOW_PULL=1 to pull).
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPLOY="${1:-$HERE/deploy-production.sh}"
PROJ="rbtest-$$"; IMG="rbtest-img-$$"; APP="rbtest-app-$$"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/rbtest.XXXXXX")"; WORK="$(cd "$WORK" && pwd -P)"
PASS=0; FAIL=0
ok()  { echo "  ok:   $1"; PASS=$((PASS + 1)); }
bad() { echo "  FAIL: $1"; FAIL=$((FAIL + 1)); }
REAL_DOCKER="$(command -v docker)"

for img in postgres:16-alpine alpine:3.19; do
  "$REAL_DOCKER" image inspect "$img" >/dev/null 2>&1 && continue
  if [ "${DBSAFE_ALLOW_PULL:-0}" = 1 ]; then "$REAL_DOCKER" pull -q "$img" >/dev/null || { echo "FAIL: pull $img"; exit 1; }
  else echo "SKIP: image $img not present locally"; exit 2; fi
done

# Two distinguishable "releases" (real commit ids from the live release line).
for c in 92d9233d9 41707d539; do
  printf 'FROM alpine:3.19\nENV GIT_COMMIT=%s\nLABEL git.commit=%s\nCMD ["sleep","100000"]\nHEALTHCHECK --interval=1s --retries=3 CMD true\n' "$c" "$c" > "$WORK/Dockerfile.$c"
  "$REAL_DOCKER" build -q -t "$IMG:$c" -f "$WORK/Dockerfile.$c" "$WORK" >/dev/null || { echo "FAIL: build $c"; exit 1; }
done
"$REAL_DOCKER" tag "$IMG:92d9233d9" "$IMG:previous"
"$REAL_DOCKER" tag "$IMG:41707d539" "$IMG:current"
"$REAL_DOCKER" tag "$IMG:41707d539" "$IMG:prod"

cat > "$WORK/compose.yml" <<YML
services:
  postgres:
    image: postgres:16-alpine
    pull_policy: never
    env_file: .env.production
    environment: {POSTGRES_USER: test, POSTGRES_PASSWORD: test, POSTGRES_DB: test}
    healthcheck: {test: ["CMD", "pg_isready", "-U", "test"], interval: 1s, timeout: 3s, retries: 30}
    network_mode: none
  maia:
    image: $IMG:prod
    pull_policy: never
    container_name: $APP
    env_file: .env.production
    network_mode: none
    depends_on:
      postgres: {condition: service_healthy}
YML
printf 'APP_FLAG=0\n' > "$WORK/.env.production"
export COMPOSE_PROJECT_NAME="$PROJ"
C=("$REAL_DOCKER" compose -p "$PROJ" -f "$WORK/compose.yml")
cleanup() {
  "${C[@]}" down -v --remove-orphans >/dev/null 2>&1
  "$REAL_DOCKER" images --format '{{.Repository}}:{{.Tag}}' | grep "^$IMG:" | xargs -r "$REAL_DOCKER" rmi -f >/dev/null 2>&1
  rm -rf "$WORK"
}
trap cleanup EXIT

pg_id()  { "$REAL_DOCKER" inspect -f '{{.Id}} {{.State.StartedAt}}' "$("${C[@]}" ps -q postgres)" 2>/dev/null || echo absent; }
app_img(){ "$REAL_DOCKER" inspect -f '{{.Image}}' "$APP" 2>/dev/null; }
img_id() { "$REAL_DOCKER" image inspect -f '{{.Id}}' "$1" 2>/dev/null; }

echo "ROLLBACK REHEARSAL — disposable ($PROJ)"
"${C[@]}" up -d --wait >/dev/null 2>&1 || { echo "FAIL: could not start disposable stack"; exit 1; }

# Shim: rewrite production names to throwaway names, then call the real docker.
docker() {
  local a out=()
  for a in "$@"; do
    case "$a" in
      maia-sovereign) out+=("$APP") ;;
      maia-sovereign:*) out+=("$IMG:${a#maia-sovereign:}") ;;
      *) out+=("$a") ;;
    esac
  done
  "$REAL_DOCKER" "${out[@]}"
}
# shellcheck disable=SC1090
source "$DEPLOY" >/dev/null 2>&1
set +e +u
COMPOSE_FILE="$WORK/compose.yml"; PROJECT_DIR="$WORK"
acquire_deploy_lock() { :; }; send_alert() { :; }; cmd_status() { :; }
sleep() { command sleep 3; }   # the function waits 10s for health; 3s is plenty here
[ "$COMPOSE_FILE" = "$WORK/compose.yml" ] || { echo "FAIL: target is not the disposable compose file"; exit 1; }

cur="$(img_id "$IMG:41707d539")"; prev="$(img_id "$IMG:92d9233d9")"
[ "$(app_img)" = "$cur" ] && ok "start: app runs the current release (41707d539)" || bad "start: unexpected app image"

before="$(pg_id)"
( cmd_rollback ) > "$WORK/rb1.log" 2>&1; rc=$?
[ "$rc" -eq 0 ] && ok "rollback exits 0" || { bad "rollback rc=$rc"; tail -5 "$WORK/rb1.log"; }
[ "$(app_img)" = "$prev" ] && ok "after rollback the app runs the previous release (92d9233d9)" || bad "after rollback app image is not previous"
[ "$("$REAL_DOCKER" exec "$APP" printenv GIT_COMMIT 2>/dev/null)" = 92d9233d9 ] && ok "running GIT_COMMIT = 92d9233d9" || bad "running GIT_COMMIT wrong"
[ "$(img_id "$IMG:prod")" = "$prev" ] && [ "$(img_id "$IMG:current")" = "$prev" ] && ok ":prod and :current now point to the previous release" || bad "role tags not moved"
[ "$(img_id "$IMG:previous")" = "$cur" ] && ok "former release kept as :previous (roll-forward possible)" || bad "former release not kept as :previous"
[ "$(pg_id)" = "$before" ] && ok "postgres unchanged through rollback" || bad "postgres changed during rollback"
grep -q "No rollback data guard is named for 92d9233d9" "$WORK/rb1.log" && ok "data guard: none named for 92d9233d9 (reported, not silent)" || bad "data-guard message missing"

before="$(pg_id)"
( cmd_rollback ) > "$WORK/rb2.log" 2>&1; rc=$?
[ "$rc" -eq 0 ] && [ "$(app_img)" = "$cur" ] && ok "roll forward (rollback again) returns to 41707d539" || { bad "roll forward rc=$rc"; tail -5 "$WORK/rb2.log"; }
[ "$(pg_id)" = "$before" ] && ok "postgres unchanged through roll-forward" || bad "postgres changed during roll-forward"

"$REAL_DOCKER" rmi -f "$IMG:previous" >/dev/null 2>&1
( cmd_rollback ) > "$WORK/rb3.log" 2>&1; rc=$?
[ "$rc" -ne 0 ] && [ "$(app_img)" = "$cur" ] && ok "with no :previous image, rollback refuses and changes nothing" || bad "missing-previous case rc=$rc"

echo ""
echo "$PASS passed · $FAIL failed"
[ "$FAIL" -eq 0 ] && echo "ROLLBACK_E2E=PASS"
[ "$FAIL" -eq 0 ]
