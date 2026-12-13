#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════════════
# Pre-Deploy Gate — Construction Gate as structure, not discipline
# ═══════════════════════════════════════════════════════════════════════════════
# Mechanizes two deploy-discipline checks that were previously operator-remembered
# steps, so a deploy that would violate them is *refused* rather than merely
# discouraged (the same move the FK refusal made at the schema layer).
#
# This realizes Phase 3 (Verification) of the four-phase deploy constitution
# (Quiet Field → Build → Verification → Recognition) as a PRE-build refusal:
#
#   Gate 1 — Provenance : GIT_COMMIT must resolve to a real short SHA, never
#             "unknown"/empty. The quick maia-only compose command bakes
#             GIT_COMMIT=unknown unless prefixed; this gate makes that
#             structurally impossible (see feedback_deploy_container_provenance_gate).
#
#   Gate 2 — Co-Lab boundaries : the boundary verifier must pass at least MIN_COLAB_CHECKS (38) with
#             0 failed and 0 warned. Previously a manual "before tester waves"
#             step; now a hard precondition of the deploy path itself
#             (see docs/ops/COLAB_RELEASE_GATE.md).
#
#   Gate 3 — Disk space : / must have at least MIN_FREE_DISK_GB free (default
#             60 GB — one ~40 GB image + build headroom). On 2026-07-12 a full
#             disk killed a build at metadata write after 733s, and the failure
#             exited 0 through the ssh pipeline (false-exit-0 trap) — a refusal
#             BEFORE the build is the only loud version of this failure.
#
# ── Usage ──────────────────────────────────────────────────────────────────────
#   scripts/pre-deploy-gate.sh provenance      # validate + echo resolved SHA (stdout)
#   scripts/pre-deploy-gate.sh colab           # run boundary verifier, block on fail
#   scripts/pre-deploy-gate.sh disk            # check free disk on /, block on fail
#   scripts/pre-deploy-gate.sh all             # all gates, no build
#   scripts/pre-deploy-gate.sh prepare-maia <SHA> # materialize NAMED commit, gates, build+freeze only
#       scripts/pre-deploy-gate.sh cutover-maia <SHA> # separately authorized prepared-reader cutover
#
# ── Escape hatches (explicit, loud, never silent) ─────────────────────────────
#   DEPLOY_ALLOW_HEAD=1   — prepare/cutover with no SHA arg may resolve current checkout
#                           tip instead of refusing (still snapshotted + announced;
#                           an explicit ack of the shared-checkout risk).
#   FIRST_DEPLOY=1        — allow Co-Lab gate to skip when no container exists yet
#   COLAB_VERIFIER_CMD    — override the verifier command (used by the gate's own
#                           self-test; also lets you run against a local DB)
#   MIN_COLAB_CHECKS=38   — floor on passing checks (raise when new checks ship)
#   MIN_FREE_DISK_GB=60   — floor on free space for / before building
#   EDGE_DRIFT_ACK="why"  — proceed despite a blocking edge drift result (Gate 4);
#                           the reason is printed, and must be recorded on #1913.
#
# Gate 4 — Edge drift (EDGE-DRIFT-01): scripts/edge-drift-check.sh compares the
#   Caddyfile maia-caddy serves, the checkout file and canonical. A deploy must
#   never be the moment an edge hold disappears unnoticed, so a missing, altered or
#   unreadable hold BLOCKS; live-only additions (an emergency hold not yet
#   committed) WARN, because emergency holds must stay possible.
#   scripts/pre-deploy-gate.sh edge           # check edge drift, block on missing/altered/unknown
# ═══════════════════════════════════════════════════════════════════════════════

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"

# Deploy lane lock — prepare/cutover serialize on $PROJECT_DIR/.deploy.lock so a
# second concurrent deploy is refused, not raced (see scripts/deploy-lock.sh).
source "$SCRIPT_DIR/deploy-lock.sh"

# Rollback tagging — shared with deploy-production.sh so the quick path keeps
# maia-sovereign:current/:previous/:<sha> truthful too (see scripts/deploy-tag.sh;
# the 2026-07-10 out-of-lane deploy left :current pointing at the wrong image).
source "$SCRIPT_DIR/deploy-tag.sh"

# Prepared-reader custody — separates build/proof from live cutover.
source "$SCRIPT_DIR/deploy-reader-artifact.sh"

# Immutable-SHA build context — preparation materializes a named commit
# into an isolated context instead of trusting the shared checkout (2026-07-27
# incident). See scripts/deploy-context.sh + docs/ops/IMMUTABLE_SHA_DEPLOY.md.
source "$SCRIPT_DIR/deploy-context.sh"

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; BLUE='\033[0;34m'; NC='\033[0m'

# All human-facing logging goes to STDERR so that `provenance` can emit the bare
# SHA on STDOUT for command substitution.
log_info()    { echo -e "${BLUE}[gate]${NC} $1" >&2; }
log_ok()      { echo -e "${GREEN}[gate:ok]${NC} $1" >&2; }
log_warn()    { echo -e "${YELLOW}[gate:warn]${NC} $1" >&2; }
log_block()   { echo -e "${RED}[gate:BLOCK]${NC} $1" >&2; }

# Floor = the check count the v2 verifier measures (29). v1 measured 33 with a floor of 31.
# RULING_REQUIRED: moving the default from 31 to 29 LOWERS the floor. It is not authorized by this change alone;
# see docs/ops/COLAB_RELEASE_GATE.md (v2). Raise it when checks are ADDED; lowering it is a recorded founder decision.
# 2026-12-05: raised 29 -> 38 (founder ruling, #1896) after production ran 38 passed / 0 failed on 9fdf339a8.
# 38 is the PRODUCTION count: it includes the checks that run only while the beta journey table is present.
MIN_COLAB_CHECKS="${MIN_COLAB_CHECKS:-38}"
CONTAINER="${MAIA_CONTAINER:-maia-sovereign}"
MIN_FREE_DISK_GB="${MIN_FREE_DISK_GB:-60}"

# ───────────────────────────────────────────────────────────────────────────────
# Gate 1 — Provenance
# Resolve GIT_COMMIT (env override wins, else git). Refuse empty / "unknown".
# On success: echo the resolved SHA to STDOUT (only), exit 0.
# ───────────────────────────────────────────────────────────────────────────────
gate_provenance() {
    local sha="${GIT_COMMIT:-}"
    if [ -z "$sha" ]; then
        sha="$(git -C "$PROJECT_DIR" rev-parse --short HEAD 2>/dev/null || true)"
    fi

    if [ -z "$sha" ] || [ "$sha" = "unknown" ]; then
        log_block "GIT_COMMIT resolves to '${sha:-<empty>}' — refusing to bake unprovenanced image."
        log_block "A deploy with GIT_COMMIT=unknown cannot be traced back to a commit."
        log_block "Run from a git checkout, or export a real short SHA before deploying."
        return 1
    fi

    log_ok "Provenance: GIT_COMMIT = $sha"
    echo "$sha"
    return 0
}

# ───────────────────────────────────────────────────────────────────────────────
# Gate 2 — Co-Lab boundaries (>= floor · 0 failed · 0 warned)
# Runs the boundary verifier and blocks unless the pass condition holds.
# The hard invariant is: passed >= MIN_COLAB_CHECKS AND failed==0 AND warned==0
# AND the verifier exited 0. (A verifier that silently drops checks — e.g.
# fewer passes than the floor with 0 failed · 0 warned — is ALSO a block: the floor catches regressions
# where checks disappear rather than fail.)
# ───────────────────────────────────────────────────────────────────────────────
gate_colab() {
    local cmd
    if [ -n "${COLAB_VERIFIER_CMD:-}" ]; then
        cmd="$COLAB_VERIFIER_CMD"
    elif docker exec "$CONTAINER" true >/dev/null 2>&1; then
        # Default: run inside the running production container (pg is available there).
        cmd="docker exec $CONTAINER sh -c 'DATABASE_URL=\"\$DATABASE_URL\" npx tsx scripts/verify-constitution-colab.ts'"
    else
        if [ "${FIRST_DEPLOY:-0}" = "1" ]; then
            log_warn "Container '$CONTAINER' not running and FIRST_DEPLOY=1 — skipping Co-Lab gate."
            log_warn "Post-deploy smoke tests will still run the boundary gate against the new container."
            return 0
        fi
        log_block "Container '$CONTAINER' is not running — cannot verify Co-Lab boundaries pre-deploy."
        log_block "If this is a genuine first-ever deploy, re-run with FIRST_DEPLOY=1."
        return 1
    fi

    log_info "Co-Lab boundaries: running verifier ..."
    local output exit_code=0
    output="$(eval "$cmd" 2>&1)" || exit_code=$?

    # Parse the verifier summary: "Results: X passed · Y failed · Z warned (...)"
    local summary passed failed warned
    summary="$(echo "$output" | grep -Eo '[0-9]+ passed · [0-9]+ failed · [0-9]+ warned' | tail -1 || true)"
    passed="$(echo "$summary"  | grep -Eo '^[0-9]+'            || echo '')"
    failed="$(echo "$summary"  | grep -Eo '· [0-9]+ failed'   | grep -Eo '[0-9]+' || echo '')"
    warned="$(echo "$summary"  | grep -Eo '· [0-9]+ warned'   | grep -Eo '[0-9]+' || echo '')"

    if [ "$exit_code" -eq 3 ] && echo "$output" | grep -q "PRECONDITION UNMET"; then
        log_block "Co-Lab gate could NOT RUN — a declared principal is missing or owns no active Co-Lab."
        log_block "This is an instrument precondition failure: no boundary verdict exists. It is NOT a pass."
        echo "$output" | grep -A4 "PRECONDITION UNMET" >&2
        return 1
    fi

    if [ -z "$summary" ]; then
        log_block "Could not parse a 'X passed · Y failed · Z warned' line from the verifier."
        log_block "Verifier exit code: $exit_code. Treating as a BLOCK (unverifiable)."
        echo "$output" | tail -20 >&2
        return 1
    fi

    log_info "Co-Lab boundaries: $summary (verifier exit $exit_code)"

    if [ "$exit_code" -ne 0 ] || [ "${failed:-1}" -ne 0 ] || [ "${warned:-1}" -ne 0 ]; then
        log_block "Co-Lab boundary gate FAILED — $summary (exit $exit_code)."
        log_block "Ownership / membership / scope invariants are not clean. Do not deploy or invite testers."
        return 1
    fi

    if [ "${passed:-0}" -lt "$MIN_COLAB_CHECKS" ]; then
        log_block "Co-Lab boundary gate FAILED — only $passed checks ran (floor is $MIN_COLAB_CHECKS)."
        log_block "Checks appear to have silently disappeared. This is a regression, not a pass."
        return 1
    fi

    log_ok "Co-Lab boundaries: $passed passed · 0 failed · 0 warned (floor $MIN_COLAB_CHECKS)"
    return 0
}

# ───────────────────────────────────────────────────────────────────────────────
# Gate 3 — Disk space
# One image is ~35-42 GB and the build needs headroom on top. A full-disk build
# fails at metadata write AFTER many minutes of building — and on 2026-07-12
# that failure exited 0 through the ssh pipeline and read as success. Refusing
# before the build is the only loud version of this failure.
# Floor validated against minisforum 2026-07-12: 937 GB disk, ~519 GB free at
# steady state (images ~313 GB incl. pre-retention stale tags, build cache
# ~150 GB). Peak build footprint = one new ~42 GB image held ALONGSIDE the old
# one, plus incremental buildkit-cache growth — so 60 GB covers the maximum
# temporary footprint with margin. With SHA-tag retention active, a routine
# deploy sits hundreds of GB above the floor and cannot become permanently
# blocked by it.
# ───────────────────────────────────────────────────────────────────────────────
gate_disk() {
    local free_kb free_gb
    free_kb="$(df -Pk / | awk 'NR==2 {print $4}')"
    if [ -z "$free_kb" ]; then
        log_block "Could not read free space for / (df -Pk / gave no usable row). Treating as a BLOCK (unverifiable)."
        return 1
    fi
    free_gb=$(( free_kb / 1024 / 1024 ))

    if [ "$free_gb" -lt "$MIN_FREE_DISK_GB" ]; then
        log_block "Only ${free_gb} GB free on / — floor is ${MIN_FREE_DISK_GB} GB (one ~40 GB image + build headroom)."
        log_block "A full-disk build dies at metadata write after minutes of building, and the failure can exit 0"
        log_block "through the ssh pipeline (false-exit-0 trap). Refusing BEFORE the build instead."
        log_block "Reclaim space: stale maia-sovereign:<sha> rollback tags are pruned automatically at tag time"
        log_block "(prune_old_sha_tags in scripts/deploy-tag.sh, RETAIN_SHA_TAGS newest kept) — if disk is full"
        log_block "anyway, run 'docker images maia-sovereign' + 'docker rmi <named stale tags>' and 'docker builder prune'."
        return 1
    fi

    log_ok "Disk: ${free_gb} GB free on / (floor ${MIN_FREE_DISK_GB} GB)"
    return 0
}

# Gate 4 — Edge drift (EDGE-DRIFT-01). Read-only; see scripts/edge-drift-check.sh.
gate_edge() {
    local out code=0
    out="$("$SCRIPT_DIR/edge-drift-check.sh")" || code=$?
    case "$code" in
        0)
            log_ok "Edge: ${out}"
            return 0 ;;
        10)
            log_warn "Edge: ${out}"
            log_warn "Live edge holds are not in canonical. Commit them by Class A PR; a sync to canonical would drop them."
            return 0 ;;
        *)
            if [ -n "${EDGE_DRIFT_ACK:-}" ]; then
                log_warn "Edge: ${out}"
                log_warn "EDGE_DRIFT_ACK set (\"${EDGE_DRIFT_ACK}\"): proceeding despite edge drift. Record this on #1913."
                return 0
            fi
            log_block "Edge: ${out}"
            log_block "An edge hold in canonical is missing or altered in the live Caddyfile, or the check could not read an input."
            log_block "Restore the hold (sync the checkout Caddyfile to canonical, validate, reload), or set EDGE_DRIFT_ACK=\"<reason>\" and record it on #1913."
            return 1 ;;
    esac
}

# ───────────────────────────────────────────────────────────────────────────────
# Composite + deploy driver
# ───────────────────────────────────────────────────────────────────────────────
gate_all() {
    local sha
    sha="$(gate_provenance)"   # exits non-zero (set -e) if provenance blocks
    gate_disk
    gate_colab
    gate_edge
    log_ok "All pre-deploy gates passed for $sha."
    echo "$sha"
}

# Quick reader-only deployment is lawful only when the target adds no production
# schema work. If migrations are pending, the full deploy lane must own the
# migrate-before-swap review/custody boundary.
#
# This is a read-only probe and must never reconcile other services. Without
# --no-deps, `compose run` honours migrate's depends_on and recreates postgres
# whenever its compose config has drifted (e.g. after an .env.production edit),
# which restarts the database inside a "no traffic move" step (2026-12-11).
# So: require the running postgres to be healthy, and run the probe --no-deps.
gate_quick_lane_no_pending_migrations() {
    local raw pending pg_state
    local pg_container="${POSTGRES_CONTAINER:-maia-postgres}"

    pg_state="$(docker inspect -f '{{.State.Status}}/{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$pg_container" 2>/dev/null || true)"
    if [ "$pg_state" != "running/healthy" ]; then
        log_block "Database container '$pg_container' is not running and healthy (state: ${pg_state:-absent})."
        log_block "The quick lane only reads the migration ledger; it will not start or recreate the database."
        return 1
    fi

    if ! raw="$(deploy_ctx_compose --profile migrate run --rm --no-deps -T migrate sh -c '
        set -eu
        ledger="$(mktemp)"
        trap '"'"'rm -f "$ledger"'"'"' EXIT
        psql "$DATABASE_URL" -Atc "SELECT filename FROM schema_migrations WHERE filename IS NOT NULL ORDER BY 1" > "$ledger"
        for f in /app/database/migrations/*.sql; do
            [ -e "$f" ] || continue
            b="${f##*/}"
            if ! grep -Fxq "$b" "$ledger"; then
                printf "database/migrations/%s\n" "$b"
            fi
        done
    ')"; then
        log_block "Could not derive production-pending migrations for the quick lane."
        log_block "Refusing reader swap rather than guessing schema compatibility."
        return 1
    fi

    pending="$(printf '%s\n' "$raw" | grep -E '^database/migrations/[^/]+\.sql$' || true)"
    if [ -n "$pending" ]; then
        log_block "Target has production-pending migrations; quick deploy-maia may not swap the reader first."
        printf '%s\n' "$pending" | sed 's/^/[gate:BLOCK]   pending: /' >&2
        log_block "Use scripts/deploy-production.sh deploy <SHA> so review custody and migrate-before-swap govern the transition."
        return 1
    fi

    log_ok "Quick lane migration check: no production-pending migrations."
    return 0
}

# prepare-maia <SHA> — build and freeze an exact candidate WITHOUT moving traffic.
cmd_prepare_maia() {
    local ref="${1:-}"

    acquire_deploy_lock "pre-deploy-gate.sh prepare-maia" "$ref"
    deploy_ctx_assert_and_materialize "$ref" || exit 1
    deploy_ctx_assert_descends_from_running "pre-deploy-gate.sh prepare-maia" || exit 1

    gate_disk
    gate_colab
    gate_edge
    gate_quick_lane_no_pending_migrations

    deploy_reader_capture_baseline || exit 1

    log_info "Building prepared maia candidate at $GIT_COMMIT (context: $MAIA_BUILD_CONTEXT, compose: $DEPLOY_COMPOSE_FILE) ..."
    deploy_ctx_compose build maia

    deploy_ctx_verify_image "$GIT_COMMIT" "$MAIA_IMAGE_REPO:prod" || exit 1
    deploy_reader_stage_candidate "$DEPLOY_CTX_FULL_SHA" "$GIT_COMMIT" || exit 1

    log_ok "PREPARED ONLY: candidate-$GIT_COMMIT is frozen. Production was not recreated."
    log_ok "Next governed act: scripts/pre-deploy-gate.sh cutover-maia $GIT_COMMIT"
}

# cutover-maia <SHA> — promote a previously prepared exact candidate.
cmd_cutover_maia() {
    local ref="${1:-}"

    acquire_deploy_lock "pre-deploy-gate.sh cutover-maia" "$ref"
    deploy_ctx_assert_and_materialize "$ref" || exit 1
    deploy_ctx_assert_descends_from_running "pre-deploy-gate.sh cutover-maia" || exit 1

    gate_colab
    gate_edge
    gate_quick_lane_no_pending_migrations

    local candidate_tag
    candidate_tag="$(deploy_reader_candidate_tag "$GIT_COMMIT")"
    deploy_ctx_verify_image "$GIT_COMMIT" "$candidate_tag" || exit 1

    deploy_reader_verify_prepared "$DEPLOY_CTX_FULL_SHA" "$GIT_COMMIT" || exit 1
    deploy_reader_promote_prepared "$GIT_COMMIT" || exit 1

    log_info "Cutting over maia container (--force-recreate --no-deps) ..."
    deploy_ctx_compose up -d --force-recreate --no-deps maia

    if ! deploy_ctx_verify_running "$GIT_COMMIT" "$CONTAINER"; then
        log_block "Post-cutover provenance verification FAILED."
        log_block "Restore service first: ./scripts/deploy-production.sh rollback"
        exit 1
    fi

    log_ok "CUTOVER COMPLETE: running reader provenance = $GIT_COMMIT."
    log_ok "Begin PRODUCTION-OBSERVATION-LAW-01 immediate 30-minute window."
}

# Retire the old combined build+swap path so the artifact/cutover STOP cannot
# be bypassed accidentally.
cmd_deploy_maia() {
    log_block "Combined deploy-maia is retired by DEPLOY-LANE-PREPARE-CUTOVER-SPLIT-01."
    log_block "Prepare first: scripts/pre-deploy-gate.sh prepare-maia <SHA>"
    log_block "Then, under separate authorization: scripts/pre-deploy-gate.sh cutover-maia <SHA>"
    return 2
}

case "${1:-help}" in
    provenance) gate_provenance ;;
    colab)      gate_colab ;;
    disk)       gate_disk ;;
    edge)       gate_edge ;;
    all)        gate_all >/dev/null ;;   # SHA already logged to stderr; suppress stdout echo
    prepare-maia) cmd_prepare_maia "${2:-}" ;;
    cutover-maia) cmd_cutover_maia "${2:-}" ;;
    deploy-maia)  cmd_deploy_maia "${2:-}" ;;
    *)
        echo "Pre-Deploy Gate — Construction Gate as structure, not discipline"
        echo ""
        echo "Usage: $0 <provenance|colab|disk|edge|all> | prepare-maia <SHA> | cutover-maia <SHA>"
        echo ""
        echo "  provenance         Validate GIT_COMMIT (never unknown/empty); echo resolved SHA"
        echo "  colab              Run Co-Lab boundary verifier; block unless >= floor · 0 failed · 0 warned"
        echo "  disk               Block unless / has >= MIN_FREE_DISK_GB (default 60) GB free"
        echo "  all                Run all gates (no build)"
        echo "  prepare-maia <SHA> Build + freeze exact candidate; DO NOT recreate production."
        echo "  cutover-maia <SHA> Re-prove candidate/live/rollback custody, then recreate maia."
        echo "  deploy-maia        RETIRED: refuses the old combined build+swap path."
        exit 0
        ;;
esac
